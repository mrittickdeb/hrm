import crypto from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { Role } from '@sukhochaya/shared';

export interface AuthUserRecord {
  id: string;
  email: string | null;
  phone: string;
  passwordHash: string;
  pinHash: string | null;
  role: Role;
  isActive: boolean;
  mustChangePassword: boolean;
  failedLoginAttempts: number;
  lockedUntil: Date | null;
  lastLoginAt: Date | null;
  employeeId: string | null;
}

export interface RefreshTokenRecord {
  id: string;
  userId: string;
  tokenHash: string;
  familyId: string;
  deviceId: string;
  deviceName: string | null;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedBy: string | null;
}

export interface AuthStore {
  findUserByIdentifier(identifier: string): Promise<AuthUserRecord | null>;
  findUserById(userId: string): Promise<AuthUserRecord | null>;
  incrementFailedAttempts(userId: string, lockUntil: Date | null): Promise<void>;
  resetLoginSuccess(userId: string): Promise<void>;
  updatePasswordHash(userId: string, passwordHash: string): Promise<void>;
  updatePinHash(userId: string, pinHash: string): Promise<void>;
  createRefreshToken(input: Omit<RefreshTokenRecord, 'id' | 'revokedAt' | 'replacedBy'>): Promise<RefreshTokenRecord>;
  findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRecord | null>;
  rotateRefreshToken(
    oldTokenId: string,
    replacement: Omit<RefreshTokenRecord, 'id' | 'revokedAt' | 'replacedBy'>,
  ): Promise<RefreshTokenRecord>;
  revokeTokenFamily(familyId: string): Promise<void>;
  revokeByDevice(userId: string, deviceId: string): Promise<void>;
}

export class PrismaAuthStore implements AuthStore {
  constructor(private readonly prisma: PrismaClient) {}

  async findUserByIdentifier(identifier: string): Promise<AuthUserRecord | null> {
    const user = await this.prisma.user.findFirst({
      where: {
        OR: [{ phone: identifier }, { email: identifier.toLowerCase() }],
      },
      include: { employee: { select: { id: true } } },
    });
    if (!user) return null;
    return {
      ...user,
      role: user.role as Role,
      employeeId: user.employee?.id ?? null,
    };
  }

  async findUserById(userId: string): Promise<AuthUserRecord | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { employee: { select: { id: true } } },
    });
    if (!user) return null;
    return {
      ...user,
      role: user.role as Role,
      employeeId: user.employee?.id ?? null,
    };
  }

  async incrementFailedAttempts(userId: string, lockUntil: Date | null): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        failedLoginAttempts: { increment: 1 },
        lockedUntil: lockUntil ?? undefined,
      },
    });
  }

  async resetLoginSuccess(userId: string): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
      },
    });
  }

  async updatePasswordHash(userId: string, passwordHash: string): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash, mustChangePassword: false },
    });
  }

  async updatePinHash(userId: string, pinHash: string): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { pinHash },
    });
  }

  async createRefreshToken(
    input: Omit<RefreshTokenRecord, 'id' | 'revokedAt' | 'replacedBy'>,
  ): Promise<RefreshTokenRecord> {
    return this.prisma.refreshToken.create({ data: input });
  }

  async findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    return this.prisma.refreshToken.findUnique({ where: { tokenHash } });
  }

  async rotateRefreshToken(
    oldTokenId: string,
    replacement: Omit<RefreshTokenRecord, 'id' | 'revokedAt' | 'replacedBy'>,
  ): Promise<RefreshTokenRecord> {
    return this.prisma.$transaction(async (tx) => {
      const next = await tx.refreshToken.create({ data: replacement });
      await tx.refreshToken.update({
        where: { id: oldTokenId },
        data: { revokedAt: new Date(), replacedBy: next.id },
      });
      return next;
    }, { maxWait: 10_000, timeout: 15_000 });
  }

  async revokeTokenFamily(familyId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async revokeByDevice(userId: string, deviceId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { userId, deviceId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}

export class InMemoryAuthStore implements AuthStore {
  public readonly users = new Map<string, AuthUserRecord>();
  public readonly tokens = new Map<string, RefreshTokenRecord>();

  async findUserByIdentifier(identifier: string): Promise<AuthUserRecord | null> {
    const lower = identifier.toLowerCase();
    for (const u of this.users.values()) {
      if (u.phone === identifier || (u.email && u.email.toLowerCase() === lower)) {
        return { ...u };
      }
    }
    return null;
  }

  async findUserById(userId: string): Promise<AuthUserRecord | null> {
    const u = this.users.get(userId);
    return u ? { ...u } : null;
  }

  async incrementFailedAttempts(userId: string, lockUntil: Date | null): Promise<void> {
    const u = this.users.get(userId);
    if (!u) return;
    u.failedLoginAttempts += 1;
    if (lockUntil) u.lockedUntil = lockUntil;
  }

  async resetLoginSuccess(userId: string): Promise<void> {
    const u = this.users.get(userId);
    if (!u) return;
    u.failedLoginAttempts = 0;
    u.lockedUntil = null;
    u.lastLoginAt = new Date();
  }

  async updatePasswordHash(userId: string, passwordHash: string): Promise<void> {
    const u = this.users.get(userId);
    if (!u) return;
    u.passwordHash = passwordHash;
    u.mustChangePassword = false;
  }

  async updatePinHash(userId: string, pinHash: string): Promise<void> {
    const u = this.users.get(userId);
    if (!u) return;
    u.pinHash = pinHash;
  }

  async createRefreshToken(
    input: Omit<RefreshTokenRecord, 'id' | 'revokedAt' | 'replacedBy'>,
  ): Promise<RefreshTokenRecord> {
    const rec: RefreshTokenRecord = {
      ...input,
      id: `rt_${crypto.randomBytes(6).toString('hex')}`,
      revokedAt: null,
      replacedBy: null,
    };
    this.tokens.set(rec.tokenHash, rec);
    return rec;
  }

  async findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    const rec = this.tokens.get(tokenHash);
    return rec ? { ...rec } : null;
  }

  async rotateRefreshToken(
    oldTokenId: string,
    replacement: Omit<RefreshTokenRecord, 'id' | 'revokedAt' | 'replacedBy'>,
  ): Promise<RefreshTokenRecord> {
    const next = await this.createRefreshToken(replacement);
    for (const t of this.tokens.values()) {
      if (t.id === oldTokenId) {
        t.revokedAt = new Date();
        t.replacedBy = next.id;
      }
    }
    return next;
  }

  async revokeTokenFamily(familyId: string): Promise<void> {
    const now = new Date();
    for (const t of this.tokens.values()) {
      if (t.familyId === familyId && !t.revokedAt) {
        t.revokedAt = now;
      }
    }
  }

  async revokeByDevice(userId: string, deviceId: string): Promise<void> {
    const now = new Date();
    for (const t of this.tokens.values()) {
      if (t.userId === userId && t.deviceId === deviceId && !t.revokedAt) {
        t.revokedAt = now;
      }
    }
  }
}
