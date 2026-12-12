import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { map, type Observable } from 'rxjs';
import { Paginated } from '../http/paginated.js';

const RAW_RESPONSE = 'rawResponse';

/** Send the handler's return value as-is (health checks, redirects, files). */
export const RawResponse = () => SetMetadata(RAW_RESPONSE, true);

/**
 * Wraps successful responses: `{ data }`, or `{ data, meta }` for a Paginated result.
 * Errors are shaped by HttpExceptionFilter instead.
 */
@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const raw = this.reflector.getAllAndOverride<boolean>(RAW_RESPONSE, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (raw || context.getType() !== 'http') {
      return next.handle();
    }

    return next.handle().pipe(
      map((value: unknown) => {
        if (value instanceof Paginated) {
          return { data: value.items, meta: value.meta };
        }
        // 204 No Content handlers return undefined: keep the body empty.
        return value === undefined ? undefined : { data: value };
      }),
    );
  }
}
