import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatInr } from '@sukhochaya/shared';
import { Colors, Radii, Spacing, Typography } from '../theme/tokens';
import { LedgerCard } from './LedgerCard';
import { StatusBadge } from './StatusBadge';

export interface PayslipViewModel {
  id: string;
  year: number;
  month: number;
  calendarDays: number;
  payableDays: number;
  lopDays: number;
  overtimeHours: number;
  basicPaise: number;
  hraPaise: number;
  conveyancePaise: number;
  specialAllowancePaise: number;
  overtimePayPaise: number;
  incentivePaise: number;
  grossEarnedPaise: number;
  epfEmployeePaise: number;
  esicEmployeePaise: number;
  profTaxPaise: number;
  tdsPaise: number;
  totalDeductionsPaise: number;
  netPayPaise: number;
  paymentStatus: string;
  paymentReference: string | null;
}

const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function LedgerLine({
  label,
  paise,
  bold = false,
}: {
  label: string;
  paise: number;
  bold?: boolean;
}) {
  return (
    <View style={styles.line}>
      <Text style={[Typography.body, bold && styles.boldText]}>{label}</Text>
      <Text style={[Typography.body, Typography.tabular, bold && styles.boldText]}>
        {formatInr(paise)}
      </Text>
    </View>
  );
}

export function PayslipLedgerSheet({
  slip,
  onDownloadPdf,
  downloading,
}: {
  slip: PayslipViewModel;
  onDownloadPdf?: (slip: PayslipViewModel) => void;
  downloading?: boolean;
}) {
  const monthLabel = `${MONTH_NAMES[slip.month - 1] ?? slip.month} ${slip.year}`;
  return (
    <LedgerCard style={styles.sheet}>
      <View style={styles.header}>
        <View>
          <Text style={Typography.micro}>SUKHOCHAYA TRADING PVT. LTD.</Text>
          <Text style={Typography.h2}>Payslip · {monthLabel}</Text>
        </View>
        <StatusBadge
          label={slip.paymentStatus}
          tone={slip.paymentStatus === 'PAID' ? 'present' : 'neutral'}
        />
      </View>

      <View style={styles.metaBar}>
        <Text style={Typography.caption}>
          Paid Days: {slip.payableDays}/{slip.calendarDays}
        </Text>
        <Text style={Typography.caption}>LOP: {slip.lopDays}</Text>
        <Text style={Typography.caption}>OT: {slip.overtimeHours}h</Text>
      </View>

      <Text style={[Typography.micro, styles.sectionTitle]}>EARNINGS</Text>
      <LedgerLine label="Basic Salary" paise={slip.basicPaise} />
      <LedgerLine label="HRA" paise={slip.hraPaise} />
      <LedgerLine label="Conveyance" paise={slip.conveyancePaise} />
      <LedgerLine label="Special Allowance" paise={slip.specialAllowancePaise} />
      {slip.overtimePayPaise > 0 ? (
        <LedgerLine label="Overtime Pay" paise={slip.overtimePayPaise} />
      ) : null}
      {slip.incentivePaise > 0 ? (
        <LedgerLine label="Incentives" paise={slip.incentivePaise} />
      ) : null}
      <View style={styles.subtotal}>
        <LedgerLine label="Gross Earnings" paise={slip.grossEarnedPaise} bold />
      </View>

      <Text style={[Typography.micro, styles.sectionTitle]}>STATUTORY & DEDUCTIONS</Text>
      <LedgerLine label="EPF (Employee 12%)" paise={slip.epfEmployeePaise} />
      <LedgerLine label="ESIC (0.75%)" paise={slip.esicEmployeePaise} />
      <LedgerLine label="Professional Tax" paise={slip.profTaxPaise} />
      <LedgerLine label="TDS (Income Tax)" paise={slip.tdsPaise} />
      <View style={styles.subtotal}>
        <LedgerLine label="Total Deductions" paise={slip.totalDeductionsPaise} bold />
      </View>

      <View style={styles.netBox}>
        <Text style={Typography.micro}>NET PAYABLE</Text>
        <Text style={[Typography.display, { color: Colors.brandPrimary }]}>
          {formatInr(slip.netPayPaise)}
        </Text>
        {slip.paymentReference ? (
          <Text style={[Typography.caption, Typography.tabular]}>
            Ref: {slip.paymentReference}
          </Text>
        ) : null}
      </View>

      {onDownloadPdf ? (
        <Pressable
          disabled={downloading}
          onPress={() => onDownloadPdf(slip)}
          style={[styles.pdfBtn, downloading && { opacity: 0.6 }]}
        >
          <Text style={styles.pdfBtnText}>
            {downloading ? 'Preparing Official PDF...' : 'Download & Share Official PDF'}
          </Text>
        </Pressable>
      ) : null}
    </LedgerCard>
  );
}

const styles = StyleSheet.create({
  sheet: {
    gap: Spacing.xs,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  metaBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: Colors.surfaceSubtle,
    borderRadius: Radii.badge,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    marginVertical: Spacing.sm,
  },
  sectionTitle: {
    marginTop: Spacing.sm,
    marginBottom: 4,
  },
  line: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 5,
  },
  boldText: {
    fontWeight: '700',
  },
  subtotal: {
    borderTopWidth: 1,
    borderTopColor: Colors.divider,
    marginTop: 4,
    paddingTop: 4,
  },
  netBox: {
    marginTop: Spacing.md,
    backgroundColor: Colors.brandSoft,
    borderRadius: Radii.control,
    padding: Spacing.md,
    gap: 4,
  },
  pdfBtn: {
    marginTop: Spacing.sm,
    backgroundColor: Colors.inkPrimary,
    borderRadius: Radii.control,
    paddingVertical: 12,
    alignItems: 'center',
  },
  pdfBtnText: {
    color: Colors.inkInverse,
    fontWeight: '700',
    fontSize: 13,
  },
});
