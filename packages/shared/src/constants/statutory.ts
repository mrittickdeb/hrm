/**
 * Indian Statutory Payroll Constants & State Professional Tax Slab Tables.
 * All monetary thresholds are in integer PAISE (₹1 = 100 paise).
 */

export const STATUTORY_LIMITS = {
  EPF_WAGE_CEILING_PAISE: 1_500_000, // ₹15,000.00
  EPF_EMPLOYEE_RATE: 0.12,
  EPF_EMPLOYER_TOTAL_RATE: 0.12,
  EPS_EMPLOYER_RATE: 0.0833,

  ESIC_GROSS_THRESHOLD_PAISE: 2_100_000, // ₹21,000.00
  ESIC_PWD_GROSS_THRESHOLD_PAISE: 2_500_000, // ₹25,000.00
  ESIC_EMPLOYEE_RATE: 0.0075, // 0.75%
  ESIC_EMPLOYER_RATE: 0.0325, // 3.25%
} as const;

export interface PtSlab {
  minGrossPaise: number;
  maxGrossPaise: number | null; // null = infinity
  taxPaise: number;
  februaryTaxPaise?: number; // e.g., Maharashtra ₹300 in Feb to total ₹2,500/yr
}

export const STATE_PT_SLABS: Record<string, readonly PtSlab[]> = {
  // West Bengal (Sukhochaya Head Office / Plant)
  WB: [
    { minGrossPaise: 0, maxGrossPaise: 1_000_000, taxPaise: 0 },
    { minGrossPaise: 1_000_001, maxGrossPaise: 1_500_000, taxPaise: 11_000 }, // ₹110
    { minGrossPaise: 1_500_001, maxGrossPaise: 2_500_000, taxPaise: 13_000 }, // ₹130
    { minGrossPaise: 2_500_001, maxGrossPaise: 4_000_000, taxPaise: 15_000 }, // ₹150
    { minGrossPaise: 4_000_001, maxGrossPaise: null, taxPaise: 20_000 }, // ₹200
  ],
  // Maharashtra
  MH: [
    { minGrossPaise: 0, maxGrossPaise: 750_000, taxPaise: 0 },
    { minGrossPaise: 750_001, maxGrossPaise: 1_000_000, taxPaise: 17_500 }, // ₹175
    { minGrossPaise: 1_000_001, maxGrossPaise: null, taxPaise: 20_000, februaryTaxPaise: 30_000 },
  ],
  // Karnataka
  KA: [
    { minGrossPaise: 0, maxGrossPaise: 2_499_900, taxPaise: 0 },
    { minGrossPaise: 2_499_901, maxGrossPaise: null, taxPaise: 20_000 }, // ₹200
  ],
  // Gujarat
  GJ: [
    { minGrossPaise: 0, maxGrossPaise: 1_200_000, taxPaise: 0 },
    { minGrossPaise: 1_200_001, maxGrossPaise: null, taxPaise: 20_000 },
  ],
};

export function calculateProfessionalTaxPaise(
  stateCode: string,
  grossEarnedPaise: number,
  month: number,
): number {
  if (grossEarnedPaise <= 0) return 0;
  const slabs = STATE_PT_SLABS[stateCode.toUpperCase()];
  if (!slabs) return 0;

  for (const slab of slabs) {
    const withinMin = grossEarnedPaise >= slab.minGrossPaise;
    const withinMax = slab.maxGrossPaise === null || grossEarnedPaise <= slab.maxGrossPaise;
    if (withinMin && withinMax) {
      if (month === 2 && slab.februaryTaxPaise !== undefined) {
        return slab.februaryTaxPaise;
      }
      return slab.taxPaise;
    }
  }
  return 0;
}

/**
 * Checks whether a month falls in ESIC Contribution Period 1 (Apr-Sep) or Period 2 (Oct-Mar).
 */
export function getEsicContributionPeriod(year: number, month: number): string {
  if (month >= 4 && month <= 9) {
    return `${year}-APR-SEP`;
  }
  const fyStartYear = month >= 10 ? year : year - 1;
  return `${fyStartYear}-OCT-MAR`;
}
