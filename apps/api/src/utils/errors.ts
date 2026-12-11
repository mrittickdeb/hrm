import { ErrorCode } from '@sukhochaya/shared';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode;
  public readonly details?: Record<string, unknown>;

  constructor(
    statusCode: number,
    code: ErrorCode,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function unauthorized(message = 'Authentication required', code: ErrorCode = ErrorCode.UNAUTHORIZED) {
  return new AppError(401, code, message);
}

export function forbidden(message = 'Insufficient permissions for this resource') {
  return new AppError(403, ErrorCode.FORBIDDEN, message);
}

export function notFound(message = 'Requested resource not found') {
  return new AppError(404, ErrorCode.NOT_FOUND, message);
}

export function conflict(message: string, code: ErrorCode = ErrorCode.CONFLICT, details?: Record<string, unknown>) {
  return new AppError(409, code, message, details);
}

export function badRequest(message: string, details?: Record<string, unknown>) {
  return new AppError(400, ErrorCode.VALIDATION_ERROR, message, details);
}
