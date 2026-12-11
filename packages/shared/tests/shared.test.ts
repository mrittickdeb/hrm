import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  addCalendarDays,
  calculateProfessionalTaxPaise,
  ceilPercentOfPaise,
  daysInMonth,
  formatInr,
  getEsicContributionPeriod,
  getShiftWindowUtc,
  istDateTimeToUtc,
  minutesBetween,
  percentOfPaise,
  proRataPaise,
  rupeesToPaise,
  sumPaise,
  toIstDateString,
} from '../src/index.js';

describe('@sukhochaya/shared money helpers', () => {
  it('converts rupees to exact integer paise without floating-point errors', () => {
    expect(rupeesToPaise(19.99)).toBe(1999);
    expect(rupeesToPaise(24850.5)).toBe(2485050);
    expect(rupeesToPaise(0.1 + 0.2)).toBe(30);
  });

  it('formats INR with Indian comma grouping', () => {
    expect(formatInr(0)).toBe('₹0.00');
    expect(formatInr(123400)).toBe('₹1,234.00');
    expect(formatInr(12485050)).toBe('₹1,24,850.50');
    expect(formatInr(1000000000)).toBe('₹1,00,00,000.00');
    expect(formatInr(-50000)).toBe('-₹500.00');
    expect(formatInr(2500000, { showDecimals: false })).toBe('₹25,000');
  });

  it('computes pro-rata, EPF, and ESIC ceil rounding deterministically', () => {
    expect(proRataPaise(3_100_000, 17, 31)).toBe(1_700_000);
    expect(percentOfPaise(1_500_000, 0.12)).toBe(180_000); // ₹1,800.00 EPF
    expect(ceilPercentOfPaise(2_000_100, 0.0075)).toBe(15_001); // ceil(15000.75) = 15001 paise
    expect(sumPaise([100, 250, -50])).toBe(300);
  });

  it('property: proRataPaise(m, d, d) === m and bounds check holds', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 50_000_000 }),
        fc.integer({ min: 28, max: 31 }),
        (monthlyPaise, monthDays) => {
          expect(proRataPaise(monthlyPaise, monthDays, monthDays)).toBe(monthlyPaise);
          expect(proRataPaise(monthlyPaise, 0, monthDays)).toBe(0);
        },
      ),
    );
  });
});

describe('@sukhochaya/shared IST date & cross-midnight shift helpers', () => {
  it('handles leap-year February vs non-leap February', () => {
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2026, 12)).toBe(31);
  });

  it('converts UTC boundary instants accurately to IST calendar dates', () => {
    // 2026-12-10T18:35:00Z == 2026-12-11T00:05:00+05:30 (IST)
    const utc = new Date('2026-12-10T18:35:00.000Z');
    expect(toIstDateString(utc)).toBe('2026-12-11');
    expect(addCalendarDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('computes cross-midnight night shift window (22:00 -> 06:00) accurately', () => {
    const { startUtc, endUtc, isCrossMidnight } = getShiftWindowUtc('2026-12-10', '22:00', '06:00');
    expect(isCrossMidnight).toBe(true);
    expect(minutesBetween(startUtc, endUtc)).toBe(480); // 8 hours
    expect(toIstDateString(startUtc)).toBe('2026-12-10');
    expect(toIstDateString(endUtc)).toBe('2026-12-11');
    expect(startUtc.toISOString()).toBe(istDateTimeToUtc('2026-12-10', '22:00').toISOString());
  });
});

describe('@sukhochaya/shared Indian statutory helpers', () => {
  it('computes West Bengal and Maharashtra PT slabs including MH Feb ₹300 rule', () => {
    expect(calculateProfessionalTaxPaise('WB', 900_000, 6)).toBe(0);
    expect(calculateProfessionalTaxPaise('WB', 1_200_000, 6)).toBe(11_000);
    expect(calculateProfessionalTaxPaise('WB', 2_600_000, 6)).toBe(15_000);
    expect(calculateProfessionalTaxPaise('WB', 5_000_000, 6)).toBe(20_000);

    expect(calculateProfessionalTaxPaise('MH', 2_500_000, 1)).toBe(20_000);
    expect(calculateProfessionalTaxPaise('MH', 2_500_000, 2)).toBe(30_000);
  });

  it('resolves ESIC 6-month contribution period correctly across year boundary', () => {
    expect(getEsicContributionPeriod(2026, 4)).toBe('2026-APR-SEP');
    expect(getEsicContributionPeriod(2026, 9)).toBe('2026-APR-SEP');
    expect(getEsicContributionPeriod(2026, 10)).toBe('2026-OCT-MAR');
    expect(getEsicContributionPeriod(2027, 2)).toBe('2026-OCT-MAR');
  });
});
