import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { rupeesToPaise } from '@sukhochaya/shared';
import {
  computeEmployeePayslip,
  computeProjectedAnnualTaxPaise,
  type PayrollEmployeeInput,
} from '../src/modules/payroll/payroll.engine.js';

function makeBaseInput(overrides: Partial<PayrollEmployeeInput> = {}): PayrollEmployeeInput {
  return {
    employeeId: 'emp_1',
    year: 2026,
    month: 6, // June (30 days)
    stateCode: 'WB',
    joiningDate: '2025-01-01',
    exitDate: null,
    presentDays: 26,
    paidLeaveDays: 4,
    lopDays: 0,
    overtimeMinutes: 0,
    overtimeMultiplier: 2.0,
    isOvertimeEligible: true,
    isPfApplicable: true,
    isPfCappedAt15k: true,
    isEpsEligible: true,
    isEsicApplicable: true,
    esicContributionPeriodLocked: false,
    isPtApplicable: true,
    taxRegime: 'NEW',
    ytdTaxableIncomePaise: 0,
    ytdTdsDeductedPaise: 0,
    segments: [
      {
        effectiveFromDay: 1,
        effectiveToDay: 30,
        payableDaysInSegment: 30,
        basicPaise: rupeesToPaise(10_000),
        hraPaise: rupeesToPaise(5_000),
        conveyancePaise: rupeesToPaise(1_600),
        medicalAllowancePaise: 0,
        specialAllowancePaise: rupeesToPaise(1_900),
        fixedIncentivePaise: 0,
        overtimeHourlyRatePaise: null,
      },
    ],
    ...overrides,
  };
}

describe('Indian Payroll Engine — Statutory & Edge-Case Verification', () => {
  it('computes factory worker full month with EPF (12%), ESIC (0.75% ceil), and WB PT', () => {
    const slip = computeEmployeePayslip(makeBaseInput());
    expect(slip.grossEarnedPaise).toBe(rupeesToPaise(18_500));
    expect(slip.epfEmployeePaise).toBe(rupeesToPaise(1_200)); // 12% of 10,000 Basic
    expect(slip.epsEmployerPaise).toBe(rupeesToPaise(833)); // 8.33% of 10,000
    expect(slip.epfEmployerPaise).toBe(rupeesToPaise(367)); // 1200 - 833
    // ESIC: ceil(1850000 * 0.0075) = 13875 paise = ₹138.75
    expect(slip.esicEmployeePaise).toBe(13_875);
    // WB PT for ₹18,500 = ₹130
    expect(slip.profTaxPaise).toBe(rupeesToPaise(130));
    expect(slip.tdsPaise).toBe(0);
    expect(slip.netPayPaise).toBe(slip.grossEarnedPaise - slip.totalDeductionsPaise);
  });

  it('enforces ESIC 6-month contribution lock-in even when overtime pushes gross over ₹21,000', () => {
    // Base gross is ₹18,500 (locked for Apr-Sep), adds 30h OT -> crosses ₹21,000
    const slip = computeEmployeePayslip(
      makeBaseInput({
        esicContributionPeriodLocked: true,
        overtimeMinutes: 2400, // 40 hours -> pushes gross well above ₹21,000
      }),
    );
    expect(slip.grossEarnedPaise).toBeGreaterThan(rupeesToPaise(21_000));
    expect(slip.esicEmployeePaise).toBeGreaterThan(0);
    expect(slip.esicEmployerPaise).toBeGreaterThan(0);
  });

  it('handles mid-month salary revision by splitting segments accurately', () => {
    const slip = computeEmployeePayslip(
      makeBaseInput({
        year: 2026,
        month: 6, // 30 days
        segments: [
          {
            effectiveFromDay: 1,
            effectiveToDay: 15,
            payableDaysInSegment: 15,
            basicPaise: rupeesToPaise(12_000),
            hraPaise: rupeesToPaise(6_000),
            conveyancePaise: 0,
            medicalAllowancePaise: 0,
            specialAllowancePaise: rupeesToPaise(2_000),
            fixedIncentivePaise: 0,
            overtimeHourlyRatePaise: null,
          },
          {
            effectiveFromDay: 16,
            effectiveToDay: 30,
            payableDaysInSegment: 15,
            basicPaise: rupeesToPaise(16_000),
            hraPaise: rupeesToPaise(8_000),
            conveyancePaise: 0,
            medicalAllowancePaise: 0,
            specialAllowancePaise: rupeesToPaise(6_000),
            fixedIncentivePaise: 0,
            overtimeHourlyRatePaise: null,
          },
        ],
      }),
    );

    // 50% of 20k + 50% of 30k = ₹25,000
    expect(slip.grossEarnedPaise).toBe(rupeesToPaise(25_000));
    // Basic earned = 6k + 8k = ₹14,000
    expect(slip.basicPaise).toBe(rupeesToPaise(14_000));
  });

  it('applies EPF ₹15,000 cap vs uncapped setting and skips EPS if ineligible', () => {
    const capped = computeEmployeePayslip(
      makeBaseInput({
        isPfCappedAt15k: true,
        isEsicApplicable: false,
        segments: [
          {
            effectiveFromDay: 1,
            effectiveToDay: 30,
            payableDaysInSegment: 30,
            basicPaise: rupeesToPaise(30_000),
            hraPaise: rupeesToPaise(15_000),
            conveyancePaise: 0,
            medicalAllowancePaise: 0,
            specialAllowancePaise: rupeesToPaise(5_000),
            fixedIncentivePaise: 0,
            overtimeHourlyRatePaise: null,
          },
        ],
      }),
    );
    expect(capped.epfEmployeePaise).toBe(rupeesToPaise(1_800)); // 12% of ₹15,000

    const uncappedNoEps = computeEmployeePayslip(
      makeBaseInput({
        isPfCappedAt15k: false,
        isEpsEligible: false,
        isEsicApplicable: false,
        segments: [
          {
            effectiveFromDay: 1,
            effectiveToDay: 30,
            payableDaysInSegment: 30,
            basicPaise: rupeesToPaise(30_000),
            hraPaise: rupeesToPaise(15_000),
            conveyancePaise: 0,
            medicalAllowancePaise: 0,
            specialAllowancePaise: rupeesToPaise(5_000),
            fixedIncentivePaise: 0,
            overtimeHourlyRatePaise: null,
          },
        ],
      }),
    );
    expect(uncappedNoEps.epfEmployeePaise).toBe(rupeesToPaise(3_600));
    expect(uncappedNoEps.epsEmployerPaise).toBe(0);
    expect(uncappedNoEps.epfEmployerPaise).toBe(rupeesToPaise(3_600));
  });

  it('handles leap-year February (29 days) and Maharashtra ₹300 Feb PT', () => {
    const slip = computeEmployeePayslip(
      makeBaseInput({
        year: 2024,
        month: 2,
        stateCode: 'MH',
        isEsicApplicable: false,
        segments: [
          {
            effectiveFromDay: 1,
            effectiveToDay: 29,
            payableDaysInSegment: 29,
            basicPaise: rupeesToPaise(25_000),
            hraPaise: rupeesToPaise(10_000),
            conveyancePaise: 0,
            medicalAllowancePaise: 0,
            specialAllowancePaise: 0,
            fixedIncentivePaise: 0,
            overtimeHourlyRatePaise: null,
          },
        ],
      }),
    );
    expect(slip.calendarDays).toBe(29);
    expect(slip.profTaxPaise).toBe(rupeesToPaise(300));
  });

  it('caps advance EMI recovery so netPayPaise never becomes negative', () => {
    const slip = computeEmployeePayslip(
      makeBaseInput({
        scheduledAdvanceEmiPaise: rupeesToPaise(25_000), // More than monthly salary!
      }),
    );
    expect(slip.netPayPaise).toBe(0);
    expect(slip.uncoveredShortfallPaise).toBeGreaterThan(0);
  });

  it('computes New Regime TDS accurately with ₹75k std deduction and Sec 87A ₹12L rebate', () => {
    // ₹12,50,000 gross - ₹75,000 std ded = ₹11,75,000 <= ₹12L -> ₹0 tax
    expect(
      computeProjectedAnnualTaxPaise({
        annualGrossPaise: rupeesToPaise(1_250_000),
        annualEmployeePfPaise: 0,
        taxRegime: 'NEW',
      }),
    ).toBe(0);

    // ₹18,00,000 gross -> taxable ₹17,25,000 -> substantial tax + 4% cess
    const highTax = computeProjectedAnnualTaxPaise({
      annualGrossPaise: rupeesToPaise(1_800_000),
      annualEmployeePfPaise: 0,
      taxRegime: 'NEW',
    });
    expect(highTax).toBeGreaterThan(rupeesToPaise(140_000));
  });

  it('property-based invariant: gross - totalDeductions === netPay and netPay >= 0 for all inputs', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 5_000, max: 150_000 }),
        fc.integer({ min: 0, max: 28 }),
        fc.integer({ min: 0, max: 3000 }),
        fc.integer({ min: 0, max: 50_000 }),
        (basicRupees, payableDays, otMins, advanceRupees) => {
          const slip = computeEmployeePayslip(
            makeBaseInput({
              year: 2026,
              month: 2, // 28 days
              overtimeMinutes: otMins,
              scheduledAdvanceEmiPaise: rupeesToPaise(advanceRupees),
              segments: [
                {
                  effectiveFromDay: 1,
                  effectiveToDay: 28,
                  payableDaysInSegment: payableDays,
                  basicPaise: rupeesToPaise(basicRupees),
                  hraPaise: rupeesToPaise(Math.round(basicRupees * 0.4)),
                  conveyancePaise: rupeesToPaise(1_600),
                  medicalAllowancePaise: 0,
                  specialAllowancePaise: rupeesToPaise(2_000),
                  fixedIncentivePaise: 0,
                  overtimeHourlyRatePaise: null,
                },
              ],
            }),
          );
          expect(slip.netPayPaise).toBeGreaterThanOrEqual(0);
          expect(slip.grossEarnedPaise - slip.totalDeductionsPaise).toBe(slip.netPayPaise);
        },
      ),
    );
  });
});
