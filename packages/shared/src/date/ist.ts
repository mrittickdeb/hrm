/**
 * Deterministic Asia/Kolkata (IST, UTC+05:30, no DST) calendar and shift-time utilities.
 * Never rely on host OS timezone for attendance/payroll date math.
 */

const IST_OFFSET_MINUTES = 330; // +05:30
const IST_OFFSET_MS = IST_OFFSET_MINUTES * 60 * 1000;

export function daysInMonth(year: number, month: number): number {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new RangeError(`Invalid year/month: ${year}/${month}`);
  }
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Converts a UTC Date into IST calendar date string "YYYY-MM-DD".
 */
export function toIstDateString(utcDate: Date): string {
  const istMs = utcDate.getTime() + IST_OFFSET_MS;
  const d = new Date(istMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Parses "YYYY-MM-DD" into a UTC Date representing midnight of that date (useful for @db.Date).
 */
export function parseCalendarDate(dateStr: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) {
    throw new RangeError(`Invalid YYYY-MM-DD date string: "${dateStr}"`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    throw new RangeError(`Non-existent calendar date: "${dateStr}"`);
  }
  return d;
}

/**
 * Adds deltaDays (can be negative) to a "YYYY-MM-DD" string.
 */
export function addCalendarDays(dateStr: string, deltaDays: number): string {
  const d = parseCalendarDate(dateStr);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Converts an IST calendar date ("YYYY-MM-DD") and 24h time ("HH:mm") into exact UTC Date.
 */
export function istDateTimeToUtc(dateStr: string, hhmm: string): Date {
  const base = parseCalendarDate(dateStr);
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(hhmm);
  if (!timeMatch) {
    throw new RangeError(`Invalid HH:mm time string: "${hhmm}"`);
  }
  const hours = Number(timeMatch[1]);
  const minutes = Number(timeMatch[2]);
  if (hours > 23 || minutes > 59) {
    throw new RangeError(`Out-of-range HH:mm time: "${hhmm}"`);
  }
  const utcMs = base.getTime() + (hours * 60 + minutes - IST_OFFSET_MINUTES) * 60 * 1000;
  return new Date(utcMs);
}

/**
 * Computes shift start and end UTC timestamps for a shift date, accounting for cross-midnight shifts.
 */
export function getShiftWindowUtc(
  shiftDateStr: string,
  startHHmm: string,
  endHHmm: string,
): { startUtc: Date; endUtc: Date; isCrossMidnight: boolean } {
  const startUtc = istDateTimeToUtc(shiftDateStr, startHHmm);
  const isCrossMidnight = endHHmm <= startHHmm;
  const endDateStr = isCrossMidnight ? addCalendarDays(shiftDateStr, 1) : shiftDateStr;
  const endUtc = istDateTimeToUtc(endDateStr, endHHmm);
  return { startUtc, endUtc, isCrossMidnight };
}

export function minutesBetween(startUtc: Date, endUtc: Date): number {
  return Math.round((endUtc.getTime() - startUtc.getTime()) / 60_000);
}
