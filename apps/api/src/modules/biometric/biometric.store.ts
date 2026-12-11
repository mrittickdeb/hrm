import crypto from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { PunchSource } from '@sukhochaya/shared';
import { decryptSensitiveText, encryptSensitiveText } from '../../utils/crypto.js';

export interface BiometricDeviceRecord {
  id: string;
  deviceCode: string;
  name: string;
  locationId: string;
  ipAddress: string | null;
  lastHeartbeat: Date | null;
  lastSyncCursor: string | null;
  isActive: boolean;
}

export interface UnmappedPunchRecord {
  id: string;
  deviceId: string;
  deviceCode: string;
  biometricUserId: string;
  externalPunchId: string;
  punchTime: Date;
}

export interface BiometricStore {
  createDevice(input: {
    deviceCode: string;
    name: string;
    locationId: string;
    ipAddress: string | null;
  }): Promise<{ device: BiometricDeviceRecord; plainSecret: string }>;
  listDevices(): Promise<BiometricDeviceRecord[]>;
  findDeviceWithSecret(deviceCode: string): Promise<{ device: BiometricDeviceRecord; plainSecret: string } | null>;
  recordHeartbeat(deviceId: string, syncCursor?: string): Promise<void>;
  findEmployeeIdByBiometricUserId(biometricUserId: string): Promise<string | null>;
  existsExternalPunch(deviceId: string, externalPunchId: string): Promise<boolean>;
  saveBiometricRawPunch(input: {
    employeeId: string;
    deviceId: string;
    externalPunchId: string;
    punchTime: Date;
    isIgnoredDuplicate: boolean;
  }): Promise<string>;
  listBiometricPunchesForWindow(employeeId: string, startUtc: Date, endUtc: Date): Promise<Array<{ id: string; punchTime: Date }>>;
  queueUnmappedPunch(input: Omit<UnmappedPunchRecord, 'id'>): Promise<UnmappedPunchRecord>;
  listUnmappedPunches(): Promise<UnmappedPunchRecord[]>;
  popUnmappedPunchesForUser(biometricUserId: string): Promise<UnmappedPunchRecord[]>;
  mapBiometricUserToEmployee(biometricUserId: string, employeeId: string): Promise<void>;
}

export class PrismaBiometricStore implements BiometricStore {
  private readonly unmappedBuffer: UnmappedPunchRecord[] = [];

  constructor(
    private readonly prisma: PrismaClient,
    private readonly encryptionKeyHex: string,
  ) {}

  async createDevice(input: {
    deviceCode: string;
    name: string;
    locationId: string;
    ipAddress: string | null;
  }) {
    const plainSecret = crypto.randomBytes(24).toString('hex');
    const encrypted = encryptSensitiveText(plainSecret, this.encryptionKeyHex);
    const created = await this.prisma.biometricDevice.create({
      data: {
        deviceCode: input.deviceCode,
        name: input.name,
        locationId: input.locationId,
        ipAddress: input.ipAddress,
        apiSecretHash: encrypted,
      },
    });
    return { device: created, plainSecret };
  }

  async listDevices(): Promise<BiometricDeviceRecord[]> {
    return this.prisma.biometricDevice.findMany({
      select: {
        id: true,
        deviceCode: true,
        name: true,
        locationId: true,
        ipAddress: true,
        lastHeartbeat: true,
        lastSyncCursor: true,
        isActive: true,
      },
      orderBy: { deviceCode: 'asc' },
    });
  }

  async findDeviceWithSecret(deviceCode: string) {
    const d = await this.prisma.biometricDevice.findUnique({ where: { deviceCode } });
    if (!d || !d.isActive) return null;
    const plainSecret = decryptSensitiveText(d.apiSecretHash, this.encryptionKeyHex);
    return {
      device: {
        id: d.id,
        deviceCode: d.deviceCode,
        name: d.name,
        locationId: d.locationId,
        ipAddress: d.ipAddress,
        lastHeartbeat: d.lastHeartbeat,
        lastSyncCursor: d.lastSyncCursor,
        isActive: d.isActive,
      },
      plainSecret,
    };
  }

  async recordHeartbeat(deviceId: string, syncCursor?: string) {
    await this.prisma.biometricDevice.update({
      where: { id: deviceId },
      data: {
        lastHeartbeat: new Date(),
        ...(syncCursor ? { lastSyncCursor: syncCursor } : {}),
      },
    });
  }

  async findEmployeeIdByBiometricUserId(biometricUserId: string) {
    const e = await this.prisma.employee.findUnique({
      where: { biometricUserId },
      select: { id: true },
    });
    return e?.id ?? null;
  }

  async existsExternalPunch(deviceId: string, externalPunchId: string) {
    const p = await this.prisma.attendanceRawPunch.findUnique({
      where: { deviceId_externalPunchId: { deviceId, externalPunchId } },
      select: { id: true },
    });
    return p !== null;
  }

  async saveBiometricRawPunch(input: {
    employeeId: string;
    deviceId: string;
    externalPunchId: string;
    punchTime: Date;
    isIgnoredDuplicate: boolean;
  }) {
    const created = await this.prisma.attendanceRawPunch.create({
      data: {
        employeeId: input.employeeId,
        deviceId: input.deviceId,
        externalPunchId: input.externalPunchId,
        punchTime: input.punchTime,
        source: PunchSource.BIOMETRIC_DEVICE,
        isIgnoredDuplicate: input.isIgnoredDuplicate,
      },
    });
    return created.id;
  }

  async listBiometricPunchesForWindow(employeeId: string, startUtc: Date, endUtc: Date) {
    return this.prisma.attendanceRawPunch.findMany({
      where: { employeeId, punchTime: { gte: startUtc, lte: endUtc } },
      select: { id: true, punchTime: true },
      orderBy: { punchTime: 'asc' },
    });
  }

  async queueUnmappedPunch(input: Omit<UnmappedPunchRecord, 'id'>) {
    const exists = this.unmappedBuffer.find(
      (u) => u.deviceId === input.deviceId && u.externalPunchId === input.externalPunchId,
    );
    if (exists) return exists;
    const rec: UnmappedPunchRecord = {
      ...input,
      id: `unm_${crypto.randomBytes(6).toString('hex')}`,
    };
    this.unmappedBuffer.push(rec);
    return rec;
  }

  async listUnmappedPunches() {
    return [...this.unmappedBuffer];
  }

  async popUnmappedPunchesForUser(biometricUserId: string) {
    const matched = this.unmappedBuffer.filter((u) => u.biometricUserId === biometricUserId);
    for (let i = this.unmappedBuffer.length - 1; i >= 0; i--) {
      if (this.unmappedBuffer[i]!.biometricUserId === biometricUserId) {
        this.unmappedBuffer.splice(i, 1);
      }
    }
    return matched;
  }

  async mapBiometricUserToEmployee(biometricUserId: string, employeeId: string) {
    await this.prisma.employee.update({
      where: { id: employeeId },
      data: { biometricUserId },
    });
  }
}

export class InMemoryBiometricStore implements BiometricStore {
  public readonly devices = new Map<string, { device: BiometricDeviceRecord; plainSecret: string }>();
  public readonly externalPunchKeys = new Set<string>();
  public readonly biometricUserMap = new Map<string, string>(); // biometricUserId -> employeeId
  public readonly unmapped: UnmappedPunchRecord[] = [];
  public readonly rawPunches: Array<{ id: string; employeeId: string; punchTime: Date }> = [];

  async createDevice(input: {
    deviceCode: string;
    name: string;
    locationId: string;
    ipAddress: string | null;
  }) {
    const plainSecret = crypto.randomBytes(24).toString('hex');
    const device: BiometricDeviceRecord = {
      id: `dev_${crypto.randomBytes(6).toString('hex')}`,
      deviceCode: input.deviceCode,
      name: input.name,
      locationId: input.locationId,
      ipAddress: input.ipAddress,
      lastHeartbeat: null,
      lastSyncCursor: null,
      isActive: true,
    };
    this.devices.set(input.deviceCode, { device, plainSecret });
    return { device: { ...device }, plainSecret };
  }

  async listDevices() {
    return Array.from(this.devices.values()).map((d) => ({ ...d.device }));
  }

  async findDeviceWithSecret(deviceCode: string) {
    const entry = this.devices.get(deviceCode);
    if (!entry || !entry.device.isActive) return null;
    return { device: { ...entry.device }, plainSecret: entry.plainSecret };
  }

  async recordHeartbeat(deviceId: string, syncCursor?: string) {
    for (const entry of this.devices.values()) {
      if (entry.device.id === deviceId) {
        entry.device.lastHeartbeat = new Date();
        if (syncCursor) entry.device.lastSyncCursor = syncCursor;
      }
    }
  }

  async findEmployeeIdByBiometricUserId(biometricUserId: string) {
    return this.biometricUserMap.get(biometricUserId) ?? null;
  }

  async existsExternalPunch(deviceId: string, externalPunchId: string) {
    return this.externalPunchKeys.has(`${deviceId}:${externalPunchId}`);
  }

  async saveBiometricRawPunch(input: {
    employeeId: string;
    deviceId: string;
    externalPunchId: string;
    punchTime: Date;
    isIgnoredDuplicate: boolean;
  }) {
    this.externalPunchKeys.add(`${input.deviceId}:${input.externalPunchId}`);
    const id = `bpch_${crypto.randomBytes(6).toString('hex')}`;
    this.rawPunches.push({ id, employeeId: input.employeeId, punchTime: input.punchTime });
    return id;
  }

  async listBiometricPunchesForWindow(employeeId: string, startUtc: Date, endUtc: Date) {
    return this.rawPunches
      .filter(
        (p) =>
          p.employeeId === employeeId &&
          p.punchTime >= startUtc &&
          p.punchTime <= endUtc,
      )
      .sort((a, b) => a.punchTime.getTime() - b.punchTime.getTime());
  }

  async queueUnmappedPunch(input: Omit<UnmappedPunchRecord, 'id'>) {
    const dup = this.unmapped.find(
      (u) => u.deviceId === input.deviceId && u.externalPunchId === input.externalPunchId,
    );
    if (dup) return dup;
    const rec: UnmappedPunchRecord = {
      ...input,
      id: `unm_${crypto.randomBytes(6).toString('hex')}`,
    };
    this.unmapped.push(rec);
    return rec;
  }

  async listUnmappedPunches() {
    return [...this.unmapped];
  }

  async popUnmappedPunchesForUser(biometricUserId: string) {
    const out = this.unmapped.filter((u) => u.biometricUserId === biometricUserId);
    for (let i = this.unmapped.length - 1; i >= 0; i--) {
      if (this.unmapped[i]!.biometricUserId === biometricUserId) {
        this.unmapped.splice(i, 1);
      }
    }
    return out;
  }

  async mapBiometricUserToEmployee(biometricUserId: string, employeeId: string) {
    this.biometricUserMap.set(biometricUserId, employeeId);
  }
}
