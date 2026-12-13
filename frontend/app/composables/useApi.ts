import type { Page } from '~/types/api';

type Query = Record<string, string | number | boolean | undefined | null>;
interface Options {
  query?: Query;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

/**
 * The API client. Adds the access token, unwraps `{ data }`, turns errors into ApiError,
 * and when the token has expired refreshes it once and repeats the request.
 *
 *   const api = useApi();
 *   const product = await api.get<ProductDetail>(`/store/products/${slug}`);
 *   const { data, meta } = await api.page<ProductCard>('/store/products', { page: 2 });
 */
export function useApi() {
  const auth = useAuthStore();
  const config = useRuntimeConfig();
  const base = (import.meta.server && config.apiBaseServer) || config.public.apiBase;

  async function request<T>(
    method: string,
    path: string,
    options: Options = {},
    retry = true,
  ): Promise<T> {
    try {
      return await $fetch<T>(path, {
        baseURL: base,
        method: method as 'GET',
        query: options.query ? clean(options.query) : undefined,
        body: options.body as BodyInit | Record<string, unknown> | undefined,
        signal: options.signal,
        headers: {
          ...options.headers,
          ...(auth.accessToken ? { Authorization: `Bearer ${auth.accessToken}` } : {}),
        },
      });
    } catch (error) {
      const apiError = toApiError(error);
      if (
        retry &&
        apiError.status === 401 &&
        apiError.code === 'TOKEN_EXPIRED' &&
        (await auth.refresh())
      ) {
        return request<T>(method, path, options, false);
      }
      throw apiError;
    }
  }

  return {
    request,
    get: async <T>(path: string, query?: Query) =>
      (await request<{ data: T }>('GET', path, { query })).data,
    page: <T>(path: string, query?: Query) => request<Page<T>>('GET', path, { query }),
    post: async <T>(path: string, body?: unknown, options: Omit<Options, 'body'> = {}) =>
      (await request<{ data: T }>('POST', path, { ...options, body }))?.data,
    put: async <T>(path: string, body?: unknown) =>
      (await request<{ data: T }>('PUT', path, { body }))?.data,
    patch: async <T>(path: string, body?: unknown) =>
      (await request<{ data: T }>('PATCH', path, { body }))?.data,
    del: async (path: string) => {
      await request<unknown>('DELETE', path);
    },
  };
}

function clean(query: Query): Record<string, string | number | boolean> {
  return Object.fromEntries(
    Object.entries(query).filter(
      ([, value]) => value !== undefined && value !== null && value !== '',
    ),
  ) as Record<string, string | number | boolean>;
}
