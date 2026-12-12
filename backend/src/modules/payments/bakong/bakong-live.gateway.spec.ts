import { ConfigService } from '@nestjs/config';
import { BakongLiveGateway } from './bakong-live.gateway.js';

const PAID = {
  responseCode: 0,
  responseMessage: 'Getting transaction successfully.',
  errorCode: null,
  data: {
    hash: 'abc123',
    fromAccountId: 'customer@aclb',
    toAccountId: 'shop@aclb',
    currency: 'USD',
    amount: 20,
    createdDateMs: 1,
    acknowledgedDateMs: 2,
  },
};
const NOT_FOUND = {
  responseCode: 1,
  responseMessage: 'Transaction could not be found. Please check and try again.',
  errorCode: 1,
  data: null,
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function setup(env: Record<string, unknown> = {}) {
  const store = new Map<string, string>();
  const redis = {
    get: vi.fn(async (k: string) => store.get(k) ?? null),
    set: vi.fn(async (k: string, v: string) => {
      store.set(k, v);
      return 'OK';
    }),
  };
  const config = new ConfigService({
    BAKONG_API_URL: 'https://api-bakong.nbc.gov.kh',
    BAKONG_API_TOKEN: 'env-token',
    BAKONG_API_EMAIL: 'shop@example.com',
    ...env,
  });
  const gateway = new BakongLiveGateway(config as never, redis as never);
  return { gateway, store };
}

describe('BakongLiveGateway', () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('PAID when Bakong returns the transaction; sends md5 with the bearer token', async () => {
    fetchMock.mockResolvedValueOnce(json(200, PAID));
    const { gateway } = setup();
    const result = await gateway.checkByMd5('d41d8cd98f00b204e9800998ecf8427e');

    expect(result).toEqual({ status: 'PAID', transaction: PAID.data });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api-bakong.nbc.gov.kh/v1/check_transaction_by_md5');
    expect(init!.headers).toMatchObject({ Authorization: 'Bearer env-token' });
    expect(JSON.parse(init!.body as string)).toEqual({ md5: 'd41d8cd98f00b204e9800998ecf8427e' });
  });

  it('NOT_PAID when the transaction is not found', async () => {
    fetchMock.mockResolvedValueOnce(json(200, NOT_FOUND));
    expect(await setup().gateway.checkByMd5('x')).toEqual({ status: 'NOT_PAID' });
  });

  it('an expired token is renewed with the registered email, saved in Redis, and the check retried', async () => {
    fetchMock
      .mockResolvedValueOnce(json(401, { responseCode: 1 }))
      .mockResolvedValueOnce(json(200, { responseCode: 0, data: { token: 'fresh-token' } }))
      .mockResolvedValueOnce(json(200, PAID));
    const { gateway, store } = setup();

    expect((await gateway.checkByMd5('x')).status).toBe('PAID');
    expect(fetchMock.mock.calls[1]![0]).toBe('https://api-bakong.nbc.gov.kh/v1/renew_token');
    expect(JSON.parse(fetchMock.mock.calls[1]![1]!.body as string)).toEqual({
      email: 'shop@example.com',
    });
    expect(fetchMock.mock.calls[2]![1]!.headers).toMatchObject({
      Authorization: 'Bearer fresh-token',
    });
    expect(store.get('bakong:api-token')).toBe('fresh-token');

    // Next time the saved token is used directly.
    fetchMock.mockResolvedValueOnce(json(200, NOT_FOUND));
    await gateway.checkByMd5('y');
    expect(fetchMock.mock.calls[3]![1]!.headers).toMatchObject({
      Authorization: 'Bearer fresh-token',
    });
  });

  it('UNKNOWN (never "not paid") when Bakong cannot answer — nothing is changed', async () => {
    fetchMock.mockRejectedValueOnce(new Error('ECONNRESET'));
    expect((await setup().gateway.checkByMd5('x')).status).toBe('UNKNOWN');

    fetchMock.mockResolvedValueOnce(json(503, {}));
    expect((await setup().gateway.checkByMd5('x')).status).toBe('UNKNOWN');

    fetchMock.mockResolvedValueOnce(json(401, {}));
    const noEmail = setup({ BAKONG_API_EMAIL: undefined });
    expect((await noEmail.gateway.checkByMd5('x')).status).toBe('UNKNOWN');
  });

  it('UNKNOWN without any token', async () => {
    const { gateway } = setup({ BAKONG_API_TOKEN: undefined });
    expect(await gateway.checkByMd5('x')).toEqual({
      status: 'UNKNOWN',
      reason: 'no Bakong API token',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
