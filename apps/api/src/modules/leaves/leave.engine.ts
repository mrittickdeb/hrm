import {
  addCalendarDays,
  parseCalendarDate,
} from '@sukhochaya/shared';

export interface LeavePolicyInput {
  code: string;
  annualQuota: number;
  allowHalfDay: boolean;
  applySandwichRule: boolean;
  allowNegative: boolean;
  requireDocAfterDays: number | null;
}

export interface LeaveBreakdownResult {
  calendarSpanDays: number;
  workingLeaveDays: number;
  sandwichDays: number;
  totalDays: number;
  nonWorkingOffDates: string[];
  countedLeaveDates: string[];
}

export interface ExistingLeaveSpan {
  id: string;
  startDate: string;
  endDate: string;
  isStartHalfDay: boolean;
  startHalfSlot?: 'FIRST_HALF' | 'SECOND_HALF';
  isEndHalfDay: boolean;
  endHalfSlot?: 'FIRST_HALF' | 'SECOND_HALF';
}

export function enumerateCalendarDates(startDate: string, endDate: string): string[] {
  if (endDate < startDate) {
    throw new RangeError(`endDate (${endDate}) cannot precede startDate (${startDate})`);
  }
  const dates: string[] = [];
  let cursor = startDate;
  while (cursor <= endDate) {
    dates.push(cursor);
    cursor = addCalendarDays(cursor, 1);
  }
  return dates;
}

export function getWeekdayUtc(dateStr: string): number {
  return parseCalendarDate(dateStr).getUTCDay(); // 0 = Sun .. 6 = Sat
}

/**
 * Calculates exact leave days, distinguishing actual working days vs sandwiched off-days.
 */
export function calculateLeaveDaysBreakdown(params: {
  startDate: string;
  endDate: string;
  isStartHalfDay: boolean;
  isEndHalfDay: boolean;
  applySandwichRule: boolean;
  holidayDates: ReadonlySet<string>;
  weeklyOffDates: ReadonlySet<string>;
}): LeaveBreakdownResult {
  const allDates = enumerateCalendarDates(params.startDate, params.endDate);
  const isOffDay = (d: string) => params.holidayDates.has(d) || params.weeklyOffDates.has(d);

  if (allDates.length === 1) {
    const d = allDates[0]!;
    if (isOffDay(d)) {
      return {
        calendarSpanDays: 1,
        workingLeaveDays: 0,
        sandwichDays: 0,
        totalDays: 0,
        nonWorkingOffDates: [d],
        countedLeaveDates: [],
      };
    }
    const dayVal = params.isStartHalfDay || params.isEndHalfDay ? 0.5 : 1.0;
    return {
      calendarSpanDays: 1,
      workingLeaveDays: dayVal,
      sandwichDays: 0,
      totalDays: dayVal,
      nonWorkingOffDates: [],
      countedLeaveDates: [d],
    };
  }

  let workingLeaveDays = 0;
  const nonWorkingOffDates: string[] = [];
  const workingIndices: number[] = [];

  allDates.forEach((d, idx) => {
    if (isOffDay(d)) {
      nonWorkingOffDates.push(d);
      return;
    }
    workingIndices.push(idx);
    if (idx === 0 && params.isStartHalfDay) {
      workingLeaveDays += 0.5;
    } else if (idx === allDates.length - 1 && params.isEndHalfDay) {
      workingLeaveDays += 0.5;
    } else {
      workingLeaveDays += 1.0;
    }
  });

  // Sandwich Rule: off-days strictly between first and last working leave day count as sandwichDays
  let sandwichDays = 0;
  const countedLeaveDates: string[] = [];
  const firstWorkIdx = workingIndices[0] ?? -1;
  const lastWorkIdx = workingIndices[workingIndices.length - 1] ?? -1;

  allDates.forEach((d, idx) => {
    if (!isOffDay(d)) {
      countedLeaveDates.push(d);
    } else if (params.applySandwichRule && firstWorkIdx !== -1 && idx > firstWorkIdx && idx < lastWorkIdx) {
      sandwichDays += 1.0;
      countedLeaveDates.push(d);
    }
  });

  return {
    calendarSpanDays: allDates.length,
    workingLeaveDays,
    sandwichDays,
    totalDays: workingLeaveDays + sandwichDays,
    nonWorkingOffDates,
    countedLeaveDates,
  };
}

/**
 * Checks whether a proposed leave request overlaps with any PENDING or APPROVED leave.
 * Allows two half-days on the exact same single date ONLY when they cover opposite slots (FIRST_HALF vs SECOND_HALF).
 */
export function hasOverlappingLeave(
  proposed: Omit<ExistingLeaveSpan, 'id'>,
  existingList: readonly ExistingLeaveSpan[],
): ExistingLeaveSpan | null {
  for (const ex of existingList) {
    if (proposed.endDate < ex.startDate || proposed.startDate > ex.endDate) {
      continue;
    }

    // Same single-day half-day check
    const bothSingleDay =
      proposed.startDate === proposed.endDate &&
      ex.startDate === ex.endDate &&
      proposed.startDate === ex.startDate;

    if (bothSingleDay && proposed.isStartHalfDay && ex.isStartHalfDay) {
      const pSlot = proposed.startHalfSlot ?? 'FIRST_HALF';
      const eSlot = ex.startHalfSlot ?? 'FIRST_HALF';
      if (pSlot !== eSlot) {
        continue; // Morning + Afternoon on same day is valid!
      }
    }

    return ex;
  }
  return null;
}

/**
 * Pro-rates annual front-loaded CL/SL quota for mid-year joiners (nearest 0.5 day).
 * Joining on/before 15th of a month includes that month; after 15th starts next month.
 */
export function computeMidYearOpeningQuota(annualQuota: number, joiningDate: string, targetYear: number): number {
  const joinYear = Number(joiningDate.slice(0, 4));
  if (joinYear < targetYear) return annualQuota;
  if (joinYear > targetYear) return 0;

  const joinMonth = Number(joiningDate.slice(5, 7));
  const joinDay = Number(joiningDate.slice(8, 10));
  const eligibleMonths = Math.max(0, 12 - joinMonth + (joinDay <= 15 ? 1 : 0));
  const raw = (annualQuota * eligibleMonths) / 12;
  return Math.round(raw * 2) / 2;
}

/**
 * Monthly Earned Leave (EL) accrual: 1.25 days only if payableDays >= 15 in the month.
 */
export function computeMonthlyElAccrual(payableDays: number, monthlyRate = 1.25): number {
  return payableDays >= 15 ? monthlyRate : 0;
}
