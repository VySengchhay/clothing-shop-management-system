import { safeReturnTo } from './return-to.js';

describe('safeReturnTo', () => {
  it.each(['/', '/checkout', '/admin/orders?status=PAID', '/products/tee#reviews'])(
    'keeps the local path %s',
    (path) => expect(safeReturnTo(path)).toBe(path),
  );

  it.each([
    'https://evil.com',
    '//evil.com',
    '/\\evil.com',
    'javascript:alert(1)',
    'checkout',
    '/ok\nSet-Cookie: x=1',
    undefined,
    42,
    '/' + 'a'.repeat(400),
  ])('replaces %s with /', (value) => expect(safeReturnTo(value)).toBe('/'));
});
