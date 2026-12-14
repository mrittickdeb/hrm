import crypto from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import {
  CandidateStage,
  LeaveCode,
  Role,
  WorkerCategory,
} from '@sukhochaya/shared';
import { hashSecret } from '../../utils/crypto.js';
import type { EmployeeStore } from '../employees/employees.store.js';
import type { PayrollStore } from '../payroll/payroll.store.js';
import type { LeaveStore } from '../leaves/leave.store.js';

export interface JobPostingRecord {
  id: string;
  title: string;
  departmentId: string;
  designationId: string;
  locationId: string;
  openingsCount: number;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  description: string;
  status: 'OPEN' | 'PAUSED' | 'CLOSED';
  createdById: string;
  createdAt: Date;
}

export interface CandidateApplicationRecord {
  id: string;
  jobPostingId: string;
  fullName: string;
  phone: string;
  email: string | null;
  resumeStorageKey: string;
  experienceYears: number | null;
  expectedSalaryPaise: number | null;
  stage: CandidateStage;
  interviewAt: Date | null;
  interviewerId: string | null;
  evaluationScore: number | null;
  evaluationNotes: string | null;
  onboardedEmployeeId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface OnboardResult {
  candidate: CandidateApplicationRecord;
  employeeId: string;
  employeeCode: string;
}

export interface RecruitmentStore {
  listJobs(status?: string): Promise<JobPostingRecord[]>;
  findJobById(id: string): Promise<JobPostingRecord | null>;
  createJob(input: Omit<JobPostingRecord, 'id' | 'status' | 'createdAt'>): Promise<JobPostingRecord>;
  updateJobStatus(id: string, status: 'OPEN' | 'PAUSED' | 'CLOSED'): Promise<JobPostingRecord>;
  listCandidates(filters: { jobPostingId?: string; stage?: CandidateStage }): Promise<CandidateApplicationRecord[]>;
  findCandidateById(id: string): Promise<CandidateApplicationRecord | null>;
  createCandidate(input: {
    jobPostingId: string;
    fullName: string;
    phone: string;
    email: string | null;
    resumeStorageKey: string;
    experienceYears: number | null;
    expectedSalaryPaise: number | null;
  }): Promise<CandidateApplicationRecord>;
  updateCandidateStage(
    id: string,
    patch: {
      stage: CandidateStage;
      interviewAt?: Date | null;
      interviewerId?: string | null;
      evaluationScore?: number | null;
      evaluationNotes?: string | null;
    },
  ): Promise<CandidateApplicationRecord>;
  onboardCandidateAtomic(params: {
    candidateId: string;
    job: JobPostingRecord;
    joiningDate: string;
    workerCategory: WorkerCategory;
    managerId: string | null;
    monthlyCtcPaise: number;
    basicPaise: number;
    hraPaise: number;
    conveyancePaise: number;
    specialAllowancePaise: number;
    createdById: string;
  }): Promise<OnboardResult>;
}

export class PrismaRecruitmentStore implements RecruitmentStore {
  constructor(private readonly prisma: PrismaClient) {}

  async listJobs(status?: string): Promise<JobPostingRecord[]> {
    const rows = await this.prisma.jobPosting.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({ ...r, status: r.status as JobPostingRecord['status'] }));
  }

  async findJobById(id: string): Promise<JobPostingRecord | null> {
    const r = await this.prisma.jobPosting.findUnique({ where: { id } });
    return r ? { ...r, status: r.status as JobPostingRecord['status'] } : null;
  }

  async createJob(input: Omit<JobPostingRecord, 'id' | 'status' | 'createdAt'>): Promise<JobPostingRecord> {
    const r = await this.prisma.jobPosting.create({ data: { ...input, status: 'OPEN' } });
    return { ...r, status: r.status as JobPostingRecord['status'] };
  }

  async updateJobStatus(id: string, status: 'OPEN' | 'PAUSED' | 'CLOSED'): Promise<JobPostingRecord> {
    const r = await this.prisma.jobPosting.update({ where: { id }, data: { status } });
    return { ...r, status: r.status as JobPostingRecord['status'] };
  }

  private mapCand(c: any): CandidateApplicationRecord {
    return {
      ...c,
      experienceYears: c.experienceYears !== null ? Number(c.experienceYears) : null,
      evaluationScore: c.evaluationScore !== null ? Number(c.evaluationScore) : null,
      stage: c.stage as CandidateStage,
    };
  }

  async listCandidates(filters: { jobPostingId?: string; stage?: CandidateStage }) {
    const rows = await this.prisma.candidateApplication.findMany({
      where: {
        ...(filters.jobPostingId ? { jobPostingId: filters.jobPostingId } : {}),
        ...(filters.stage ? { stage: filters.stage } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((c) => this.mapCand(c));
  }

  async findCandidateById(id: string) {
    const c = await this.prisma.candidateApplication.findUnique({ where: { id } });
    return c ? this.mapCand(c) : null;
  }

  async createCandidate(input: {
    jobPostingId: string;
    fullName: string;
    phone: string;
    email: string | null;
    resumeStorageKey: string;
    experienceYears: number | null;
    expectedSalaryPaise: number | null;
  }) {
    const c = await this.prisma.candidateApplication.create({ data: input });
    return this.mapCand(c);
  }

  async updateCandidateStage(
    id: string,
    patch: {
      stage: CandidateStage;
      interviewAt?: Date | null;
      interviewerId?: string | null;
      evaluationScore?: number | null;
      evaluationNotes?: string | null;
    },
  ) {
    const c = await this.prisma.candidateApplication.update({ where: { id }, data: patch });
    return this.mapCand(c);
  }

  async onboardCandidateAtomic(params: {
    candidateId: string;
    job: JobPostingRecord;
    joiningDate: string;
    workerCategory: WorkerCategory;
    managerId: string | null;
    monthlyCtcPaise: number;
    basicPaise: number;
    hraPaise: number;
    conveyancePaise: number;
    specialAllowancePaise: number;
    createdById: string;
  }): Promise<OnboardResult> {
    const candidate = await this.prisma.candidateApplication.findUniqueOrThrow({
      where: { id: params.candidateId },
    });
    const parts = candidate.fullName.trim().split(/\s+/);
    const firstName = parts[0] ?? candidate.fullName;
    const lastName = parts.slice(1).join(' ') || '-';
    const year = Number(params.joiningDate.slice(0, 4));
    const passwordHash = await hashSecret(`Skc@${candidate.phone.slice(-4)}1`);

    const result = await this.prisma.$transaction(async (tx) => {
      const seq = await tx.employeeSequence.upsert({
        where: { year },
        create: { year, lastValue: 1 },
        update: { lastValue: { increment: 1 } },
      });
      const employeeCode = `SKC-${year}-${String(seq.lastValue).padStart(4, '0')}`;

      const user = await tx.user.create({
        data: {
          phone: candidate.phone,
          email: candidate.email ? candidate.email.toLowerCase() : null,
          passwordHash,
          role: 'EMPLOYEE',
          mustChangePassword: true,
        },
      });

      const emp = await tx.employee.create({
        data: {
          employeeCode,
          userId: user.id,
          firstName,
          lastName,
          departmentId: params.job.departmentId,
          designationId: params.job.designationId,
          locationId: params.job.locationId,
          managerId: params.managerId,
          workerCategory: params.workerCategory,
          joiningDate: new Date(`${params.joiningDate}T00:00:00.000Z`),
        },
      });

      await tx.salaryStructure.create({
        data: {
          employeeId: emp.id,
          effectiveFrom: new Date(`${params.joiningDate}T00:00:00.000Z`),
          monthlyCtcPaise: params.monthlyCtcPaise,
          basicPaise: params.basicPaise,
          hraPaise: params.hraPaise,
          conveyancePaise: params.conveyancePaise,
          specialAllowancePaise: params.specialAllowancePaise,
          createdById: params.createdById,
        },
      });

      await tx.leaveBalance.createMany({
        data: [
          { employeeId: emp.id, year, leaveCode: LeaveCode.CL, opening: 8 },
          { employeeId: emp.id, year, leaveCode: LeaveCode.SL, opening: 7 },
          { employeeId: emp.id, year, leaveCode: LeaveCode.EL, opening: 0 },
        ],
      });

      const updatedCand = await tx.candidateApplication.update({
        where: { id: candidate.id },
        data: { onboardedEmployeeId: emp.id },
      });

      return { updatedCand, emp };
    }, { maxWait: 10_000, timeout: 20_000 });

    return {
      candidate: this.mapCand(result.updatedCand),
      employeeId: result.emp.id,
      employeeCode: result.emp.employeeCode,
    };
  }
}

export class InMemoryRecruitmentStore implements RecruitmentStore {
  public readonly jobs = new Map<string, JobPostingRecord>();
  public readonly candidates = new Map<string, CandidateApplicationRecord>();

  constructor(
    private readonly deps: {
      employeeStore: EmployeeStore;
      payrollStore: PayrollStore;
      leaveStore?: LeaveStore;
    },
  ) {}

  async listJobs(status?: string) {
    return Array.from(this.jobs.values()).filter((j) => !status || j.status === status);
  }

  async findJobById(id: string) {
    return this.jobs.get(id) ?? null;
  }

  async createJob(input: Omit<JobPostingRecord, 'id' | 'status' | 'createdAt'>) {
    const rec: JobPostingRecord = {
      ...input,
      id: `job_${crypto.randomBytes(6).toString('hex')}`,
      status: 'OPEN',
      createdAt: new Date(),
    };
    this.jobs.set(rec.id, rec);
    return { ...rec };
  }

  async updateJobStatus(id: string, status: 'OPEN' | 'PAUSED' | 'CLOSED') {
    const j = this.jobs.get(id)!;
    j.status = status;
    return { ...j };
  }

  async listCandidates(filters: { jobPostingId?: string; stage?: CandidateStage }) {
    return Array.from(this.candidates.values()).filter((c) => {
      if (filters.jobPostingId && c.jobPostingId !== filters.jobPostingId) return false;
      if (filters.stage && c.stage !== filters.stage) return false;
      return true;
    });
  }

  async findCandidateById(id: string) {
    const c = this.candidates.get(id);
    return c ? { ...c } : null;
  }

  async createCandidate(input: {
    jobPostingId: string;
    fullName: string;
    phone: string;
    email: string | null;
    resumeStorageKey: string;
    experienceYears: number | null;
    expectedSalaryPaise: number | null;
  }) {
    const now = new Date();
    const rec: CandidateApplicationRecord = {
      ...input,
      id: `cnd_${crypto.randomBytes(6).toString('hex')}`,
      stage: CandidateStage.APPLIED,
      interviewAt: null,
      interviewerId: null,
      evaluationScore: null,
      evaluationNotes: null,
      onboardedEmployeeId: null,
      createdAt: now,
      updatedAt: now,
    };
    this.candidates.set(rec.id, rec);
    return { ...rec };
  }

  async updateCandidateStage(
    id: string,
    patch: {
      stage: CandidateStage;
      interviewAt?: Date | null;
      interviewerId?: string | null;
      evaluationScore?: number | null;
      evaluationNotes?: string | null;
    },
  ) {
    const c = this.candidates.get(id)!;
    Object.assign(c, patch, { updatedAt: new Date() });
    return { ...c };
  }

  async onboardCandidateAtomic(params: {
    candidateId: string;
    job: JobPostingRecord;
    joiningDate: string;
    workerCategory: WorkerCategory;
    managerId: string | null;
    monthlyCtcPaise: number;
    basicPaise: number;
    hraPaise: number;
    conveyancePaise: number;
    specialAllowancePaise: number;
    createdById: string;
  }): Promise<OnboardResult> {
    const cand = this.candidates.get(params.candidateId)!;
    const parts = cand.fullName.trim().split(/\s+/);
    const firstName = parts[0] ?? cand.fullName;
    const lastName = parts.slice(1).join(' ') || '-';

    const emp = await this.deps.employeeStore.createAtomic({
      firstName,
      lastName,
      phone: cand.phone,
      email: cand.email,
      role: Role.EMPLOYEE,
      departmentId: params.job.departmentId,
      designationId: params.job.designationId,
      locationId: params.job.locationId,
      managerId: params.managerId,
      workerCategory: params.workerCategory,
      joiningDate: params.joiningDate,
      isPfApplicable: true,
      isPfCappedAt15k: true,
      isEsicApplicable: params.monthlyCtcPaise <= 2_100_000,
      isPtApplicable: true,
      isOvertimeEligible: params.workerCategory === WorkerCategory.FACTORY_SHIFT,
      tempPassword: `Skc@${cand.phone.slice(-4)}1`,
    });

    await this.deps.payrollStore.createSalaryStructure({
      employeeId: emp.id,
      effectiveFrom: params.joiningDate,
      monthlyCtcPaise: params.monthlyCtcPaise,
      basicPaise: params.basicPaise,
      hraPaise: params.hraPaise,
      conveyancePaise: params.conveyancePaise,
      medicalAllowancePaise: 0,
      specialAllowancePaise: params.specialAllowancePaise,
      fixedIncentivePaise: 0,
      overtimeHourlyRatePaise: null,
      createdById: params.createdById,
    });

    cand.onboardedEmployeeId = emp.id;
    cand.updatedAt = new Date();
    return { candidate: { ...cand }, employeeId: emp.id, employeeCode: emp.employeeCode };
  }
}
