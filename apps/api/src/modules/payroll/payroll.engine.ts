import {
  STATUTORY_LIMITS,
  assertSafeIntegerPaise,
  calculateProfessionalTaxPaise,
  ceilPercentOfPaise,
  daysInMonth,
  percentOfPaise,
  proRataPaise,
  sumPaise,
} from '@sukhochaya/shared';

export interface SalaryStructureSegmentInput {
  effectiveFromDay: number; // 1..31
  effectiveToDay: number;   // 1..31
  payableDaysInSegment: number;
  basicPaise: number;
  hraPaise: number;
  conveyancePaise: number;
  medicalAllowancePaise: number;
  specialAllowancePaise: number;
  fixedIncentivePaise: number;
  overtimeHourlyRatePaise: number | null;
}

export interface PayrollEmployeeInput {
  employeeId: string;
  year: number;
  month: number; // 1..12
  stateCode: string;
  joiningDate: string; // YYYY-MM-DD
  exitDate: string | null; // YYYY-MM-DD
  presentDays: number;
  paidLeaveDays: number;
  lopDays: number;
  overtimeMinutes: number;
  overtimeMultiplier: number; // e.g. 2.0
  isOvertimeEligible: boolean;
  isPfApplicable: boolean;
  isPfCappedAt15k: boolean;
  isEpsEligible: boolean;
  isEsicApplicable: boolean;
  esicContributionPeriodLocked: boolean; // True if base gross <= 21k at start of Apr-Sep or Oct-Mar period
  isPtApplicable: boolean;
  taxRegime: 'NEW' | 'OLD';
  ytdTaxableIncomePaise: number;
  ytdTdsDeductedPaise: number;
  arrearsPaise?: number;
  variableIncentivePaise?: number;
  scheduledAdvanceEmiPaise?: number;
  otherDeductionsPaise?: number;
  segments: readonly SalaryStructureSegmentInput[];
}

export interface PayslipComputed {
  calendarDays: number;
  payableDays: number;
  presentDays: number;
  paidLeaveDays: number;
  lopDays: number;
  overtimeHours: number;

  basicPaise: number;
  hraPaise: number;
  conveyancePaise: number;
  medicalPaise: number;
  specialAllowancePaise: number;
  overtimePayPaise: number;
  incentivePaise: number;
  arrearsPaise: number;
  grossEarnedPaise: number;

  epfEmployeePaise: number;
  esicEmployeePaise: number;
  profTaxPaise: number;
  tdsPaise: number;
  advanceRecoveryPaise: number;
  otherDeductionsPaise: number;
  totalDeductionsPaise: number;

  epfEmployerPaise: number;
  epsEmployerPaise: number;
  esicEmployerPaise: number;

  netPayPaise: number;
  uncoveredShortfallPaise: number;
}

/**
 * Computes annual income tax (in paise) under Indian FY 2025-26/2026-27 New or Old Regime,
 * including Standard Deduction, Section 87A rebate, and 4% Health & Education Cess.
 */
export function computeProjectedAnnualTaxPaise(params: {
  annualGrossPaise: number;
  annualEmployeePfPaise: number;
  taxRegime: 'NEW' | 'OLD';
}): number {
  const gross = Math.max(0, assertSafeIntegerPaise(params.annualGrossPaise, 'annualGrossPaise'));

  if (params.taxRegime === 'NEW') {
    const stdDeduction = 7_500_000; // ₹75,000
    const taxable = Math.max(0, gross - stdDeduction);
    // Sec 87A rebate: zero tax if taxable income <= ₹12,00,000 under New Regime
    if (taxable <= 120_000_000) {
      return 0;
    }

    const slabs: Array<{ limit: number; rate: number }> = [
      { limit: 40_000_000, rate: 0.0 },   // 0 - 4L
      { limit: 80_000_000, rate: 0.05 },  // 4L - 8L
      { limit: 120_000_000, rate: 0.10 }, // 8L - 12L
      { limit: 160_000_000, rate: 0.15 }, // 12L - 16L
      { limit: 200_000_000, rate: 0.20 }, // 16L - 20L
      { limit: 240_000_000, rate: 0.25 }, // 20L - 24L
      { limit: Number.MAX_SAFE_INTEGER, rate: 0.30 },
    ];

    let tax = 0;
    let prevLimit = 0;
    for (const slab of slabs) {
      if (taxable <= prevLimit) break;
      const chunk = Math.min(taxable, slab.limit) - prevLimit;
      tax += Math.round(chunk * slab.rate);
      prevLimit = slab.limit;
    }
    return Math.round(tax * 1.04); // +4% Health & Education Cess
  }

  // OLD REGIME
  const stdDeduction = 5_000_000; // ₹50,000
  const sec80c = Math.min(15_000_000, Math.max(0, params.annualEmployeePfPaise));
  const taxable = Math.max(0, gross - stdDeduction - sec80c);
  if (taxable <= 50_000_000) {
    return 0; // Sec 87A rebate up to ₹5L
  }

  let tax = 0;
  if (taxable > 100_000_000) {
    tax += Math.round((taxable - 100_000_000) * 0.30);
    tax += Math.round(50_000_000 * 0.20);
    tax += Math.round(25_000_000 * 0.05);
  } else if (taxable > 50_000_000) {
    tax += Math.round((taxable - 50_000_000) * 0.20);
    tax += Math.round(25_000_000 * 0.05);
  }
  return Math.round(tax * 1.04);
}

/**
 * Remaining months in Indian Financial Year (Apr=12 remaining .. Mar=1 remaining).
 */
export function getRemainingFyMonths(month: number): number {
  return month >= 4 ? 16 - month : 4 - month;
}

export function computeEmployeePayslip(input: PayrollEmployeeInput): PayslipComputed {
  const calendarDays = daysInMonth(input.year, input.month);
  if (input.segments.length === 0) {
    throw new Error(`No salary structure segment provided for employee ${input.employeeId}`);
  }

  let basicPaise = 0;
  let hraPaise = 0;
  let conveyancePaise = 0;
  let medicalPaise = 0;
  let specialAllowancePaise = 0;
  let fixedIncentiveEarned = 0;
  let payableDays = 0;

  for (const seg of input.segments) {
    payableDays += seg.payableDaysInSegment;
    basicPaise += proRataPaise(seg.basicPaise, seg.payableDaysInSegment, calendarDays);
    hraPaise += proRataPaise(seg.hraPaise, seg.payableDaysInSegment, calendarDays);
    conveyancePaise += proRataPaise(seg.conveyancePaise, seg.payableDaysInSegment, calendarDays);
    medicalPaise += proRataPaise(seg.medicalAllowancePaise, seg.payableDaysInSegment, calendarDays);
    specialAllowancePaise += proRataPaise(
      seg.specialAllowancePaise,
      seg.payableDaysInSegment,
      calendarDays,
    );
    fixedIncentiveEarned += proRataPaise(
      seg.fixedIncentivePaise,
      seg.payableDaysInSegment,
      calendarDays,
    );
  }

  const latestSegment = input.segments[input.segments.length - 1]!;
  const overtimeHours = input.isOvertimeEligible
    ? Math.round((input.overtimeMinutes / 60) * 100) / 100
    : 0;

  let overtimePayPaise = 0;
  if (input.isOvertimeEligible && input.overtimeMinutes > 0) {
    const hourlyRate =
      latestSegment.overtimeHourlyRatePaise ??
      Math.round((latestSegment.basicPaise / (calendarDays * 8)) * input.overtimeMultiplier);
    overtimePayPaise = Math.round((input.overtimeMinutes / 60) * hourlyRate);
  }

  const incentivePaise = fixedIncentiveEarned + (input.variableIncentivePaise ?? 0);
  const arrearsPaise = input.arrearsPaise ?? 0;

  const grossEarnedPaise = sumPaise([
    basicPaise,
    hraPaise,
    conveyancePaise,
    medicalPaise,
    specialAllowancePaise,
    overtimePayPaise,
    incentivePaise,
    arrearsPaise,
  ]);

  // 1. EPF & EPS
  let epfEmployeePaise = 0;
  let epfEmployerPaise = 0;
  let epsEmployerPaise = 0;

  if (input.isPfApplicable && basicPaise > 0) {
    const pfWage = input.isPfCappedAt15k
      ? Math.min(basicPaise, STATUTORY_LIMITS.EPF_WAGE_CEILING_PAISE)
      : basicPaise;
    epfEmployeePaise = percentOfPaise(pfWage, STATUTORY_LIMITS.EPF_EMPLOYEE_RATE);
    const employerTotal = percentOfPaise(pfWage, STATUTORY_LIMITS.EPF_EMPLOYER_TOTAL_RATE);
    epsEmployerPaise = input.isEpsEligible
      ? percentOfPaise(
          Math.min(pfWage, STATUTORY_LIMITS.EPF_WAGE_CEILING_PAISE),
          STATUTORY_LIMITS.EPS_EMPLOYER_RATE,
        )
      : 0;
    epfEmployerPaise = Math.max(0, employerTotal - epsEmployerPaise);
  }

  // 2. ESIC (supports 6-month contribution period lock-in!)
  let esicEmployeePaise = 0;
  let esicEmployerPaise = 0;
  const baseMonthlyGross =
    latestSegment.basicPaise +
    latestSegment.hraPaise +
    latestSegment.conveyancePaise +
    latestSegment.medicalAllowancePaise +
    latestSegment.specialAllowancePaise +
    latestSegment.fixedIncentivePaise;

  const esicEligible =
    input.isEsicApplicable &&
    grossEarnedPaise > 0 &&
    (input.esicContributionPeriodLocked ||
      baseMonthlyGross <= STATUTORY_LIMITS.ESIC_GROSS_THRESHOLD_PAISE);

  if (esicEligible) {
    esicEmployeePaise = ceilPercentOfPaise(grossEarnedPaise, STATUTORY_LIMITS.ESIC_EMPLOYEE_RATE);
    esicEmployerPaise = ceilPercentOfPaise(grossEarnedPaise, STATUTORY_LIMITS.ESIC_EMPLOYER_RATE);
  }

  // 3. Professional Tax
  const profTaxPaise = input.isPtApplicable
    ? calculateProfessionalTaxPaise(input.stateCode, grossEarnedPaise, input.month)
    : 0;

  // 4. Projected Monthly TDS
  const remainingMonths = getRemainingFyMonths(input.month);
  const projectedAnnualGross =
    input.ytdTaxableIncomePaise + grossEarnedPaise * remainingMonths;
  const projectedAnnualTax = computeProjectedAnnualTaxPaise({
    annualGrossPaise: projectedAnnualGross,
    annualEmployeePfPaise: epfEmployeePaise * 12,
    taxRegime: input.taxRegime,
  });
  const remainingTax = Math.max(0, projectedAnnualTax - input.ytdTdsDeductedPaise);
  const tdsPaise = Math.round(remainingTax / remainingMonths);

  // 5. Statutory Deductions + Safe Voluntary Recoveries (never let netPay < 0)
  const statutoryDeductions = sumPaise([epfEmployeePaise, esicEmployeePaise, profTaxPaise, tdsPaise]);
  const availableAfterStatutory = Math.max(0, grossEarnedPaise - statutoryDeductions);

  const requestedAdvance = Math.max(0, input.scheduledAdvanceEmiPaise ?? 0);
  const requestedOther = Math.max(0, input.otherDeductionsPaise ?? 0);

  const advanceRecoveryPaise = Math.min(requestedAdvance, availableAfterStatutory);
  const remainingForOther = Math.max(0, availableAfterStatutory - advanceRecoveryPaise);
  const otherDeductionsPaise = Math.min(requestedOther, remainingForOther);

  const totalDeductionsPaise = Math.min(
    grossEarnedPaise,
    sumPaise([statutoryDeductions, advanceRecoveryPaise, otherDeductionsPaise]),
  );
  const netPayPaise = grossEarnedPaise - totalDeductionsPaise;
  const uncoveredShortfallPaise = Math.max(
    0,
    statutoryDeductions + requestedAdvance + requestedOther - totalDeductionsPaise,
  );

  return {
    calendarDays,
    payableDays,
    presentDays: input.presentDays,
    paidLeaveDays: input.paidLeaveDays,
    lopDays: input.lopDays,
    overtimeHours,
    basicPaise,
    hraPaise,
    conveyancePaise,
    medicalPaise,
    specialAllowancePaise,
    overtimePayPaise,
    incentivePaise,
    arrearsPaise,
    grossEarnedPaise,
    epfEmployeePaise,
    esicEmployeePaise,
    profTaxPaise,
    tdsPaise,
    advanceRecoveryPaise,
    otherDeductionsPaise,
    totalDeductionsPaise,
    epfEmployerPaise,
    epsEmployerPaise,
    esicEmployerPaise,
    netPayPaise,
    uncoveredShortfallPaise,
  };
}
