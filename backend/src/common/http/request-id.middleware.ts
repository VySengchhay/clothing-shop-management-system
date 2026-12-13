import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { runWithRequestContext } from './request-context.js';

export const REQUEST_ID_HEADER = 'x-request-id';

const SAFE_ID = /^[\w.-]{1,128}$/;

declare module 'express-serve-static-core' {
  interface Request {
    /** Correlates logs and error responses for one request. */
    requestId?: string;
  }
}

/**
 * Runs before guards, so every response (including 401/403/429) carries an X-Request-Id.
 * An incoming id from the load balancer is reused only when it looks safe.
 */
export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header(REQUEST_ID_HEADER);
  const id = incoming && SAFE_ID.test(incoming) ? incoming : randomUUID();
  req.requestId = id;
  res.setHeader('X-Request-Id', id);
  runWithRequestContext(req, id, next);
}
