import crypto from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { PayrollRunStatus } from '@sukhochaya/shared';

export interface SalaryStructureRecord {
  id: string;
  employeeId: string;
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo: string | null;
  monthlyCtcPaise: number;
  basicPaise: number;
  hraPaise: number;
  conveyancePaise: number;
  medicalAllowancePaise: number;
  specialAllowancePaise: number;
  fixedIncentivePaise: number;
  overtimeHourlyRatePaise: number | null;
  createdById: string;
}

export interface PayslipRecord {
  id: string;
  payrollRunId: string;
  employeeId: string;
  year: number;
  month: number;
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
  paymentStatus: string;
  paymentReference: string | null;
  snapshotJson: Record<string, unknown>;
}

export interface PayrollRunRecord {
  id: string;
  year: number;
  month: number;
  status: PayrollRunStatus;
  totalEmployees: number;
  totalGrossPaise: number;
  totalDeductionsPaise: number;
  totalNetPayPaise: number;
  totalEmployerPfPaise: number;
  totalEmployerEsiPaise: number;
  initiatedById: string;
  lockedById: string | null;
  lockedAt: Date | null;
  paidAt: Date | null;
}

export interface PayrollStore {
  createSalaryStructure(input: Omit<SalaryStructureRecord, 'id' | 'effectiveTo'>): Promise<SalaryStructureRecord>;
  listSalaryStructures(employeeId: string): Promise<SalaryStructureRecord[]>;
  getEffectiveStructuresForMonth(employeeId: string, year: number, month: number): Promise<SalaryStructureRecord[]>;
  upsertPayrollRunWithPayslips(params: {
    year: number;
    month: number;
    initiatedById: string;
    payslips: Array<Omit<PayslipRecord, 'id' | 'payrollRunId'>>;
  }): Promise<{ run: PayrollRunRecord; payslips: PayslipRecord[] }>;
  findRunById(runId: string): Promise<{ run: PayrollRunRecord; payslips: PayslipRecord[] } | null>;
  listRuns(): Promise<PayrollRunRecord[]>;
  lockRun(runId: string, lockedById: string): Promise<PayrollRunRecord>;
  markRunPaid(runId: string, paymentReference: string): Promise<PayrollRunRecord>;
  listEmployeeLockedPayslips(employeeId: string): Promise<PayslipRecord[]>;
}

export class PrismaPayrollStore implements PayrollStore {
  constructor(private readonly prisma: PrismaClient) {}

  async createSalaryStructure(
    input: Omit<SalaryStructureRecord, 'id' | 'effectiveTo'>,
  ): Promise<SalaryStructureRecord> {
    const effDate = new Date(`${input.effectiveFrom}T00:00:00.000Z`);
    const created = await this.prisma.$transaction(async (tx) => {
      const prev = await tx.salaryStructure.findFirst({
        where: { employeeId: input.employeeId, effectiveTo: null },
        orderBy: { effectiveFrom: 'desc' },
      });
      if (prev) {
        const dayBefore = new Date(effDate.getTime() - 86_400_000);
        await tx.salaryStructure.update({
          where: { id: prev.id },
          data: { effectiveTo: dayBefore },
        });
      }
      return tx.salaryStructure.create({
        data: {
          employeeId: input.employeeId,
          effectiveFrom: effDate,
          monthlyCtcPaise: input.monthlyCtcPaise,
          basicPaise: input.basicPaise,
          hraPaise: input.hraPaise,
          conveyancePaise: input.conveyancePaise,
          medicalAllowancePaise: input.medicalAllowancePaise,
          specialAllowancePaise: input.specialAllowancePaise,
          fixedIncentivePaise: input.fixedIncentivePaise,
          overtimeHourlyRatePaise: input.overtimeHourlyRatePaise,
          createdById: input.createdById,
        },
      });
    }, { maxWait: 10_000, timeout: 20_000 });

    return {
      ...input,
      id: created.id,
      effectiveTo: null,
    };
  }

  async listSalaryStructures(employeeId: string): Promise<SalaryStructureRecord[]> {
    const rows = await this.prisma.salaryStructure.findMany({
      where: { employeeId },
      orderBy: { effectiveFrom: 'desc' },
    });
    return rows.map((r) => ({
      id: r.id,
      employeeId: r.employeeId,
      effectiveFrom: r.effectiveFrom.toISOString().slice(0, 10),
      effectiveTo: r.effectiveTo ? r.effectiveTo.toISOString().slice(0, 10) : null,
      monthlyCtcPaise: r.monthlyCtcPaise,
      basicPaise: r.basicPaise,
      hraPaise: r.hraPaise,
      conveyancePaise: r.conveyancePaise,
      medicalAllowancePaise: r.medicalAllowancePaise,
      specialAllowancePaise: r.specialAllowancePaise,
      fixedIncentivePaise: r.fixedIncentivePaise,
      overtimeHourlyRatePaise: r.overtimeHourlyRatePaise,
      createdById: r.createdById,
    }));
  }

  async getEffectiveStructuresForMonth(employeeId: string, year: number, month: number) {
    const all = await this.listSalaryStructures(employeeId);
    const mStart = `${year}-${String(month).padStart(2, '0')}-01`;
    const mEnd = `${year}-${String(month).padStart(2, '0')}-31`;
    return all
      .filter((s) => s.effectiveFrom <= mEnd && (!s.effectiveTo || s.effectiveTo >= mStart))
      .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  }

  async upsertPayrollRunWithPayslips(params: {
    year: number;
    month: number;
    initiatedById: string;
    payslips: Array<Omit<PayslipRecord, 'id' | 'payrollRunId'>>;
  }) {
    const totalGross = params.payslips.reduce((acc, p) => acc + p.grossEarnedPaise, 0);
    const totalDed = params.payslips.reduce((acc, p) => acc + p.totalDeductionsPaise, 0);
    const totalNet = params.payslips.reduce((acc, p) => acc + p.netPayPaise, 0);
    const totalErPf = params.payslips.reduce(
      (acc, p) => acc + p.epfEmployerPaise + p.epsEmployerPaise,
      0,
    );
    const totalErEsi = params.payslips.reduce((acc, p) => acc + p.esicEmployerPaise, 0);

    const res = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.payrollRun.findUnique({
        where: { year_month: { year: params.year, month: params.month } },
      });
      if (existing && (existing.status === 'LOCKED' || existing.status === 'PAID')) {
        throw new Error('PAYROLL_ALREADY_LOCKED');
      }
      if (existing) {
        await tx.payslip.deleteMany({ where: { payrollRunId: existing.id } });
      }
      const run = existing
        ? await tx.payrollRun.update({
            where: { id: existing.id },
            data: {
              status: 'REVIEW',
              totalEmployees: params.payslips.length,
              totalGrossPaise: BigInt(totalGross),
              totalDeductionsPaise: BigInt(totalDed),
              totalNetPayPaise: BigInt(totalNet),
              totalEmployerPfPaise: BigInt(totalErPf),
              totalEmployerEsiPaise: BigInt(totalErEsi),
              version: { increment: 1 },
            },
          })
        : await tx.payrollRun.create({
            data: {
              year: params.year,
              month: params.month,
              status: 'REVIEW',
              totalEmployees: params.payslips.length,
              totalGrossPaise: BigInt(totalGross),
              totalDeductionsPaise: BigInt(totalDed),
              totalNetPayPaise: BigInt(totalNet),
              totalEmployerPfPaise: BigInt(totalErPf),
              totalEmployerEsiPaise: BigInt(totalErEsi),
              initiatedById: params.initiatedById,
            },
          });

      const createdSlips = await Promise.all(
        params.payslips.map((p) =>
          tx.payslip.create({
            data: {
              payrollRunId: run.id,
              employeeId: p.employeeId,
              year: p.year,
              month: p.month,
              calendarDays: p.calendarDays,
              payableDays: p.payableDays,
              presentDays: p.presentDays,
              paidLeaveDays: p.paidLeaveDays,
              lopDays: p.lopDays,
              overtimeHours: p.overtimeHours,
              basicPaise: p.basicPaise,
              hraPaise: p.hraPaise,
              conveyancePaise: p.conveyancePaise,
              medicalPaise: p.medicalPaise,
              specialAllowancePaise: p.specialAllowancePaise,
              overtimePayPaise: p.overtimePayPaise,
              incentivePaise: p.incentivePaise,
              arrearsPaise: p.arrearsPaise,
              grossEarnedPaise: p.grossEarnedPaise,
              epfEmployeePaise: p.epfEmployeePaise,
              esicEmployeePaise: p.esicEmployeePaise,
              profTaxPaise: p.profTaxPaise,
              tdsPaise: p.tdsPaise,
              advanceRecoveryPaise: p.advanceRecoveryPaise,
              otherDeductionsPaise: p.otherDeductionsPaise,
              totalDeductionsPaise: p.totalDeductionsPaise,
              epfEmployerPaise: p.epfEmployerPaise,
              epsEmployerPaise: p.epsEmployerPaise,
              esicEmployerPaise: p.esicEmployerPaise,
              netPayPaise: p.netPayPaise,
              paymentStatus: p.paymentStatus,
              paymentReference: p.paymentReference,
              snapshotJson: p.snapshotJson as object,
            },
          }),
        ),
      );
      return { run, createdSlips };
    }, { maxWait: 10_000, timeout: 25_000 });

    return {
      run: this.mapRun(res.run),
      payslips: res.createdSlips.map((s) => this.mapSlip(s)),
    };
  }

  private mapRun(r: any): PayrollRunRecord {
    return {
      id: r.id,
      year: r.year,
      month: r.month,
      status: r.status as PayrollRunStatus,
      totalEmployees: r.totalEmployees,
      totalGrossPaise: Number(r.totalGrossPaise),
      totalDeductionsPaise: Number(r.totalDeductionsPaise),
      totalNetPayPaise: Number(r.totalNetPayPaise),
      totalEmployerPfPaise: Number(r.totalEmployerPfPaise),
      totalEmployerEsiPaise: Number(r.totalEmployerEsiPaise),
      initiatedById: r.initiatedById,
      lockedById: r.lockedById,
      lockedAt: r.lockedAt,
      paidAt: r.paidAt,
    };
  }

  private mapSlip(s: any): PayslipRecord {
    return {
      id: s.id,
      payrollRunId: s.payrollRunId,
      employeeId: s.employeeId,
      year: s.year,
      month: s.month,
      calendarDays: s.calendarDays,
      payableDays: Number(s.payableDays),
      presentDays: Number(s.presentDays),
      paidLeaveDays: Number(s.paidLeaveDays),
      lopDays: Number(s.lopDays),
      overtimeHours: Number(s.overtimeHours),
      basicPaise: s.basicPaise,
      hraPaise: s.hraPaise,
      conveyancePaise: s.conveyancePaise,
      medicalPaise: s.medicalPaise,
      specialAllowancePaise: s.specialAllowancePaise,
      overtimePayPaise: s.overtimePayPaise,
      incentivePaise: s.incentivePaise,
      arrearsPaise: s.arrearsPaise,
      grossEarnedPaise: s.grossEarnedPaise,
      epfEmployeePaise: s.epfEmployeePaise,
      esicEmployeePaise: s.esicEmployeePaise,
      profTaxPaise: s.profTaxPaise,
      tdsPaise: s.tdsPaise,
      advanceRecoveryPaise: s.advanceRecoveryPaise,
      otherDeductionsPaise: s.otherDeductionsPaise,
      totalDeductionsPaise: s.totalDeductionsPaise,
      epfEmployerPaise: s.epfEmployerPaise,
      epsEmployerPaise: s.epsEmployerPaise,
      esicEmployerPaise: s.esicEmployerPaise,
      netPayPaise: s.netPayPaise,
      paymentStatus: s.paymentStatus,
      paymentReference: s.paymentReference,
      snapshotJson: (s.snapshotJson ?? {}) as Record<string, unknown>,
    };
  }

  async findRunById(runId: string) {
    const r = await this.prisma.payrollRun.findUnique({
      where: { id: runId },
      include: { payslips: true },
    });
    if (!r) return null;
    return { run: this.mapRun(r), payslips: r.payslips.map((s) => this.mapSlip(s)) };
  }

  async listRuns() {
    const rows = await this.prisma.payrollRun.findMany({ orderBy: [{ year: 'desc' }, { month: 'desc' }] });
    return rows.map((r) => this.mapRun(r));
  }

  async lockRun(runId: string, lockedById: string) {
    const r = await this.prisma.payrollRun.update({
      where: { id: runId },
      data: { status: 'LOCKED', lockedById, lockedAt: new Date() },
    });
    return this.mapRun(r);
  }

  async markRunPaid(runId: string, paymentReference: string) {
    const now = new Date();
    const r = await this.prisma.$transaction(async (tx) => {
      await tx.payslip.updateMany({
        where: { payrollRunId: runId },
        data: { paymentStatus: 'PAID', paymentReference, paidDate: now },
      });
      return tx.payrollRun.update({
        where: { id: runId },
        data: { status: 'PAID', paidAt: now },
      });
    });
    return this.mapRun(r);
  }

  async listEmployeeLockedPayslips(employeeId: string) {
    const rows = await this.prisma.payslip.findMany({
      where: {
        employeeId,
        payrollRun: { status: { in: ['LOCKED', 'PAID'] } },
      },
      orderBy: [{ year: 'desc' }, { month: 'desc' }],
    });
    return rows.map((s) => this.mapSlip(s));
  }
}

export class InMemoryPayrollStore implements PayrollStore {
  public readonly structures: SalaryStructureRecord[] = [];
  public readonly runs = new Map<string, PayrollRunRecord>();
  public readonly payslips = new Map<string, PayslipRecord>();

  async createSalaryStructure(
    input: Omit<SalaryStructureRecord, 'id' | 'effectiveTo'>,
  ): Promise<SalaryStructureRecord> {
    for (const s of this.structures) {
      if (s.employeeId === input.employeeId && s.effectiveTo === null) {
        const d = new Date(`${input.effectiveFrom}T00:00:00.000Z`);
        s.effectiveTo = new Date(d.getTime() - 86_400_000).toISOString().slice(0, 10);
      }
    }
    const created: SalaryStructureRecord = {
      ...input,
      id: `sal_${crypto.randomBytes(6).toString('hex')}`,
      effectiveTo: null,
    };
    this.structures.push(created);
    return { ...created };
  }

  async listSalaryStructures(employeeId: string): Promise<SalaryStructureRecord[]> {
    return this.structures
      .filter((s) => s.employeeId === employeeId)
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
  }

  async getEffectiveStructuresForMonth(employeeId: string, year: number, month: number) {
    const mStart = `${year}-${String(month).padStart(2, '0')}-01`;
    const mEnd = `${year}-${String(month).padStart(2, '0')}-31`;
    return this.structures
      .filter(
        (s) =>
          s.employeeId === employeeId &&
          s.effectiveFrom <= mEnd &&
          (!s.effectiveTo || s.effectiveTo >= mStart),
      )
      .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  }

  async upsertPayrollRunWithPayslips(params: {
    year: number;
    month: number;
    initiatedById: string;
    payslips: Array<Omit<PayslipRecord, 'id' | 'payrollRunId'>>;
  }) {
    let existing: PayrollRunRecord | undefined;
    for (const r of this.runs.values()) {
      if (r.year === params.year && r.month === params.month) {
        existing = r;
        break;
      }
    }
    if (existing && (existing.status === PayrollRunStatus.LOCKED || existing.status === PayrollRunStatus.PAID)) {
      throw new Error('PAYROLL_ALREADY_LOCKED');
    }

    const runId = existing?.id ?? `run_${crypto.randomBytes(6).toString('hex')}`;
    for (const [k, slip] of this.payslips.entries()) {
      if (slip.payrollRunId === runId) this.payslips.delete(k);
    }

    const run: PayrollRunRecord = {
      id: runId,
      year: params.year,
      month: params.month,
      status: PayrollRunStatus.REVIEW,
      totalEmployees: params.payslips.length,
      totalGrossPaise: params.payslips.reduce((a, p) => a + p.grossEarnedPaise, 0),
      totalDeductionsPaise: params.payslips.reduce((a, p) => a + p.totalDeductionsPaise, 0),
      totalNetPayPaise: params.payslips.reduce((a, p) => a + p.netPayPaise, 0),
      totalEmployerPfPaise: params.payslips.reduce((a, p) => a + p.epfEmployerPaise + p.epsEmployerPaise, 0),
      totalEmployerEsiPaise: params.payslips.reduce((a, p) => a + p.esicEmployerPaise, 0),
      initiatedById: params.initiatedById,
      lockedById: null,
      lockedAt: null,
      paidAt: null,
    };
    this.runs.set(runId, run);

    const createdSlips: PayslipRecord[] = params.payslips.map((p) => {
      const slip: PayslipRecord = {
        ...p,
        id: `slip_${crypto.randomBytes(6).toString('hex')}`,
        payrollRunId: runId,
      };
      this.payslips.set(slip.id, slip);
      return slip;
    });

    return { run: { ...run }, payslips: createdSlips };
  }

  async findRunById(runId: string) {
    const run = this.runs.get(runId);
    if (!run) return null;
    const slips = Array.from(this.payslips.values()).filter((s) => s.payrollRunId === runId);
    return { run: { ...run }, payslips: slips };
  }

  async listRuns() {
    return Array.from(this.runs.values()).sort((a, b) =>
      b.year !== a.year ? b.year - a.year : b.month - a.month,
    );
  }

  async lockRun(runId: string, lockedById: string) {
    const run = this.runs.get(runId)!;
    run.status = PayrollRunStatus.LOCKED;
    run.lockedById = lockedById;
    run.lockedAt = new Date();
    return { ...run };
  }

  async markRunPaid(runId: string, paymentReference: string) {
    const run = this.runs.get(runId)!;
    run.status = PayrollRunStatus.PAID;
    run.paidAt = new Date();
    for (const s of this.payslips.values()) {
      if (s.payrollRunId === runId) {
        s.paymentStatus = 'PAID';
        s.paymentReference = paymentReference;
      }
    }
    return { ...run };
  }

  async listEmployeeLockedPayslips(employeeId: string) {
    const out: PayslipRecord[] = [];
    for (const s of this.payslips.values()) {
      if (s.employeeId !== employeeId) continue;
      const run = this.runs.get(s.payrollRunId);
      if (run && (run.status === PayrollRunStatus.LOCKED || run.status === PayrollRunStatus.PAID)) {
        out.push({ ...s });
      }
    }
    return out.sort((a, b) => (b.year !== a.year ? b.year - a.year : b.month - a.month));
  }
}
