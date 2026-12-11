/**
 * Integer-paise monetary arithmetic for Sukhochaya HRMS.
 * All monetary amounts in DB and calculation engines are integer paise (₹1 = 100 paise)
 * to eliminate IEEE-754 floating-point drift.
 */

export function assertSafeIntegerPaise(value: number, label = 'amount'): number {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${label} must be a safe integer in paise, got ${String(value)}`);
  }
  return value;
}

export function rupeesToPaise(rupees: number): number {
  if (!Number.isFinite(rupees)) {
    throw new RangeError(`rupees must be finite, got ${String(rupees)}`);
  }
  return Math.round(rupees * 100);
}

export function paiseToRupees(paise: number): number {
  assertSafeIntegerPaise(paise, 'paise');
  return paise / 100;
}

/**
 * Formats integer paise in Indian numbering system (e.g., 12485050 -> "₹1,24,850.50").
 */
export function formatInr(paise: number, options?: { showDecimals?: boolean }): string {
  assertSafeIntegerPaise(paise, 'paise');
  const showDecimals = options?.showDecimals ?? true;
  const negative = paise < 0;
  const abs = Math.abs(paise);
  const rupeesInt = Math.floor(abs / 100);
  const remPaise = abs % 100;

  const formattedInt = formatIndianInteger(rupeesInt);
  const sign = negative ? '-' : '';

  if (!showDecimals && remPaise === 0) {
    return `${sign}₹${formattedInt}`;
  }
  return `${sign}₹${formattedInt}.${String(remPaise).padStart(2, '0')}`;
}

function formatIndianInteger(n: number): string {
  const s = String(n);
  if (s.length <= 3) return s;
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3);
  const groupedRest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${groupedRest},${last3}`;
}

export function sumPaise(amounts: readonly number[]): number {
  let total = 0;
  for (const amt of amounts) {
    assertSafeIntegerPaise(amt, 'sum item');
    total += amt;
  }
  return assertSafeIntegerPaise(total, 'sum total');
}

/**
 * Computes round(paise * rate) where rate is e.g. 0.12 for 12%.
 */
export function percentOfPaise(paise: number, rate: number): number {
  assertSafeIntegerPaise(paise, 'paise');
  if (!Number.isFinite(rate) || rate < 0) {
    throw new RangeError(`rate must be a non-negative finite number, got ${String(rate)}`);
  }
  return Math.round(paise * rate);
}

/**
 * ESIC statutory rounding: fractional paise/rupees round UP (Math.ceil).
 */
export function ceilPercentOfPaise(paise: number, rate: number): number {
  assertSafeIntegerPaise(paise, 'paise');
  if (!Number.isFinite(rate) || rate < 0) {
    throw new RangeError(`rate must be a non-negative finite number, got ${String(rate)}`);
  }
  return Math.ceil(paise * rate);
}

/**
 * Pro-rata calculation in integer paise: round((monthlyPaise * payableUnits) / totalUnits).
 */
export function proRataPaise(monthlyPaise: number, payableDays: number, totalMonthDays: number): number {
  assertSafeIntegerPaise(monthlyPaise, 'monthlyPaise');
  if (totalMonthDays <= 0 || payableDays < 0) {
    throw new RangeError(
      `Invalid pro-rata bounds: payableDays=${payableDays}, totalMonthDays=${totalMonthDays}`,
    );
  }
  if (payableDays === 0) return 0;
  if (payableDays === totalMonthDays) return monthlyPaise;
  return Math.round((monthlyPaise * payableDays) / totalMonthDays);
}
