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

/** Plain words for "already used" errors on products and sizes. */
export function duplicateMessage(err: ApiError): string {
  const field = String(err.details?.field ?? '');
  if (field.includes('size_color')) return 'This product already has that colour in that size.';
  if (field.includes('sku')) return 'Another item already uses this SKU.';
  if (field.includes('barcode')) return 'Another item already uses this barcode.';
  if (field.includes('slug')) return 'Another product already uses this web address.';
  if (field.includes('phone')) return 'Another customer already has this phone number.';
  return err.message;
}
