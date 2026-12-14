import crypto from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import {
  EmploymentStatus,
  LeaveCode,
  Role,
  WorkerCategory,
} from '@sukhochaya/shared';
import { hashSecret } from '../../utils/crypto.js';

export interface EmployeeRecord {
  id: string;
  employeeCode: string;
  userId: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string | null;
  role: Role;
  departmentId: string;
  designationId: string;
  locationId: string;
  managerId: string | null;
  workerCategory: WorkerCategory;
  employmentStatus: EmploymentStatus;
  joiningDate: string; // YYYY-MM-DD
  exitDate: string | null;
  biometricUserId: string | null;
  panNumber: string | null;
  aadhaarLast4: string | null;
  uanNumber: string | null;
  esicNumber: string | null;
  bankAccountNumber: string | null;
  bankIfsc: string | null;
  isPfApplicable: boolean;
  isPfCappedAt15k: boolean;
  isEpsEligible: boolean;
  isEsicApplicable: boolean;
  isPtApplicable: boolean;
  taxRegime: 'NEW' | 'OLD';
  isOvertimeEligible: boolean;
  allowMobilePunch: boolean;
  deletedAt: Date | null;
}

export interface CreateEmployeeInput {
  firstName: string;
  lastName: string;
  phone: string;
  email?: string | null;
  role: Role;
  departmentId: string;
  designationId: string;
  locationId: string;
  managerId?: string | null;
  workerCategory: WorkerCategory;
  joiningDate: string;
  biometricUserId?: string | null;
  isPfApplicable: boolean;
  isPfCappedAt15k: boolean;
  isEsicApplicable: boolean;
  isPtApplicable: boolean;
  isOvertimeEligible: boolean;
  tempPassword: string;
}

export interface EmployeeDocumentRecord {
  id: string;
  employeeId: string;
  docType: string;
  fileName: string;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  isVerified: boolean;
  verifiedById: string | null;
  verifiedAt: Date | null;
  uploadedAt: Date;
}

export interface EmployeeStore {
  list(filters: {
    allowedEmployeeIds?: string[]; // Undefined means ORG scope
    search?: string;
    departmentId?: string;
    locationId?: string;
  }): Promise<EmployeeRecord[]>;
  findById(id: string): Promise<EmployeeRecord | null>;
  createAtomic(input: CreateEmployeeInput): Promise<EmployeeRecord>;
  update(
    id: string,
    patch: Partial<
      Pick<
        EmployeeRecord,
        | 'departmentId'
        | 'designationId'
        | 'locationId'
        | 'managerId'
        | 'employmentStatus'
        | 'exitDate'
        | 'isOvertimeEligible'
        | 'allowMobilePunch'
      >
    >,
  ): Promise<EmployeeRecord | null>;
  getLocationMeta(locationId: string): Promise<{
    id: string;
    latitude: number;
    longitude: number;
    geofenceRadius: number;
    stateCode: string;
  } | null>;
  addDocument(input: {
    employeeId: string;
    docType: string;
    fileName: string;
    storageKey: string;
    mimeType: string;
    sizeBytes: number;
  }): Promise<EmployeeDocumentRecord>;
  listDocuments(employeeId: string): Promise<EmployeeDocumentRecord[]>;
  verifyDocument(docId: string, verifiedById: string): Promise<EmployeeDocumentRecord | null>;
}

export class PrismaEmployeeStore implements EmployeeStore {
  constructor(private readonly prisma: PrismaClient) {}

  private mapRow(row: any): EmployeeRecord {
    return {
      id: row.id,
      employeeCode: row.employeeCode,
      userId: row.userId,
      firstName: row.firstName,
      lastName: row.lastName,
      phone: row.user.phone,
      email: row.user.email,
      role: row.user.role as Role,
      departmentId: row.departmentId,
      designationId: row.designationId,
      locationId: row.locationId,
      managerId: row.managerId,
      workerCategory: row.workerCategory as WorkerCategory,
      employmentStatus: row.employmentStatus as EmploymentStatus,
      joiningDate: row.joiningDate.toISOString().slice(0, 10),
      exitDate: row.exitDate ? row.exitDate.toISOString().slice(0, 10) : null,
      biometricUserId: row.biometricUserId,
      panNumber: row.panNumber,
      aadhaarLast4: row.aadhaarLast4,
      uanNumber: row.uanNumber,
      esicNumber: row.esicNumber,
      bankAccountNumber: row.bankAccountNumber,
      bankIfsc: row.bankIfsc,
      isPfApplicable: row.isPfApplicable,
      isPfCappedAt15k: row.isPfCappedAt15k,
      isEpsEligible: row.isEpsEligible,
      isEsicApplicable: row.isEsicApplicable,
      isPtApplicable: row.isPtApplicable,
      taxRegime: (row.taxRegime as 'NEW' | 'OLD') ?? 'NEW',
      isOvertimeEligible: row.isOvertimeEligible,
      allowMobilePunch: row.allowMobilePunch,
      deletedAt: row.deletedAt,
    };
  }

  async list(filters: {
    allowedEmployeeIds?: string[];
    search?: string;
    departmentId?: string;
    locationId?: string;
  }): Promise<EmployeeRecord[]> {
    const rows = await this.prisma.employee.findMany({
      where: {
        deletedAt: null,
        ...(filters.allowedEmployeeIds ? { id: { in: filters.allowedEmployeeIds } } : {}),
        ...(filters.departmentId ? { departmentId: filters.departmentId } : {}),
        ...(filters.locationId ? { locationId: filters.locationId } : {}),
        ...(filters.search
          ? {
              OR: [
                { firstName: { contains: filters.search, mode: 'insensitive' } },
                { lastName: { contains: filters.search, mode: 'insensitive' } },
                { employeeCode: { contains: filters.search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: { user: { select: { phone: true, email: true, role: true } } },
      orderBy: { employeeCode: 'asc' },
    });
    return rows.map((r) => this.mapRow(r));
  }

  async findById(id: string): Promise<EmployeeRecord | null> {
    const row = await this.prisma.employee.findFirst({
      where: { id, deletedAt: null },
      include: { user: { select: { phone: true, email: true, role: true } } },
    });
    return row ? this.mapRow(row) : null;
  }

  async createAtomic(input: CreateEmployeeInput): Promise<EmployeeRecord> {
    const passwordHash = await hashSecret(input.tempPassword);
    const year = Number(input.joiningDate.slice(0, 4));

    const created = await this.prisma.$transaction(async (tx) => {
      const seq = await tx.employeeSequence.upsert({
        where: { year },
        create: { year, lastValue: 1 },
        update: { lastValue: { increment: 1 } },
      });
      const employeeCode = `SKC-${year}-${String(seq.lastValue).padStart(4, '0')}`;

      const user = await tx.user.create({
        data: {
          phone: input.phone,
          email: input.email ? input.email.toLowerCase() : null,
          passwordHash,
          role: input.role,
          mustChangePassword: true,
        },
      });

      const emp = await tx.employee.create({
        data: {
          employeeCode,
          userId: user.id,
          firstName: input.firstName,
          lastName: input.lastName,
          departmentId: input.departmentId,
          designationId: input.designationId,
          locationId: input.locationId,
          managerId: input.managerId ?? null,
          workerCategory: input.workerCategory,
          joiningDate: new Date(`${input.joiningDate}T00:00:00.000Z`),
          biometricUserId: input.biometricUserId ?? null,
          isPfApplicable: input.isPfApplicable,
          isPfCappedAt15k: input.isPfCappedAt15k,
          isEsicApplicable: input.isEsicApplicable,
          isPtApplicable: input.isPtApplicable,
          isOvertimeEligible: input.isOvertimeEligible,
        },
        include: { user: { select: { phone: true, email: true, role: true } } },
      });

      const leaveYear = new Date().getUTCFullYear();
      await tx.leaveBalance.createMany({
        data: [
          { employeeId: emp.id, year: leaveYear, leaveCode: LeaveCode.CL, opening: 8 },
          { employeeId: emp.id, year: leaveYear, leaveCode: LeaveCode.SL, opening: 7 },
          { employeeId: emp.id, year: leaveYear, leaveCode: LeaveCode.EL, opening: 0 },
        ],
      });

      return emp;
    }, { maxWait: 10_000, timeout: 20_000 });

    return this.mapRow(created);
  }

  async update(id: string, patch: any): Promise<EmployeeRecord | null> {
    const updated = await this.prisma.employee.update({
      where: { id },
      data: {
        ...patch,
        exitDate: patch.exitDate ? new Date(`${patch.exitDate}T00:00:00.000Z`) : undefined,
      },
      include: { user: { select: { phone: true, email: true, role: true } } },
    });
    return this.mapRow(updated);
  }

  async getLocationMeta(locationId: string) {
    const loc = await this.prisma.location.findUnique({ where: { id: locationId } });
    if (!loc) return null;
    return {
      id: loc.id,
      latitude: Number(loc.latitude),
      longitude: Number(loc.longitude),
      geofenceRadius: loc.geofenceRadius,
      stateCode: loc.stateCode,
    };
  }

  async addDocument(input: {
    employeeId: string;
    docType: string;
    fileName: string;
    storageKey: string;
    mimeType: string;
    sizeBytes: number;
  }): Promise<EmployeeDocumentRecord> {
    return this.prisma.employeeDocument.create({ data: input });
  }

  async listDocuments(employeeId: string): Promise<EmployeeDocumentRecord[]> {
    return this.prisma.employeeDocument.findMany({
      where: { employeeId },
      orderBy: { uploadedAt: 'desc' },
    });
  }

  async verifyDocument(docId: string, verifiedById: string): Promise<EmployeeDocumentRecord | null> {
    const existing = await this.prisma.employeeDocument.findUnique({ where: { id: docId } });
    if (!existing) return null;
    return this.prisma.employeeDocument.update({
      where: { id: docId },
      data: { isVerified: true, verifiedById, verifiedAt: new Date() },
    });
  }
}

export class InMemoryEmployeeStore implements EmployeeStore {
  public readonly employees = new Map<string, EmployeeRecord>();
  public readonly locations = new Map<
    string,
    { id: string; latitude: number; longitude: number; geofenceRadius: number; stateCode: string }
  >();
  public readonly documents = new Map<string, EmployeeDocumentRecord[]>();
  private seqCounter = new Map<number, number>();

  async list(filters: {
    allowedEmployeeIds?: string[];
    search?: string;
    departmentId?: string;
    locationId?: string;
  }): Promise<EmployeeRecord[]> {
    const out: EmployeeRecord[] = [];
    for (const emp of this.employees.values()) {
      if (emp.deletedAt) continue;
      if (filters.allowedEmployeeIds && !filters.allowedEmployeeIds.includes(emp.id)) continue;
      if (filters.departmentId && emp.departmentId !== filters.departmentId) continue;
      if (filters.locationId && emp.locationId !== filters.locationId) continue;
      if (filters.search) {
        const q = filters.search.toLowerCase();
        const hay = `${emp.firstName} ${emp.lastName} ${emp.employeeCode}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      out.push({ ...emp });
    }
    return out.sort((a, b) => a.employeeCode.localeCompare(b.employeeCode));
  }

  async findById(id: string): Promise<EmployeeRecord | null> {
    const e = this.employees.get(id);
    return e && !e.deletedAt ? { ...e } : null;
  }

  async createAtomic(input: CreateEmployeeInput): Promise<EmployeeRecord> {
    const year = Number(input.joiningDate.slice(0, 4));
    const nextNum = (this.seqCounter.get(year) ?? 0) + 1;
    this.seqCounter.set(year, nextNum);
    const id = `emp_${crypto.randomBytes(6).toString('hex')}`;
    const userId = `usr_${crypto.randomBytes(6).toString('hex')}`;

    const rec: EmployeeRecord = {
      id,
      employeeCode: `SKC-${year}-${String(nextNum).padStart(4, '0')}`,
      userId,
      firstName: input.firstName,
      lastName: input.lastName,
      phone: input.phone,
      email: input.email ?? null,
      role: input.role,
      departmentId: input.departmentId,
      designationId: input.designationId,
      locationId: input.locationId,
      managerId: input.managerId ?? null,
      workerCategory: input.workerCategory,
      employmentStatus: EmploymentStatus.PROBATION,
      joiningDate: input.joiningDate,
      exitDate: null,
      biometricUserId: input.biometricUserId ?? null,
      panNumber: null,
      aadhaarLast4: null,
      uanNumber: null,
      esicNumber: null,
      bankAccountNumber: null,
      bankIfsc: null,
      isPfApplicable: input.isPfApplicable,
      isPfCappedAt15k: input.isPfCappedAt15k,
      isEpsEligible: true,
      isEsicApplicable: input.isEsicApplicable,
      isPtApplicable: input.isPtApplicable,
      taxRegime: 'NEW',
      isOvertimeEligible: input.isOvertimeEligible,
      allowMobilePunch: true,
      deletedAt: null,
    };
    this.employees.set(id, rec);
    return { ...rec };
  }

  async update(id: string, patch: any): Promise<EmployeeRecord | null> {
    const existing = this.employees.get(id);
    if (!existing) return null;
    const updated = { ...existing, ...patch };
    this.employees.set(id, updated);
    return { ...updated };
  }

  async getLocationMeta(locationId: string) {
    return this.locations.get(locationId) ?? null;
  }

  async addDocument(input: {
    employeeId: string;
    docType: string;
    fileName: string;
    storageKey: string;
    mimeType: string;
    sizeBytes: number;
  }): Promise<EmployeeDocumentRecord> {
    const rec: EmployeeDocumentRecord = {
      id: `doc_${crypto.randomBytes(6).toString('hex')}`,
      ...input,
      isVerified: false,
      verifiedById: null,
      verifiedAt: null,
      uploadedAt: new Date(),
    };
    const list = this.documents.get(input.employeeId) ?? [];
    list.unshift(rec);
    this.documents.set(input.employeeId, list);
    return { ...rec };
  }

  async listDocuments(employeeId: string): Promise<EmployeeDocumentRecord[]> {
    return [...(this.documents.get(employeeId) ?? [])];
  }

  async verifyDocument(docId: string, verifiedById: string): Promise<EmployeeDocumentRecord | null> {
    for (const list of this.documents.values()) {
      const hit = list.find((d) => d.id === docId);
      if (hit) {
        hit.isVerified = true;
        hit.verifiedById = verifiedById;
        hit.verifiedAt = new Date();
        return { ...hit };
      }
    }
    return null;
  }
}
