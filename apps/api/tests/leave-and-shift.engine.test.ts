import { describe, expect, it } from 'vitest';
import {
  calculateLeaveDaysBreakdown,
  computeMidYearOpeningQuota,
  computeMonthlyElAccrual,
  hasOverlappingLeave,
} from '../src/modules/leaves/leave.engine.js';
import { generateRosterPlan } from '../src/modules/shifts/shift.engine.js';

describe('Leave Engine — Sandwich Rule, Half-Day Overlap & Accrual Edge Cases', () => {
  it('applies Sandwich Rule when Fri + Mon span Sat/Sun off-days', () => {
    const offDates = new Set(['2026-12-12', '2026-12-13']); // Sat & Sun
    const holidays = new Set<string>();

    const withSandwich = calculateLeaveDaysBreakdown({
      startDate: '2026-12-11', // Fri
      endDate: '2026-12-14',   // Mon
      isStartHalfDay: false,
      isEndHalfDay: false,
      applySandwichRule: true,
      holidayDates: holidays,
      weeklyOffDates: offDates,
    });
    expect(withSandwich.workingLeaveDays).toBe(2);
    expect(withSandwich.sandwichDays).toBe(2);
    expect(withSandwich.totalDays).toBe(4);

    const withoutSandwich = calculateLeaveDaysBreakdown({
      startDate: '2026-12-11',
      endDate: '2026-12-14',
      isStartHalfDay: false,
      isEndHalfDay: false,
      applySandwichRule: false,
      holidayDates: holidays,
      weeklyOffDates: offDates,
    });
    expect(withoutSandwich.workingLeaveDays).toBe(2);
    expect(withoutSandwich.sandwichDays).toBe(0);
    expect(withoutSandwich.totalDays).toBe(2);
  });

  it('calculates single-day half-day and multi-day half-day combinations accurately', () => {
    const singleHalf = calculateLeaveDaysBreakdown({
      startDate: '2026-12-10',
      endDate: '2026-12-10',
      isStartHalfDay: true,
      isEndHalfDay: false,
      applySandwichRule: true,
      holidayDates: new Set(),
      weeklyOffDates: new Set(),
    });
    expect(singleHalf.totalDays).toBe(0.5);

    const multiHalf = calculateLeaveDaysBreakdown({
      startDate: '2026-12-09',
      endDate: '2026-12-11',
      isStartHalfDay: true,
      isEndHalfDay: true,
      applySandwichRule: false,
      holidayDates: new Set(),
      weeklyOffDates: new Set(),
    });
    expect(multiHalf.totalDays).toBe(2.0); // 0.5 + 1.0 + 0.5
  });

  it('prevents overlapping leaves except opposing half-day slots on same day', () => {
    const existing = [
      {
        id: 'lr_1',
        startDate: '2026-12-15',
        endDate: '2026-12-15',
        isStartHalfDay: true,
        startHalfSlot: 'FIRST_HALF' as const,
        isEndHalfDay: false,
      },
    ];

    // Same FIRST_HALF -> conflict!
    expect(
      hasOverlappingLeave(
        {
          startDate: '2026-12-15',
          endDate: '2026-12-15',
          isStartHalfDay: true,
          startHalfSlot: 'FIRST_HALF',
          isEndHalfDay: false,
        },
        existing,
      ),
    ).not.toBeNull();

    // Opposing SECOND_HALF -> allowed!
    expect(
      hasOverlappingLeave(
        {
          startDate: '2026-12-15',
          endDate: '2026-12-15',
          isStartHalfDay: true,
          startHalfSlot: 'SECOND_HALF',
          isEndHalfDay: false,
        },
        existing,
      ),
    ).toBeNull();
  });

  it('computes mid-year opening quota and EL 15-day accrual threshold', () => {
    expect(computeMidYearOpeningQuota(8, '2026-07-10', 2026)).toBe(4); // Jul..Dec = 6/12
    expect(computeMidYearOpeningQuota(8, '2026-07-20', 2026)).toBe(3.5); // Aug..Dec = 5/12 -> 3.33 -> 3.5
    expect(computeMonthlyElAccrual(15)).toBe(1.25);
    expect(computeMonthlyElAccrual(14.5)).toBe(0);
  });
});

describe('Shift Engine — Rotational Roster Generation', () => {
  it('rotates shifts weekly across crew members while preserving Sunday weekly off', () => {
    const plan = generateRosterPlan({
      mode: 'ROTATIONAL',
      employeeIds: ['emp_1', 'emp_2'],
      shiftTemplateIds: ['SHIFT_A', 'SHIFT_C'],
      startDate: '2026-12-07', // Mon
      endDate: '2026-12-14',   // Next Mon (8 days, incl Sun Dec 13)
      weeklyOffWeekday: 0,     // Sunday
      rotationDays: 7,
    });

    // Day 0 (Dec 07): emp_1 -> SHIFT_A, emp_2 -> SHIFT_C
    expect(plan.find((p) => p.employeeId === 'emp_1' && p.rosterDate === '2026-12-07')?.shiftTemplateId).toBe('SHIFT_A');
    expect(plan.find((p) => p.employeeId === 'emp_2' && p.rosterDate === '2026-12-07')?.shiftTemplateId).toBe('SHIFT_C');

    // Sunday Dec 13 -> Weekly Off
    const sun1 = plan.find((p) => p.employeeId === 'emp_1' && p.rosterDate === '2026-12-13');
    expect(sun1?.isWeeklyOff).toBe(true);
    expect(sun1?.shiftTemplateId).toBeNull();

    // Next week Day 7 (Dec 14): crew rotates! emp_1 -> SHIFT_C, emp_2 -> SHIFT_A
    expect(plan.find((p) => p.employeeId === 'emp_1' && p.rosterDate === '2026-12-14')?.shiftTemplateId).toBe('SHIFT_C');
    expect(plan.find((p) => p.employeeId === 'emp_2' && p.rosterDate === '2026-12-14')?.shiftTemplateId).toBe('SHIFT_A');
  });
});
