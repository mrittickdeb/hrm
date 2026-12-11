import {
  AttendanceStatus,
  addCalendarDays,
  getShiftWindowUtc,
  istDateTimeToUtc,
  minutesBetween,
  toIstDateString,
} from '@sukhochaya/shared';

export interface ShiftPolicyInput {
  id: string;
  code: string;
  startTime: string; // "HH:mm"
  endTime: string;   // "HH:mm"
  isCrossMidnight: boolean;
  graceLateMinutes: number;
  graceEarlyMinutes: number;
  minFullDayMinutes: number;
  minHalfDayMinutes: number;
  breakMinutes: number;
  overtimeThresholdMins: number;
}

export interface RawPunchInput {
  id: string;
  punchTime: Date;
  isIgnoredDuplicate?: boolean;
}

export interface DailyAttendanceComputed {
  status: AttendanceStatus;
  firstIn: Date | null;
  lastOut: Date | null;
  grossWorkedMinutes: number;
  netWorkedMinutes: number;
  lateByMinutes: number;
  earlyExitMinutes: number;
  overtimeMinutes: number;
  ignoredDuplicateIds: string[];
}

const DUPLICATE_PUNCH_WINDOW_SECONDS = 120;
const MINIMUM_OT_MINUTES = 30;
const OT_SLAB_MINUTES = 15;
const EARTH_RADIUS_METERS = 6_371_000;

/**
 * Haversine distance in meters between two WGS84 coordinates.
 */
export function calculateHaversineDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function evaluateGeofence(params: {
  userLat: number;
  userLng: number;
  gpsAccuracyMeters: number;
  locationLat: number;
  locationLng: number;
  geofenceRadiusMeters: number;
}): { distanceMeters: number; isWithinGeofence: boolean } {
  const distanceMeters = Math.round(
    calculateHaversineDistanceMeters(
      params.userLat,
      params.userLng,
      params.locationLat,
      params.locationLng,
    ),
  );
  const tolerance = Math.min(Math.max(0, params.gpsAccuracyMeters), 50);
  return {
    distanceMeters,
    isWithinGeofence: distanceMeters <= params.geofenceRadiusMeters + tolerance,
  };
}

/**
 * Attributes a punch timestamp to the correct IST business shiftDate.
 * Handles cross-midnight night shifts (e.g. 22:00 -> 06:00) so an 06:05 AM checkout
 * attaches to yesterday's night shift instead of creating an orphan punch today.
 */
export function attributePunchToShiftDate(params: {
  punchTimeUtc: Date;
  previousDayShift: ShiftPolicyInput | null;
  hasOpenShiftOnPreviousDay?: boolean;
}): string {
  const istDate = toIstDateString(params.punchTimeUtc);
  const prevDate = addCalendarDays(istDate, -1);

  if (params.previousDayShift?.isCrossMidnight) {
    const { startUtc, endUtc } = getShiftWindowUtc(
      prevDate,
      params.previousDayShift.startTime,
      params.previousDayShift.endTime,
    );
    const windowStart = new Date(startUtc.getTime() - 3 * 60 * 60_000);
    const windowEnd = new Date(endUtc.getTime() + 6 * 60 * 60_000);
    if (
      params.punchTimeUtc >= windowStart &&
      params.punchTimeUtc <= windowEnd &&
      (params.hasOpenShiftOnPreviousDay ?? true)
    ) {
      return prevDate;
    }
  }

  return istDate;
}

/**
 * Suppresses accidental double-taps on biometric scanners within 120 seconds.
 */
export function deduplicatePunches<T extends RawPunchInput>(
  punches: readonly T[],
): { validPunches: T[]; ignoredDuplicateIds: string[] } {
  const sorted = [...punches].sort((a, b) => a.punchTime.getTime() - b.punchTime.getTime());
  const validPunches: T[] = [];
  const ignoredDuplicateIds: string[] = [];

  for (const punch of sorted) {
    const lastValid = validPunches[validPunches.length - 1];
    if (lastValid) {
      const diffSeconds = (punch.punchTime.getTime() - lastValid.punchTime.getTime()) / 1000;
      if (diffSeconds <= DUPLICATE_PUNCH_WINDOW_SECONDS) {
        ignoredDuplicateIds.push(punch.id);
        continue;
      }
    }
    validPunches.push(punch);
  }

  return { validPunches, ignoredDuplicateIds };
}

/**
 * Computes full daily attendance classification, worked minutes, late/early flags, and OT slabs.
 */
export function computeDailyAttendance(params: {
  attendanceDate: string; // "YYYY-MM-DD" IST
  punches: readonly RawPunchInput[];
  shift: ShiftPolicyInput;
  isOvertimeEligible: boolean;
  isApprovedFullDayLeave?: boolean;
  isApprovedHalfDayLeave?: boolean;
  isHoliday?: boolean;
  isWeeklyOff?: boolean;
  nowUtc?: Date;
}): DailyAttendanceComputed {
  const { validPunches, ignoredDuplicateIds } = deduplicatePunches(params.punches);

  if (validPunches.length === 0) {
    let status: AttendanceStatus = AttendanceStatus.ABSENT;
    if (params.isApprovedFullDayLeave) status = AttendanceStatus.ON_LEAVE;
    else if (params.isHoliday) status = AttendanceStatus.HOLIDAY;
    else if (params.isWeeklyOff) status = AttendanceStatus.WEEKLY_OFF;
    else if (params.isApprovedHalfDayLeave) status = AttendanceStatus.HALF_DAY;

    return {
      status,
      firstIn: null,
      lastOut: null,
      grossWorkedMinutes: 0,
      netWorkedMinutes: 0,
      lateByMinutes: 0,
      earlyExitMinutes: 0,
      overtimeMinutes: 0,
      ignoredDuplicateIds,
    };
  }

  const { startUtc: shiftStart, endUtc: shiftEnd } = getShiftWindowUtc(
    params.attendanceDate,
    params.shift.startTime,
    params.shift.endTime,
  );

  const firstIn = validPunches[0]!.punchTime;
  const lateByMinutes = Math.max(0, minutesBetween(shiftStart, firstIn));

  // Odd number of punches -> missing out-punch
  if (validPunches.length % 2 === 1) {
    const cutoffUtc = new Date(shiftEnd.getTime() + 4 * 60 * 60_000);
    const now = params.nowUtc ?? istDateTimeToUtc(addCalendarDays(params.attendanceDate, 2), '12:00');
    const isPastCutoff = now.getTime() >= cutoffUtc.getTime();
    return {
      status: isPastCutoff
        ? AttendanceStatus.MISSING_OUT_PUNCH
        : lateByMinutes > params.shift.graceLateMinutes
          ? AttendanceStatus.LATE
          : AttendanceStatus.PRESENT,
      firstIn,
      lastOut: validPunches.length > 1 ? validPunches[validPunches.length - 2]!.punchTime : null,
      grossWorkedMinutes: 0,
      netWorkedMinutes: 0,
      lateByMinutes,
      earlyExitMinutes: 0,
      overtimeMinutes: 0,
      ignoredDuplicateIds,
    };
  }

  const lastOut = validPunches[validPunches.length - 1]!.punchTime;
  const grossWorkedMinutes = Math.max(0, minutesBetween(firstIn, lastOut));

  let netWorkedMinutes = 0;
  for (let i = 0; i < validPunches.length; i += 2) {
    const inTime = validPunches[i]!.punchTime;
    const outTime = validPunches[i + 1]!.punchTime;
    netWorkedMinutes += Math.max(0, minutesBetween(inTime, outTime));
  }

  // If employee punched only IN and OUT (2 punches) for > 5 hours, deduct scheduled break
  if (validPunches.length === 2 && netWorkedMinutes > 300 && params.shift.breakMinutes > 0) {
    netWorkedMinutes = Math.max(0, netWorkedMinutes - params.shift.breakMinutes);
  }

  const earlyExitMinutes = Math.max(0, minutesBetween(lastOut, shiftEnd));

  // Overtime calculation
  let overtimeMinutes = 0;
  if (params.isOvertimeEligible) {
    const rawOt =
      params.isHoliday || params.isWeeklyOff
        ? netWorkedMinutes
        : Math.max(0, netWorkedMinutes - params.shift.overtimeThresholdMins);

    if (rawOt >= MINIMUM_OT_MINUTES) {
      overtimeMinutes = Math.floor(rawOt / OT_SLAB_MINUTES) * OT_SLAB_MINUTES;
    }
  }

  // Status classification
  let status: AttendanceStatus;
  if (params.isApprovedFullDayLeave) {
    status = AttendanceStatus.ON_LEAVE;
  } else if (netWorkedMinutes < params.shift.minHalfDayMinutes) {
    status = params.isApprovedHalfDayLeave ? AttendanceStatus.HALF_DAY : AttendanceStatus.ABSENT;
  } else if (netWorkedMinutes < params.shift.minFullDayMinutes) {
    status = params.isApprovedHalfDayLeave ? AttendanceStatus.PRESENT : AttendanceStatus.HALF_DAY;
  } else if (lateByMinutes > params.shift.graceLateMinutes && !params.isHoliday && !params.isWeeklyOff) {
    status = AttendanceStatus.LATE;
  } else {
    status = AttendanceStatus.PRESENT;
  }

  return {
    status,
    firstIn,
    lastOut,
    grossWorkedMinutes,
    netWorkedMinutes,
    lateByMinutes,
    earlyExitMinutes,
    overtimeMinutes,
    ignoredDuplicateIds,
  };
}
