import { AsyncLocalStorage } from 'node:async_hooks';
import type { Request } from 'express';

/** Who/where a request came from, readable anywhere while it is handled (logs, audit log). */
export interface RequestContext {
  requestId: string;
  readonly ip: string | undefined;
  readonly userAgent: string | undefined;
}

const storage = new AsyncLocalStorage<RequestContext>();

/** Runs the rest of the request inside its context (called by the request-id middleware). */
export function runWithRequestContext(req: Request, requestId: string, next: () => void): void {
  const context: RequestContext = {
    requestId,
    // Read lazily: req.ip depends on the "trust proxy" setting.
    get ip() {
      return req.ip;
    },
    get userAgent() {
      return req.header('user-agent');
    },
  };
  storage.run(context, next);
}

/** The current request, or undefined in background jobs and scripts. */
export function currentRequest(): RequestContext | undefined {
  return storage.getStore();
}
