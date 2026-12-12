import { crc16, generateKhqr } from './khqr.js';

/**
 * Produced by the official NBC SDK (npm "bakong-khqr" 1.0.20, generateIndividual, USD) with the
 * same inputs and a fixed clock. Our generator must match it byte for byte.
 */
const OFFICIAL_SDK_OUTPUT = [
  {
    account: 'vysengchhay@aclb',
    name: 'Clothing Shop',
    city: 'Phnom Penh',
    amount: '20.50',
    bill: 'ORD-20261213-0001',
    created: 1797100000000,
    expires: 1797100900000,
    qr: '00020101021229200016vysengchhay@aclb520459995303840540520.505802KH5913Clothing Shop6010Phnom Penh62480117ORD-20261213-00010313Clothing Shop0706Online993400131797100000000011317971009000006304A41B',
    md5: 'f6eb6b844551c830d28622d9ba93f79c',
  },
  {
    account: 'shop@abaa',
    name: 'Vysengchhay Shop',
    city: 'Phnom Penh',
    amount: '0.01',
    bill: 'ORD-20261213-0002',
    created: 1797100001000,
    expires: 1797100901000,
    qr: '00020101021229130009shop@abaa52045999530384054040.015802KH5916Vysengchhay Shop6010Phnom Penh62510117ORD-20261213-00020316Vysengchhay Shop0706Online993400131797100001000011317971009010006304DF9D',
    md5: '9dc0218d91567af354e48b2d8056c5af',
  },
  {
    account: 'a.b_c@wing',
    name: 'Shop',
    city: 'Siem Reap',
    amount: '1234.99',
    bill: 'ORD-20261214-0123',
    created: 1797100002000,
    expires: 1797100902000,
    qr: '00020101021229140010a.b_c@wing52045999530384054071234.995802KH5904Shop6009Siem Reap62390117ORD-20261214-01230304Shop0706Online993400131797100002000011317971009020006304B214',
    md5: '365fc77fd2c6ab562890dda8c7e67b07',
  },
  {
    account: 'test@bkrt',
    name: 'Clothing Shop',
    city: 'Phnom Penh',
    amount: '7',
    bill: 'ORD-20261231-9999',
    created: 1797100003000,
    expires: 1797100903000,
    qr: '00020101021229130009test@bkrt520459995303840540175802KH5913Clothing Shop6010Phnom Penh62480117ORD-20261231-99990313Clothing Shop0706Online9934001317971000030000113179710090300063041EA0',
    md5: '8c6c59df9fd0fa8a5d57ea831128dc8b',
  },
];

describe('generateKhqr', () => {
  it.each(OFFICIAL_SDK_OUTPUT)('matches the official SDK for $account $amount', (c) => {
    const result = generateKhqr({
      bakongAccountId: c.account,
      merchantName: c.name,
      merchantCity: c.city,
      amount: c.amount,
      billNumber: c.bill,
      storeLabel: c.name,
      terminalLabel: 'Online',
      createdAt: new Date(c.created),
      expiresAt: new Date(c.expires),
    });
    expect(result.qr).toBe(c.qr);
    expect(result.md5).toBe(c.md5);
  });

  const base = {
    bakongAccountId: 'shop@aclb',
    merchantName: 'Shop',
    merchantCity: 'Phnom Penh',
    amount: '10.00',
    billNumber: 'ORD-1',
    createdAt: new Date(1_797_100_000_000),
    expiresAt: new Date(1_797_100_900_000),
  };

  it('writes whole dollars without decimals and cents with two, like the SDK', () => {
    expect(generateKhqr({ ...base, amount: '7.00' }).qr).toContain('54017');
    expect(generateKhqr({ ...base, amount: '7.5' }).qr).toContain('54047.50');
  });

  it('refuses values the bank apps would reject', () => {
    expect(() => generateKhqr({ ...base, amount: '0' })).toThrow();
    expect(() => generateKhqr({ ...base, amount: '1.999' })).toThrow();
    expect(() => generateKhqr({ ...base, merchantName: 'A'.repeat(26) })).toThrow();
    expect(() => generateKhqr({ ...base, expiresAt: base.createdAt })).toThrow();
  });

  it('crc16 is CRC-16/CCITT-FALSE ("123456789" → 29B1)', () => {
    expect(crc16('123456789')).toBe('29B1');
  });
});
