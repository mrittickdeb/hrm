import { addCalendarDays, parseCalendarDate } from '@sukhochaya/shared';

export interface RotationalRosterItem {
  employeeId: string;
  rosterDate: string;
  shiftTemplateId: string | null;
  isWeeklyOff: boolean;
}

/**
 * Generates deterministic direct or rotational shift rosters across a date range.
 * In ROTATIONAL mode, crews stagger across shift templates and rotate every `rotationDays`.
 */
export function generateRosterPlan(params: {
  mode: 'DIRECT' | 'ROTATIONAL';
  employeeIds: readonly string[];
  shiftTemplateIds: readonly string[];
  startDate: string;
  endDate: string;
  weeklyOffWeekday: number; // 0 = Sun .. 6 = Sat
  rotationDays: number;
}): RotationalRosterItem[] {
  if (params.endDate < params.startDate) {
    throw new RangeError('endDate must be >= startDate');
  }
  if (params.shiftTemplateIds.length === 0) {
    throw new RangeError('At least one shiftTemplateId is required');
  }

  const out: RotationalRosterItem[] = [];
  let dayOffset = 0;
  let cursor = params.startDate;

  while (cursor <= params.endDate) {
    const weekday = parseCalendarDate(cursor).getUTCDay();
    const isWeeklyOff = weekday === params.weeklyOffWeekday;
    const rotationBlock = Math.floor(dayOffset / Math.max(1, params.rotationDays));

    params.employeeIds.forEach((employeeId, empIdx) => {
      if (isWeeklyOff) {
        out.push({
          employeeId,
          rosterDate: cursor,
          shiftTemplateId: null,
          isWeeklyOff: true,
        });
        return;
      }

      const templateIdx =
        params.mode === 'ROTATIONAL'
          ? (empIdx + rotationBlock) % params.shiftTemplateIds.length
          : 0;

      out.push({
        employeeId,
        rosterDate: cursor,
        shiftTemplateId: params.shiftTemplateIds[templateIdx]!,
        isWeeklyOff: false,
      });
    });

    cursor = addCalendarDays(cursor, 1);
    dayOffset += 1;
  }

  return out;
}
