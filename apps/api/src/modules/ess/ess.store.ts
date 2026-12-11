import crypto from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { EssRequestCategory, EssRequestStatus } from '@sukhochaya/shared';

export interface EssRequestRecord {
  id: string;
  employeeId: string;
  category: EssRequestCategory | string;
  subject: string;
  payloadJson: Record<string, unknown> | null;
  status: EssRequestStatus | string;
  resolvedById: string | null;
  resolutionNote: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface EssStore {
  createRequest(input: {
    employeeId: string;
    category: EssRequestCategory | string;
    subject: string;
    payloadJson: Record<string, unknown> | null;
  }): Promise<EssRequestRecord>;
  findById(id: string): Promise<EssRequestRecord | null>;
  list(filters: { allowedEmployeeIds?: string[]; status?: string }): Promise<EssRequestRecord[]>;
  resolve(
    id: string,
    patch: { status: EssRequestStatus; resolvedById: string; resolutionNote: string },
  ): Promise<EssRequestRecord>;
}

export class PrismaEssStore implements EssStore {
  constructor(private readonly prisma: PrismaClient) {}

  async createRequest(input: {
    employeeId: string;
    category: string;
    subject: string;
    payloadJson: Record<string, unknown> | null;
  }): Promise<EssRequestRecord> {
    const r = await this.prisma.essRequest.create({
      data: {
        employeeId: input.employeeId,
        category: input.category,
        subject: input.subject,
        payloadJson: input.payloadJson ? (input.payloadJson as object) : undefined,
      },
    });
    return {
      ...r,
      payloadJson: (r.payloadJson as Record<string, unknown> | null) ?? null,
    };
  }

  async findById(id: string): Promise<EssRequestRecord | null> {
    const r = await this.prisma.essRequest.findUnique({ where: { id } });
    if (!r) return null;
    return {
      ...r,
      payloadJson: (r.payloadJson as Record<string, unknown> | null) ?? null,
    };
  }

  async list(filters: { allowedEmployeeIds?: string[]; status?: string }) {
    const rows = await this.prisma.essRequest.findMany({
      where: {
        ...(filters.allowedEmployeeIds ? { employeeId: { in: filters.allowedEmployeeIds } } : {}),
        ...(filters.status ? { status: filters.status } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({
      ...r,
      payloadJson: (r.payloadJson as Record<string, unknown> | null) ?? null,
    }));
  }

  async resolve(
    id: string,
    patch: { status: EssRequestStatus; resolvedById: string; resolutionNote: string },
  ): Promise<EssRequestRecord> {
    const r = await this.prisma.essRequest.update({ where: { id }, data: patch });
    return {
      ...r,
      payloadJson: (r.payloadJson as Record<string, unknown> | null) ?? null,
    };
  }
}

export class InMemoryEssStore implements EssStore {
  public readonly requests = new Map<string, EssRequestRecord>();

  async createRequest(input: {
    employeeId: string;
    category: string;
    subject: string;
    payloadJson: Record<string, unknown> | null;
  }): Promise<EssRequestRecord> {
    const now = new Date();
    const rec: EssRequestRecord = {
      id: `ess_${crypto.randomBytes(6).toString('hex')}`,
      employeeId: input.employeeId,
      category: input.category,
      subject: input.subject,
      payloadJson: input.payloadJson,
      status: EssRequestStatus.OPEN,
      resolvedById: null,
      resolutionNote: null,
      createdAt: now,
      updatedAt: now,
    };
    this.requests.set(rec.id, rec);
    return { ...rec };
  }

  async findById(id: string): Promise<EssRequestRecord | null> {
    const r = this.requests.get(id);
    return r ? { ...r } : null;
  }

  async list(filters: { allowedEmployeeIds?: string[]; status?: string }): Promise<EssRequestRecord[]> {
    return Array.from(this.requests.values())
      .filter((r) => {
        if (filters.allowedEmployeeIds && !filters.allowedEmployeeIds.includes(r.employeeId)) return false;
        if (filters.status && r.status !== filters.status) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async resolve(
    id: string,
    patch: { status: EssRequestStatus; resolvedById: string; resolutionNote: string },
  ): Promise<EssRequestRecord> {
    const r = this.requests.get(id)!;
    r.status = patch.status;
    r.resolvedById = patch.resolvedById;
    r.resolutionNote = patch.resolutionNote;
    r.updatedAt = new Date();
    return { ...r };
  }
}
