import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { ZodError } from 'zod';
import { createLogger, getRequestContext } from '@yc/observability';

/**
 * Standard error format (design Section 8.1):
 * { "error": { "code", "message", "details", "requestId" } }
 * Status codes: 400 validation, 401, 403, 404, 409 conflict/idempotency,
 * 422 business rule, 429, 500.
 */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  static badRequest(message: string, details?: Record<string, unknown>, code = 'VALIDATION_ERROR') {
    return new ApiError(400, code, message, details);
  }
  static unauthorized(message = 'Authentication required', code = 'UNAUTHORIZED') {
    return new ApiError(401, code, message);
  }
  static forbidden(message = 'You are not allowed to perform this action', code = 'FORBIDDEN') {
    return new ApiError(403, code, message);
  }
  static notFound(message = 'Not found', code = 'NOT_FOUND', details?: Record<string, unknown>) {
    return new ApiError(404, code, message, details);
  }
  static conflict(message: string, code = 'CONFLICT', details?: Record<string, unknown>) {
    return new ApiError(409, code, message, details);
  }
  static gone(message: string, code = 'GONE', details?: Record<string, unknown>) {
    return new ApiError(410, code, message, details);
  }
  static unprocessable(message: string, code = 'BUSINESS_RULE_VIOLATION', details?: Record<string, unknown>) {
    return new ApiError(422, code, message, details);
  }
  static tooMany(message = 'Too many requests', code = 'RATE_LIMITED') {
    return new ApiError(429, code, message);
  }
  static badGateway(message = 'Upstream provider unavailable', code = 'UPSTREAM_UNAVAILABLE') {
    return new ApiError(502, code, message);
  }
  static unavailable(message = 'Service unavailable', code = 'SERVICE_UNAVAILABLE') {
    return new ApiError(503, code, message);
  }
  static internal(message = 'Internal server error', code = 'INTERNAL_ERROR') {
    return new ApiError(500, code, message);
  }
}

export interface ErrorBody {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
    requestId?: string;
  };
}

const DEFAULT_CODES: Record<number, string> = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  405: 'METHOD_NOT_ALLOWED',
  409: 'CONFLICT',
  410: 'GONE',
  413: 'PAYLOAD_TOO_LARGE',
  422: 'BUSINESS_RULE_VIOLATION',
  429: 'RATE_LIMITED',
  500: 'INTERNAL_ERROR',
  502: 'UPSTREAM_UNAVAILABLE',
  503: 'SERVICE_UNAVAILABLE',
};

export function toErrorBody(err: unknown, requestId?: string): { status: number; body: ErrorBody } {
  if (err instanceof ApiError) {
    return {
      status: err.status,
      body: { error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}), requestId } },
    };
  }
  if (err instanceof ZodError) {
    const fields: Record<string, string[]> = {};
    for (const issue of err.issues) {
      const key = issue.path.join('.') || '_';
      (fields[key] ??= []).push(issue.message);
    }
    return {
      status: 400,
      body: { error: { code: 'VALIDATION_ERROR', message: 'Validation failed', details: { fields }, requestId } },
    };
  }
  // Prisma known errors (duck-typed so contracts has no Prisma dependency).
  const anyErr = err as any;
  if (anyErr && typeof anyErr.code === 'string' && /^P\d{4}$/.test(anyErr.code)) {
    if (anyErr.code === 'P2002') {
      return { status: 409, body: { error: { code: 'CONFLICT', message: 'Resource already exists', details: { target: anyErr.meta?.target }, requestId } } };
    }
    if (anyErr.code === 'P2025') {
      return { status: 404, body: { error: { code: 'NOT_FOUND', message: 'Resource not found', requestId } } };
    }
  }
  if (err instanceof HttpException) {
    const status = err.getStatus();
    const resp = err.getResponse() as any;
    const message =
      typeof resp === 'string' ? resp : Array.isArray(resp?.message) ? resp.message.join('; ') : resp?.message ?? err.message;
    const details = typeof resp === 'object' && resp && !Array.isArray(resp) ? { ...resp } : undefined;
    if (details) {
      delete details.message;
      delete details.statusCode;
      delete details.error;
    }
    return {
      status,
      body: {
        error: {
          code: (typeof resp === 'object' && resp?.code) || DEFAULT_CODES[status] || 'ERROR',
          message: String(message),
          ...(details && Object.keys(details).length ? { details } : {}),
          requestId,
        },
      },
    };
  }
  return {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    body: { error: { code: 'INTERNAL_ERROR', message: 'Internal server error', requestId } },
  };
}

const filterLogger = createLogger({ service: process.env.SERVICE_NAME ?? 'service', module: 'http-error' });

/** Global exception filter: every error leaves the service in the design error format. */
@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse();
    const req = ctx.getRequest();
    const requestId = req?.requestId ?? getRequestContext()?.requestId;
    const { status, body } = toErrorBody(exception, requestId);
    if (status >= 500) {
      filterLogger.error({ err: exception, path: req?.url }, 'Unhandled error');
    }
    if (res.headersSent) return;
    res.status(status).json(body);
  }
}
