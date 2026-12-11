import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  ChangePasswordSchema,
  ErrorCode,
  LoginSchema,
  MpinLoginSchema,
  MpinSetupSchema,
  RefreshTokenSchema,
} from '@sukhochaya/shared';
import type { AuditStore } from '../audit/audit.store.js';
import type { AuthStore, AuthUserRecord } from './auth.store.js';
import { AppError, badRequest, unauthorized } from '../../utils/errors.js';
import { generateOpaqueToken, hashSecret, sha256Hex, verifySecret } from '../../utils/crypto.js';

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function registerAuthRoutes(
  app: FastifyInstance,
  deps: {
    authStore: AuthStore;
    auditStore: AuditStore;
    authenticate: (req: any, reply: any) => Promise<void>;
  },
) {
  const { authStore, auditStore, authenticate } = deps;

  async function issueTokens(
    user: AuthUserRecord,
    deviceId: string,
    deviceName?: string,
  ) {
    const accessToken = await app.jwt.sign(
      {
        sub: user.id,
        employeeId: user.employeeId,
        role: user.role,
        mustChangePassword: user.mustChangePassword,
        typ: 'access',
      },
      { expiresIn: '15m' },
    );

    const rawRefresh = generateOpaqueToken();
    const familyId = crypto.randomUUID();
    await authStore.createRefreshToken({
      userId: user.id,
      tokenHash: sha256Hex(rawRefresh),
      familyId,
      deviceId,
      deviceName: deviceName ?? null,
      expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
    });

    return {
      accessToken,
      refreshToken: rawRefresh,
      expiresInSeconds: 900,
      user: {
        id: user.id,
        employeeId: user.employeeId,
        role: user.role,
        mustChangePassword: user.mustChangePassword,
        hasMpin: Boolean(user.pinHash),
      },
    };
  }

  async function validateLoginCredentials(
    identifier: string,
    secret: string,
    mode: 'password' | 'mpin',
    ipAddress?: string,
  ): Promise<AuthUserRecord> {
    const user = await authStore.findUserByIdentifier(identifier);
    if (!user || !user.isActive) {
      throw unauthorized('Invalid credentials');
    }

    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      throw new AppError(
        423,
        ErrorCode.ACCOUNT_LOCKED,
        'Account temporarily locked due to repeated failed attempts. Try again later.',
        { lockedUntil: user.lockedUntil.toISOString() },
      );
    }

    const storedHash = mode === 'password' ? user.passwordHash : user.pinHash;
    if (!storedHash) {
      throw unauthorized(mode === 'mpin' ? 'MPIN is not configured for this account' : 'Invalid credentials');
    }

    const ok = await verifySecret(secret, storedHash);
    if (!ok) {
      const nextCount = user.failedLoginAttempts + 1;
      const lockUntil = nextCount >= MAX_FAILED_ATTEMPTS ? new Date(Date.now() + LOCK_DURATION_MS) : null;
      await authStore.incrementFailedAttempts(user.id, lockUntil);
      if (lockUntil) {
        await auditStore.record({
          actorUserId: user.id,
          action: 'ACCOUNT_LOCKED_FAILED_LOGIN',
          entityType: 'User',
          entityId: user.id,
          ipAddress,
        });
      }
      throw unauthorized('Invalid credentials');
    }

    await authStore.resetLoginSuccess(user.id);
    return user;
  }

  app.post('/auth/login', async (request, reply) => {
    const parsed = LoginSchema.safeParse(request.body);
    if (!parsed.success) {
      throw badRequest('Invalid login payload', { issues: parsed.error.flatten() });
    }
    const { identifier, password, deviceId, deviceName } = parsed.data;
    const user = await validateLoginCredentials(identifier, password, 'password', request.ip);
    const data = await issueTokens(user, deviceId, deviceName);

    await auditStore.record({
      actorUserId: user.id,
      action: 'USER_LOGIN',
      entityType: 'User',
      entityId: user.id,
      afterJson: { deviceId, deviceName },
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'],
    });

    return reply.send({ success: true, data, requestId: request.requestId });
  });

  app.post('/auth/mpin/login', async (request, reply) => {
    const parsed = MpinLoginSchema.safeParse(request.body);
    if (!parsed.success) {
      throw badRequest('Invalid MPIN login payload', { issues: parsed.error.flatten() });
    }
    const { identifier, pin, deviceId } = parsed.data;
    const user = await validateLoginCredentials(identifier, pin, 'mpin', request.ip);
    const data = await issueTokens(user, deviceId);
    return reply.send({ success: true, data, requestId: request.requestId });
  });

  app.post('/auth/mpin/setup', { preHandler: [authenticate] }, async (request, reply) => {
    const parsed = MpinSetupSchema.safeParse(request.body);
    if (!parsed.success) {
      throw badRequest('Invalid MPIN format', { issues: parsed.error.flatten() });
    }
    const pinHash = await hashSecret(parsed.data.pin);
    await authStore.updatePinHash(request.authUser!.userId, pinHash);
    return reply.send({ success: true, data: { configured: true }, requestId: request.requestId });
  });

  app.post('/auth/change-password', { preHandler: [authenticate] }, async (request, reply) => {
    const parsed = ChangePasswordSchema.safeParse(request.body);
    if (!parsed.success) {
      throw badRequest('Password policy not met', { issues: parsed.error.flatten() });
    }
    const user = await authStore.findUserById(request.authUser!.userId);
    if (!user) throw unauthorized();

    const matches = await verifySecret(parsed.data.currentPassword, user.passwordHash);
    if (!matches) {
      throw unauthorized('Current password is incorrect');
    }

    const newHash = await hashSecret(parsed.data.newPassword);
    await authStore.updatePasswordHash(user.id, newHash);
    await auditStore.record({
      actorUserId: user.id,
      action: 'PASSWORD_CHANGED',
      entityType: 'User',
      entityId: user.id,
      ipAddress: request.ip,
    });

    return reply.send({ success: true, data: { changed: true }, requestId: request.requestId });
  });

  app.post('/auth/refresh', async (request, reply) => {
    const parsed = RefreshTokenSchema.safeParse(request.body);
    if (!parsed.success) {
      throw badRequest('Invalid refresh payload', { issues: parsed.error.flatten() });
    }
    const { refreshToken, deviceId } = parsed.data;
    const tokenHash = sha256Hex(refreshToken);
    const existing = await authStore.findRefreshTokenByHash(tokenHash);

    if (!existing) {
      throw unauthorized('Invalid refresh token');
    }

    // Reuse detection: revoked token replayed -> revoke entire token family!
    if (existing.revokedAt !== null) {
      await authStore.revokeTokenFamily(existing.familyId);
      await auditStore.record({
        actorUserId: existing.userId,
        action: 'REFRESH_TOKEN_REUSE_DETECTED',
        entityType: 'RefreshToken',
        entityId: existing.id,
        afterJson: { familyId: existing.familyId, deviceId },
        ipAddress: request.ip,
      });
      throw unauthorized('Refresh token reuse detected. Please log in again.', ErrorCode.TOKEN_REUSE_DETECTED);
    }

    if (existing.expiresAt.getTime() <= Date.now() || existing.deviceId !== deviceId) {
      throw unauthorized('Refresh token expired or device mismatch');
    }

    const user = await authStore.findUserById(existing.userId);
    if (!user || !user.isActive) {
      throw unauthorized('Account inactive');
    }

    const newRawRefresh = generateOpaqueToken();
    await authStore.rotateRefreshToken(existing.id, {
      userId: user.id,
      tokenHash: sha256Hex(newRawRefresh),
      familyId: existing.familyId,
      deviceId: existing.deviceId,
      deviceName: existing.deviceName,
      expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
    });

    const accessToken = await app.jwt.sign(
      {
        sub: user.id,
        employeeId: user.employeeId,
        role: user.role,
        mustChangePassword: user.mustChangePassword,
        typ: 'access',
      },
      { expiresIn: '15m' },
    );

    return reply.send({
      success: true,
      data: {
        accessToken,
        refreshToken: newRawRefresh,
        expiresInSeconds: 900,
      },
      requestId: request.requestId,
    });
  });

  app.post('/auth/logout', { preHandler: [authenticate] }, async (request, reply) => {
    const deviceId = request.headers['x-device-id'];
    if (typeof deviceId === 'string' && deviceId.length > 0) {
      await authStore.revokeByDevice(request.authUser!.userId, deviceId);
    }
    return reply.send({ success: true, data: { loggedOut: true }, requestId: request.requestId });
  });

  app.get('/auth/me', { preHandler: [authenticate] }, async (request, reply) => {
    return reply.send({
      success: true,
      data: {
        user: request.authUser,
        scope: request.accessScope,
      },
      requestId: request.requestId,
    });
  });
}
