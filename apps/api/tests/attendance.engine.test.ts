import { describe, expect, it } from 'vitest';
import { AttendanceStatus, istDateTimeToUtc } from '@sukhochaya/shared';
import {
  attributePunchToShiftDate,
  computeDailyAttendance,
  deduplicatePunches,
  evaluateGeofence,
  type ShiftPolicyInput,
} from '../src/modules/attendance/attendance.engine.js';

const MORNING_SHIFT: ShiftPolicyInput = {
  id: 'shift_a',
  code: 'SHIFT-A',
  startTime: '06:00',
  endTime: '14:00',
  isCrossMidnight: false,
  graceLateMinutes: 10,
  graceEarlyMinutes: 10,
  minFullDayMinutes: 420,
  minHalfDayMinutes: 210,
  breakMinutes: 30,
  overtimeThresholdMins: 450,
};

const NIGHT_SHIFT: ShiftPolicyInput = {
  id: 'shift_c',
  code: 'SHIFT-C',
  startTime: '22:00',
  endTime: '06:00',
  isCrossMidnight: true,
  graceLateMinutes: 10,
  graceEarlyMinutes: 10,
  minFullDayMinutes: 420,
  minHalfDayMinutes: 210,
  breakMinutes: 30,
  overtimeThresholdMins: 450,
};

describe('Attendance Engine — Industrial & Shift Edge Cases', () => {
  it('attributes cross-midnight night shift checkout (06:08 AM) to previous business date', () => {
    const outPunch = istDateTimeToUtc('2026-12-11', '06:08');
    const shiftDate = attributePunchToShiftDate({
      punchTimeUtc: outPunch,
      previousDayShift: NIGHT_SHIFT,
      hasOpenShiftOnPreviousDay: true,
    });
    expect(shiftDate).toBe('2026-12-10');

    const result = computeDailyAttendance({
      attendanceDate: '2026-12-10',
      shift: NIGHT_SHIFT,
      isOvertimeEligible: true,
      punches: [
        { id: 'p1', punchTime: istDateTimeToUtc('2026-12-10', '21:55') },
        { id: 'p2', punchTime: outPunch },
      ],
    });

    expect(result.status).toBe(AttendanceStatus.PRESENT);
    expect(result.grossWorkedMinutes).toBe(493);
    expect(result.netWorkedMinutes).toBe(463); // 493 - 30m break
    expect(result.lateByMinutes).toBe(0);
    expect(result.overtimeMinutes).toBe(0); // 13m < 30m threshold
  });

  it('suppresses biometric double-taps within 120 seconds without losing valid punches', () => {
    const { validPunches, ignoredDuplicateIds } = deduplicatePunches([
      { id: 'p1', punchTime: istDateTimeToUtc('2026-12-10', '06:01') },
      { id: 'p2_dup', punchTime: new Date(istDateTimeToUtc('2026-12-10', '06:01').getTime() + 45_000) },
      { id: 'p3', punchTime: istDateTimeToUtc('2026-12-10', '14:05') },
    ]);

    expect(validPunches.map((p) => p.id)).toEqual(['p1', 'p3']);
    expect(ignoredDuplicateIds).toEqual(['p2_dup']);
  });

  it('calculates 4-punch lunch breaks accurately without double-deducting break', () => {
    const result = computeDailyAttendance({
      attendanceDate: '2026-12-10',
      shift: MORNING_SHIFT,
      isOvertimeEligible: true,
      punches: [
        { id: 'in1', punchTime: istDateTimeToUtc('2026-12-10', '06:00') },
        { id: 'out1', punchTime: istDateTimeToUtc('2026-12-10', '10:00') }, // 240m
        { id: 'in2', punchTime: istDateTimeToUtc('2026-12-10', '10:45') },
        { id: 'out2', punchTime: istDateTimeToUtc('2026-12-10', '15:30') }, // 285m -> total 525m
      ],
    });

    expect(result.status).toBe(AttendanceStatus.PRESENT);
    expect(result.netWorkedMinutes).toBe(525);
    // OT = 525 - 450 = 75m -> floored to 15m slab = 75m
    expect(result.overtimeMinutes).toBe(75);
  });

  it('flags MISSING_OUT_PUNCH once shift cutoff + 4h passes on odd punch count', () => {
    const result = computeDailyAttendance({
      attendanceDate: '2026-12-10',
      shift: MORNING_SHIFT,
      isOvertimeEligible: true,
      punches: [{ id: 'p1', punchTime: istDateTimeToUtc('2026-12-10', '06:05') }],
      nowUtc: istDateTimeToUtc('2026-12-10', '19:00'),
    });

    expect(result.status).toBe(AttendanceStatus.MISSING_OUT_PUNCH);
  });

  it('marks LATE when arrival exceeds grace period and HALF_DAY when duration is short', () => {
    const lateRes = computeDailyAttendance({
      attendanceDate: '2026-12-10',
      shift: MORNING_SHIFT,
      isOvertimeEligible: false,
      punches: [
        { id: 'p1', punchTime: istDateTimeToUtc('2026-12-10', '06:22') },
        { id: 'p2', punchTime: istDateTimeToUtc('2026-12-10', '14:22') },
      ],
    });
    expect(lateRes.status).toBe(AttendanceStatus.LATE);
    expect(lateRes.lateByMinutes).toBe(22);

    const halfRes = computeDailyAttendance({
      attendanceDate: '2026-12-10',
      shift: MORNING_SHIFT,
      isOvertimeEligible: false,
      punches: [
        { id: 'p1', punchTime: istDateTimeToUtc('2026-12-10', '06:00') },
        { id: 'p2', punchTime: istDateTimeToUtc('2026-12-10', '10:15') }, // 255m
      ],
    });
    expect(halfRes.status).toBe(AttendanceStatus.HALF_DAY);
  });

  it('handles half-day leave + half-day work combining into PRESENT', () => {
    const res = computeDailyAttendance({
      attendanceDate: '2026-12-10',
      shift: MORNING_SHIFT,
      isOvertimeEligible: false,
      isApprovedHalfDayLeave: true,
      punches: [
        { id: 'p1', punchTime: istDateTimeToUtc('2026-12-10', '10:00') },
        { id: 'p2', punchTime: istDateTimeToUtc('2026-12-10', '14:00') }, // 240m >= 210m
      ],
    });
    expect(res.status).toBe(AttendanceStatus.PRESENT);
  });

  it('grants full holiday overtime and checks geofence with GPS accuracy cap', () => {
    const holidayWork = computeDailyAttendance({
      attendanceDate: '2026-12-10',
      shift: MORNING_SHIFT,
      isOvertimeEligible: true,
      isHoliday: true,
      punches: [
        { id: 'p1', punchTime: istDateTimeToUtc('2026-12-10', '06:00') },
        { id: 'p2', punchTime: istDateTimeToUtc('2026-12-10', '10:42') }, // 282m -> slab 270m
      ],
    });
    expect(holidayWork.overtimeMinutes).toBe(270);

    const inside = evaluateGeofence({
      userLat: 22.5735,
      userLng: 88.1872,
      gpsAccuracyMeters: 25,
      locationLat: 22.5726,
      locationLng: 88.1872,
      geofenceRadiusMeters: 200,
    });
    expect(inside.isWithinGeofence).toBe(true);

    const outside = evaluateGeofence({
      userLat: 22.59,
      userLng: 88.22,
      gpsAccuracyMeters: 500, // capped at 50m so spoofing low accuracy cannot bypass geofence!
      locationLat: 22.5726,
      locationLng: 88.1872,
      geofenceRadiusMeters: 200,
    });
    expect(outside.isWithinGeofence).toBe(false);
  });
});
