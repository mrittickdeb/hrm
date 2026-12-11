import crypto from 'node:crypto';
import type { PrismaClient } from '@prisma/client';

export interface KpiTemplateRecord {
  id: string;
  title: string;
  description: string;
  departmentId: string | null;
  defaultWeight: number;
  metricUnit: string;
  targetValue: number;
  isActive: boolean;
}

export interface KpiAssignmentRecord {
  id: string;
  employeeId: string;
  cycleYear: number;
  cycleMonth: number;
  title: string;
  weightPercent: number;
  targetValue: number;
  achievedValue: number | null;
  selfScore: number | null;
  managerScore: number | null;
}

export interface EvaluationRecord {
  id: string;
  employeeId: string;
  evaluatorId: string;
  cycleYear: number;
  cycleMonth: number;
  overallRating: number;
  taskScore: number | null;
  attendanceScore: number | null;
  feedback: string;
  status: 'DRAFT' | 'SUBMITTED' | 'ACKNOWLEDGED';
  acknowledgedAt: Date | null;
}

export interface RecognitionRecord {
  id: string;
  employeeId: string;
  awardedById: string;
  badgeTitle: string;
  note: string;
  month: number;
  year: number;
  createdAt: Date;
}

export interface PerformanceStore {
  listTemplates(): Promise<KpiTemplateRecord[]>;
  createTemplate(input: Omit<KpiTemplateRecord, 'id' | 'isActive'>): Promise<KpiTemplateRecord>;
  replaceMonthlyKpis(params: {
    employeeId: string;
    cycleYear: number;
    cycleMonth: number;
    kpis: Array<{ title: string; weightPercent: number; targetValue: number }>;
  }): Promise<KpiAssignmentRecord[]>;
  listKpis(filters: {
    allowedEmployeeIds?: string[];
    employeeId?: string;
    cycleYear: number;
    cycleMonth: number;
  }): Promise<KpiAssignmentRecord[]>;
  findKpiById(id: string): Promise<KpiAssignmentRecord | null>;
  updateKpiSelfScore(id: string, achievedValue: number, selfScore: number): Promise<KpiAssignmentRecord>;
  upsertEvaluation(input: {
    employeeId: string;
    evaluatorId: string;
    cycleYear: number;
    cycleMonth: number;
    overallRating: number;
    taskScore?: number | null;
    attendanceScore?: number | null;
    feedback: string;
    kpiScores?: Array<{ kpiAssignmentId: string; managerScore: number }>;
  }): Promise<EvaluationRecord>;
  findEvaluationById(id: string): Promise<EvaluationRecord | null>;
  acknowledgeEvaluation(id: string): Promise<EvaluationRecord>;
  listEvaluations(filters: { allowedEmployeeIds?: string[]; employeeId?: string }): Promise<EvaluationRecord[]>;
  createRecognition(input: Omit<RecognitionRecord, 'id' | 'createdAt'>): Promise<RecognitionRecord>;
  listRecognitions(): Promise<RecognitionRecord[]>;
}

export class PrismaPerformanceStore implements PerformanceStore {
  constructor(private readonly prisma: PrismaClient) {}

  async listTemplates(): Promise<KpiTemplateRecord[]> {
    const rows = await this.prisma.kpiTemplate.findMany({ where: { isActive: true } });
    return rows.map((r) => ({ ...r, targetValue: Number(r.targetValue) }));
  }

  async createTemplate(input: Omit<KpiTemplateRecord, 'id' | 'isActive'>): Promise<KpiTemplateRecord> {
    const r = await this.prisma.kpiTemplate.create({ data: input });
    return { ...r, targetValue: Number(r.targetValue) };
  }

  async replaceMonthlyKpis(params: {
    employeeId: string;
    cycleYear: number;
    cycleMonth: number;
    kpis: Array<{ title: string; weightPercent: number; targetValue: number }>;
  }): Promise<KpiAssignmentRecord[]> {
    const created = await this.prisma.$transaction(async (tx) => {
      await tx.kpiAssignment.deleteMany({
        where: {
          employeeId: params.employeeId,
          cycleYear: params.cycleYear,
          cycleMonth: params.cycleMonth,
        },
      });
      return Promise.all(
        params.kpis.map((k) =>
          tx.kpiAssignment.create({
            data: {
              employeeId: params.employeeId,
              cycleYear: params.cycleYear,
              cycleMonth: params.cycleMonth,
              title: k.title,
              weightPercent: k.weightPercent,
              targetValue: k.targetValue,
            },
          }),
        ),
      );
    });
    return created.map((k) => ({
      ...k,
      targetValue: Number(k.targetValue),
      achievedValue: k.achievedValue !== null ? Number(k.achievedValue) : null,
      selfScore: k.selfScore !== null ? Number(k.selfScore) : null,
      managerScore: k.managerScore !== null ? Number(k.managerScore) : null,
    }));
  }

  async listKpis(filters: {
    allowedEmployeeIds?: string[];
    employeeId?: string;
    cycleYear: number;
    cycleMonth: number;
  }): Promise<KpiAssignmentRecord[]> {
    const rows = await this.prisma.kpiAssignment.findMany({
      where: {
        cycleYear: filters.cycleYear,
        cycleMonth: filters.cycleMonth,
        ...(filters.allowedEmployeeIds ? { employeeId: { in: filters.allowedEmployeeIds } } : {}),
        ...(filters.employeeId ? { employeeId: filters.employeeId } : {}),
      },
    });
    return rows.map((k) => ({
      ...k,
      targetValue: Number(k.targetValue),
      achievedValue: k.achievedValue !== null ? Number(k.achievedValue) : null,
      selfScore: k.selfScore !== null ? Number(k.selfScore) : null,
      managerScore: k.managerScore !== null ? Number(k.managerScore) : null,
    }));
  }

  async findKpiById(id: string): Promise<KpiAssignmentRecord | null> {
    const k = await this.prisma.kpiAssignment.findUnique({ where: { id } });
    if (!k) return null;
    return {
      ...k,
      targetValue: Number(k.targetValue),
      achievedValue: k.achievedValue !== null ? Number(k.achievedValue) : null,
      selfScore: k.selfScore !== null ? Number(k.selfScore) : null,
      managerScore: k.managerScore !== null ? Number(k.managerScore) : null,
    };
  }

  async updateKpiSelfScore(id: string, achievedValue: number, selfScore: number) {
    const k = await this.prisma.kpiAssignment.update({
      where: { id },
      data: { achievedValue, selfScore },
    });
    return {
      ...k,
      targetValue: Number(k.targetValue),
      achievedValue: Number(k.achievedValue),
      selfScore: Number(k.selfScore),
      managerScore: k.managerScore !== null ? Number(k.managerScore) : null,
    };
  }

  async upsertEvaluation(input: {
    employeeId: string;
    evaluatorId: string;
    cycleYear: number;
    cycleMonth: number;
    overallRating: number;
    taskScore?: number | null;
    attendanceScore?: number | null;
    feedback: string;
    kpiScores?: Array<{ kpiAssignmentId: string; managerScore: number }>;
  }): Promise<EvaluationRecord> {
    const saved = await this.prisma.$transaction(async (tx) => {
      if (input.kpiScores) {
        for (const s of input.kpiScores) {
          await tx.kpiAssignment.update({
            where: { id: s.kpiAssignmentId },
            data: { managerScore: s.managerScore },
          });
        }
      }
      return tx.performanceEvaluation.upsert({
        where: {
          employeeId_cycleYear_cycleMonth: {
            employeeId: input.employeeId,
            cycleYear: input.cycleYear,
            cycleMonth: input.cycleMonth,
          },
        },
        create: {
          employeeId: input.employeeId,
          evaluatorId: input.evaluatorId,
          cycleYear: input.cycleYear,
          cycleMonth: input.cycleMonth,
          overallRating: input.overallRating,
          taskScore: input.taskScore ?? null,
          attendanceScore: input.attendanceScore ?? null,
          feedback: input.feedback,
          status: 'SUBMITTED',
        },
        update: {
          evaluatorId: input.evaluatorId,
          overallRating: input.overallRating,
          taskScore: input.taskScore ?? null,
          attendanceScore: input.attendanceScore ?? null,
          feedback: input.feedback,
          status: 'SUBMITTED',
        },
      });
    });

    return {
      ...saved,
      overallRating: Number(saved.overallRating),
      taskScore: saved.taskScore !== null ? Number(saved.taskScore) : null,
      attendanceScore: saved.attendanceScore !== null ? Number(saved.attendanceScore) : null,
      status: saved.status as EvaluationRecord['status'],
    };
  }

  async findEvaluationById(id: string): Promise<EvaluationRecord | null> {
    const e = await this.prisma.performanceEvaluation.findUnique({ where: { id } });
    if (!e) return null;
    return {
      ...e,
      overallRating: Number(e.overallRating),
      taskScore: e.taskScore !== null ? Number(e.taskScore) : null,
      attendanceScore: e.attendanceScore !== null ? Number(e.attendanceScore) : null,
      status: e.status as EvaluationRecord['status'],
    };
  }

  async acknowledgeEvaluation(id: string): Promise<EvaluationRecord> {
    const e = await this.prisma.performanceEvaluation.update({
      where: { id },
      data: { status: 'ACKNOWLEDGED', acknowledgedAt: new Date() },
    });
    return {
      ...e,
      overallRating: Number(e.overallRating),
      taskScore: e.taskScore !== null ? Number(e.taskScore) : null,
      attendanceScore: e.attendanceScore !== null ? Number(e.attendanceScore) : null,
      status: e.status as EvaluationRecord['status'],
    };
  }

  async listEvaluations(filters: { allowedEmployeeIds?: string[]; employeeId?: string }) {
    const rows = await this.prisma.performanceEvaluation.findMany({
      where: {
        ...(filters.allowedEmployeeIds ? { employeeId: { in: filters.allowedEmployeeIds } } : {}),
        ...(filters.employeeId ? { employeeId: filters.employeeId } : {}),
      },
      orderBy: [{ cycleYear: 'desc' }, { cycleMonth: 'desc' }],
    });
    return rows.map((e) => ({
      ...e,
      overallRating: Number(e.overallRating),
      taskScore: e.taskScore !== null ? Number(e.taskScore) : null,
      attendanceScore: e.attendanceScore !== null ? Number(e.attendanceScore) : null,
      status: e.status as EvaluationRecord['status'],
    }));
  }

  async createRecognition(input: Omit<RecognitionRecord, 'id' | 'createdAt'>): Promise<RecognitionRecord> {
    return this.prisma.employeeRecognition.create({ data: input });
  }

  async listRecognitions(): Promise<RecognitionRecord[]> {
    return this.prisma.employeeRecognition.findMany({ orderBy: { createdAt: 'desc' }, take: 50 });
  }
}

export class InMemoryPerformanceStore implements PerformanceStore {
  public readonly templates: KpiTemplateRecord[] = [];
  public readonly kpis = new Map<string, KpiAssignmentRecord>();
  public readonly evaluations = new Map<string, EvaluationRecord>();
  public readonly recognitions: RecognitionRecord[] = [];

  async listTemplates() {
    return this.templates.filter((t) => t.isActive);
  }

  async createTemplate(input: Omit<KpiTemplateRecord, 'id' | 'isActive'>) {
    const rec: KpiTemplateRecord = {
      ...input,
      id: `kpit_${crypto.randomBytes(6).toString('hex')}`,
      isActive: true,
    };
    this.templates.push(rec);
    return rec;
  }

  async replaceMonthlyKpis(params: {
    employeeId: string;
    cycleYear: number;
    cycleMonth: number;
    kpis: Array<{ title: string; weightPercent: number; targetValue: number }>;
  }) {
    for (const [id, k] of this.kpis.entries()) {
      if (
        k.employeeId === params.employeeId &&
        k.cycleYear === params.cycleYear &&
        k.cycleMonth === params.cycleMonth
      ) {
        this.kpis.delete(id);
      }
    }
    const created: KpiAssignmentRecord[] = params.kpis.map((k) => {
      const rec: KpiAssignmentRecord = {
        id: `kpi_${crypto.randomBytes(6).toString('hex')}`,
        employeeId: params.employeeId,
        cycleYear: params.cycleYear,
        cycleMonth: params.cycleMonth,
        title: k.title,
        weightPercent: k.weightPercent,
        targetValue: k.targetValue,
        achievedValue: null,
        selfScore: null,
        managerScore: null,
      };
      this.kpis.set(rec.id, rec);
      return rec;
    });
    return created;
  }

  async listKpis(filters: {
    allowedEmployeeIds?: string[];
    employeeId?: string;
    cycleYear: number;
    cycleMonth: number;
  }) {
    return Array.from(this.kpis.values()).filter((k) => {
      if (k.cycleYear !== filters.cycleYear || k.cycleMonth !== filters.cycleMonth) return false;
      if (filters.allowedEmployeeIds && !filters.allowedEmployeeIds.includes(k.employeeId)) return false;
      if (filters.employeeId && k.employeeId !== filters.employeeId) return false;
      return true;
    });
  }

  async findKpiById(id: string) {
    return this.kpis.get(id) ?? null;
  }

  async updateKpiSelfScore(id: string, achievedValue: number, selfScore: number) {
    const k = this.kpis.get(id)!;
    k.achievedValue = achievedValue;
    k.selfScore = selfScore;
    return { ...k };
  }

  async upsertEvaluation(input: {
    employeeId: string;
    evaluatorId: string;
    cycleYear: number;
    cycleMonth: number;
    overallRating: number;
    taskScore?: number | null;
    attendanceScore?: number | null;
    feedback: string;
    kpiScores?: Array<{ kpiAssignmentId: string; managerScore: number }>;
  }) {
    if (input.kpiScores) {
      for (const s of input.kpiScores) {
        const k = this.kpis.get(s.kpiAssignmentId);
        if (k) k.managerScore = s.managerScore;
      }
    }
    const key = `${input.employeeId}:${input.cycleYear}:${input.cycleMonth}`;
    const existing = this.evaluations.get(key);
    const rec: EvaluationRecord = {
      id: existing?.id ?? `ev_${crypto.randomBytes(6).toString('hex')}`,
      employeeId: input.employeeId,
      evaluatorId: input.evaluatorId,
      cycleYear: input.cycleYear,
      cycleMonth: input.cycleMonth,
      overallRating: input.overallRating,
      taskScore: input.taskScore ?? null,
      attendanceScore: input.attendanceScore ?? null,
      feedback: input.feedback,
      status: 'SUBMITTED',
      acknowledgedAt: null,
    };
    this.evaluations.set(key, rec);
    return { ...rec };
  }

  async findEvaluationById(id: string) {
    for (const ev of this.evaluations.values()) {
      if (ev.id === id) return { ...ev };
    }
    return null;
  }

  async acknowledgeEvaluation(id: string) {
    for (const ev of this.evaluations.values()) {
      if (ev.id === id) {
        ev.status = 'ACKNOWLEDGED';
        ev.acknowledgedAt = new Date();
        return { ...ev };
      }
    }
    throw new Error('Evaluation not found');
  }

  async listEvaluations(filters: { allowedEmployeeIds?: string[]; employeeId?: string }) {
    return Array.from(this.evaluations.values()).filter((e) => {
      if (filters.allowedEmployeeIds && !filters.allowedEmployeeIds.includes(e.employeeId)) return false;
      if (filters.employeeId && e.employeeId !== filters.employeeId) return false;
      return true;
    });
  }

  async createRecognition(input: Omit<RecognitionRecord, 'id' | 'createdAt'>) {
    const rec: RecognitionRecord = {
      ...input,
      id: `rec_${crypto.randomBytes(6).toString('hex')}`,
      createdAt: new Date(),
    };
    this.recognitions.unshift(rec);
    return rec;
  }

  async listRecognitions() {
    return [...this.recognitions];
  }
}
