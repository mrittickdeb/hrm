import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Role } from '@sukhochaya/shared';
import { forbidden, unauthorized } from '../utils/errors.js';

export interface AuthUserContext {
  userId: string;
  employeeId: string | null;
  role: Role;
  mustChangePassword: boolean;
}

export type AccessScope =
  | { level: 'ORG' }
  | { level: 'TEAM'; employeeIds: string[]; selfEmployeeId: string }
  | { level: 'SELF'; employeeId: string };

export interface ScopeResolver {
  getSubordinateEmployeeIds(managerEmployeeId: string): Promise<string[]>;
}

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthUserContext;
    accessScope?: AccessScope;
    requestId: string;
  }
}

export function createAuthenticateHook(scopeResolver: ScopeResolver) {
  return async function authenticate(request: FastifyRequest, _reply: FastifyReply) {
    try {
      const payload = await request.jwtVerify<{
        sub: string;
        employeeId: string | null;
        role: Role;
        mustChangePassword: boolean;
        typ: string;
      }>();

      if (payload.typ !== 'access') {
        throw unauthorized('Invalid token type');
      }

      const authUser: AuthUserContext = {
        userId: payload.sub,
        employeeId: payload.employeeId,
        role: payload.role,
        mustChangePassword: payload.mustChangePassword,
      };
      request.authUser = authUser;

      if (authUser.role === Role.SUPER_ADMIN || authUser.role === Role.HR_ADMIN) {
        request.accessScope = { level: 'ORG' };
      } else if (authUser.role === Role.MANAGER && authUser.employeeId) {
        const subs = await scopeResolver.getSubordinateEmployeeIds(authUser.employeeId);
        const set = new Set([authUser.employeeId, ...subs]);
        request.accessScope = {
          level: 'TEAM',
          employeeIds: Array.from(set),
          selfEmployeeId: authUser.employeeId,
        };
      } else {
        request.accessScope = {
          level: 'SELF',
          employeeId: authUser.employeeId ?? '',
        };
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AppError') throw err;
      throw unauthorized('Invalid or expired access token');
    }
  };
}

export function requireRoles(...allowedRoles: Role[]) {
  return async function roleGuard(request: FastifyRequest, _reply: FastifyReply) {
    const user = request.authUser;
    if (!user) throw unauthorized();
    if (!allowedRoles.includes(user.role)) {
      throw forbidden('Your role does not permit this action');
    }
  };
}

export function assertCanAccessEmployee(
  scope: AccessScope | undefined,
  targetEmployeeId: string,
): void {
  if (!scope) throw unauthorized();
  if (scope.level === 'ORG') return;
  if (scope.level === 'TEAM' && scope.employeeIds.includes(targetEmployeeId)) return;
  if (scope.level === 'SELF' && scope.employeeId === targetEmployeeId) return;
  throw forbidden('You do not have access to this employee record');
}

export function canReadSensitiveCompensation(
  user: AuthUserContext,
  targetEmployeeId: string,
): boolean {
  if (user.role === Role.SUPER_ADMIN || user.role === Role.HR_ADMIN) return true;
  return user.employeeId !== null && user.employeeId === targetEmployeeId;
}

export function generateRequestId(): string {
  return `req_${crypto.randomBytes(8).toString('hex')}`;
}
