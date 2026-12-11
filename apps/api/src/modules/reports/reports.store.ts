import crypto from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { ReportFormat, ReportType } from '@sukhochaya/shared';

export interface ReportJobRecord {
  id: string;
  requestedById: string;
  reportType: ReportType;
  format: ReportFormat;
  filtersJson: Record<string, unknown>;
  status: 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  storageKey: string | null;
  errorMessage: string | null;
  createdAt: Date;
  completedAt: Date | null;
}

export interface ReportStore {
  createJob(input: {
    requestedById: string;
    reportType: ReportType;
    format: ReportFormat;
    filtersJson: Record<string, unknown>;
  }): Promise<ReportJobRecord>;
  completeJob(id: string, storageKey: string): Promise<ReportJobRecord>;
  findJobById(id: string): Promise<ReportJobRecord | null>;
  listJobs(requestedById?: string): Promise<ReportJobRecord[]>;
  saveBinary(storageKey: string, buffer: Buffer): Promise<void>;
  readBinary(storageKey: string): Promise<Buffer | null>;
}

export class PrismaReportStore implements ReportStore {
  private readonly memoryCache = new Map<string, Buffer>();

  constructor(private readonly prisma: PrismaClient) {}

  async createJob(input: {
    requestedById: string;
    reportType: ReportType;
    format: ReportFormat;
    filtersJson: Record<string, unknown>;
  }): Promise<ReportJobRecord> {
    const r = await this.prisma.reportJob.create({
      data: {
        requestedById: input.requestedById,
        reportType: input.reportType,
        format: input.format,
        filtersJson: input.filtersJson as object,
        status: 'PROCESSING',
      },
    });
    return {
      ...r,
      reportType: r.reportType as ReportType,
      format: r.format as ReportFormat,
      filtersJson: r.filtersJson as Record<string, unknown>,
      status: r.status as ReportJobRecord['status'],
    };
  }

  async completeJob(id: string, storageKey: string): Promise<ReportJobRecord> {
    const r = await this.prisma.reportJob.update({
      where: { id },
      data: { status: 'COMPLETED', storageKey, completedAt: new Date() },
    });
    return {
      ...r,
      reportType: r.reportType as ReportType,
      format: r.format as ReportFormat,
      filtersJson: r.filtersJson as Record<string, unknown>,
      status: r.status as ReportJobRecord['status'],
    };
  }

  async findJobById(id: string): Promise<ReportJobRecord | null> {
    const r = await this.prisma.reportJob.findUnique({ where: { id } });
    if (!r) return null;
    return {
      ...r,
      reportType: r.reportType as ReportType,
      format: r.format as ReportFormat,
      filtersJson: r.filtersJson as Record<string, unknown>,
      status: r.status as ReportJobRecord['status'],
    };
  }

  async listJobs(requestedById?: string): Promise<ReportJobRecord[]> {
    const rows = await this.prisma.reportJob.findMany({
      where: requestedById ? { requestedById } : undefined,
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    return rows.map((r) => ({
      ...r,
      reportType: r.reportType as ReportType,
      format: r.format as ReportFormat,
      filtersJson: r.filtersJson as Record<string, unknown>,
      status: r.status as ReportJobRecord['status'],
    }));
  }

  async saveBinary(storageKey: string, buffer: Buffer): Promise<void> {
    this.memoryCache.set(storageKey, buffer);
  }

  async readBinary(storageKey: string): Promise<Buffer | null> {
    return this.memoryCache.get(storageKey) ?? null;
  }
}

export class InMemoryReportStore implements ReportStore {
  public readonly jobs = new Map<string, ReportJobRecord>();
  public readonly binaries = new Map<string, Buffer>();

  async createJob(input: {
    requestedById: string;
    reportType: ReportType;
    format: ReportFormat;
    filtersJson: Record<string, unknown>;
  }): Promise<ReportJobRecord> {
    const rec: ReportJobRecord = {
      id: `rep_${crypto.randomBytes(6).toString('hex')}`,
      requestedById: input.requestedById,
      reportType: input.reportType,
      format: input.format,
      filtersJson: input.filtersJson,
      status: 'PROCESSING',
      storageKey: null,
      errorMessage: null,
      createdAt: new Date(),
      completedAt: null,
    };
    this.jobs.set(rec.id, rec);
    return { ...rec };
  }

  async completeJob(id: string, storageKey: string): Promise<ReportJobRecord> {
    const j = this.jobs.get(id)!;
    j.status = 'COMPLETED';
    j.storageKey = storageKey;
    j.completedAt = new Date();
    return { ...j };
  }

  async findJobById(id: string): Promise<ReportJobRecord | null> {
    const j = this.jobs.get(id);
    return j ? { ...j } : null;
  }

  async listJobs(requestedById?: string): Promise<ReportJobRecord[]> {
    return Array.from(this.jobs.values())
      .filter((j) => !requestedById || j.requestedById === requestedById)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async saveBinary(storageKey: string, buffer: Buffer): Promise<void> {
    this.binaries.set(storageKey, buffer);
  }

  async readBinary(storageKey: string): Promise<Buffer | null> {
    return this.binaries.get(storageKey) ?? null;
  }
}
