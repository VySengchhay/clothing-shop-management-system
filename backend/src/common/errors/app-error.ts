import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * Business-rule error with a stable machine-readable code, e.g.
 *   throw new AppError('INSUFFICIENT_STOCK', 'Only 3 left in stock', HttpStatus.CONFLICT, { available: 3 })
 * The frontend switches on `code`, never on `message`.
 */
export class AppError extends HttpException {
  constructor(
    readonly code: string,
    message: string,
    status: HttpStatus = HttpStatus.BAD_REQUEST,
    readonly details?: Record<string, unknown>,
  ) {
    super({ code, message, details }, status);
  }
}
