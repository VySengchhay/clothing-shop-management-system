import { ConsoleLogger, type LogLevel } from '@nestjs/common';
import { currentRequest } from '../http/request-context.js';

/** Google Cloud Logging reads the level from "severity" (Nest writes "level"). */
const SEVERITY: Record<LogLevel, string> = {
  verbose: 'DEBUG',
  debug: 'DEBUG',
  log: 'INFO',
  warn: 'WARNING',
  error: 'ERROR',
  fatal: 'CRITICAL',
};

/**
 * Nest's console logger, plus — in JSON mode — a `severity` for Cloud Logging and the
 * `requestId` of the request being handled, so one search shows everything about a request.
 */
export class AppLogger extends ConsoleLogger {
  protected override getJsonLogObject(
    message: unknown,
    options: Parameters<ConsoleLogger['getJsonLogObject']>[1],
  ) {
    const object = super.getJsonLogObject(message, options);
    const requestId = currentRequest()?.requestId;
    return {
      ...object,
      severity: SEVERITY[options.logLevel] ?? 'DEFAULT',
      ...(requestId && object.requestId === undefined ? { requestId } : {}),
    };
  }
}
