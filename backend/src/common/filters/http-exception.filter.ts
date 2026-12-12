import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AppError } from '../errors/app-error.js';
import { mapPrismaError } from '../errors/prisma-errors.js';

export interface ErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
  requestId?: string;
}

const CODE_BY_STATUS: Record<number, string> = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  405: 'METHOD_NOT_ALLOWED',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
  422: 'UNPROCESSABLE_ENTITY',
  429: 'TOO_MANY_REQUESTS',
  503: 'SERVICE_UNAVAILABLE',
};

/**
 * Turns every error into the shape documented in docs/API_CONVENTIONS.md:
 *   { "error": { "code", "message", "details" }, "requestId" }
 * Unexpected errors are logged with their stack and answered with a generic 500.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<Response>();
    const requestId = req.requestId;

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      res
        .status(status)
        .json({ error: this.describe(exception, status), requestId } satisfies ErrorBody);
      return;
    }

    const known = mapPrismaError(exception);
    if (known) {
      const { status, code, message, details } = known;
      res.status(status).json({ error: { code, message, details }, requestId } satisfies ErrorBody);
      return;
    }

    this.logger.error(
      { requestId, method: req.method, path: req.originalUrl },
      exception instanceof Error ? exception.stack : String(exception),
    );
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      error: { code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' },
      requestId,
    } satisfies ErrorBody);
  }

  private describe(exception: HttpException, status: number): ErrorBody['error'] {
    if (exception instanceof AppError) {
      return { code: exception.code, message: exception.message, details: exception.details };
    }

    const body = exception.getResponse();
    const code = CODE_BY_STATUS[status] ?? `HTTP_${status}`;

    if (typeof body === 'string') {
      return { code, message: body };
    }

    const { message, issues, errors } = body as {
      message?: string | string[];
      issues?: unknown;
      errors?: unknown;
    };
    // Validation pipes put field problems in `issues` (Standard Schema) or `errors`.
    const details = issues ?? errors ?? (Array.isArray(message) ? message : undefined);
    const text = Array.isArray(message)
      ? 'Request validation failed'
      : (message ?? exception.message);

    return details === undefined ? { code, message: text } : { code, message: text, details };
  }
}
