/** An error answered by the API (or a network failure), in one shape for every page. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
    readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface ErrorBody {
  error?: { code?: string; message?: string; details?: Record<string, unknown> };
  requestId?: string;
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  const e = error as { statusCode?: number; status?: number; data?: ErrorBody };
  const status = e?.statusCode ?? e?.status ?? 0;
  const body = e?.data;
  if (!status) {
    return new ApiError(0, 'NETWORK', 'Cannot reach the shop right now. Check your connection.');
  }
  return new ApiError(
    status,
    body?.error?.code ?? 'ERROR',
    body?.error?.message ?? 'Something went wrong. Please try again.',
    body?.error?.details ?? {},
    body?.requestId,
  );
}
