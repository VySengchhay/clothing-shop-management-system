import { describe, expect, it } from 'vitest';
import { Prisma } from '../../generated/prisma/client.js';
import { activePercent, priceOf, salePrice } from './pricing.js';

const d = (v: string) => new Prisma.Decimal(v);
const now = new Date('2026-12-20T05:00:00Z');

describe('sale prices', () => {
  it('takes the percent off and rounds half up to the cent', () => {
    expect(salePrice(d('25.00'), 20).toFixed(2)).toBe('20.00');
    expect(salePrice(d('19.99'), 15).toFixed(2)).toBe('16.99'); // 16.9915
    expect(salePrice(d('0.05'), 30).toFixed(2)).toBe('0.04'); // 0.035
    expect(salePrice(d('12.50'), 0).toFixed(2)).toBe('12.50');
  });

  it('never goes below one cent', () => {
    expect(salePrice(d('0.01'), 50).toFixed(2)).toBe('0.01');
    expect(salePrice(d('0.02'), 90).toFixed(2)).toBe('0.01');
  });

  it('is only on between its dates', () => {
    const sale = {
      discountPercent: 20,
      discountStartsAt: new Date('2026-12-20T00:00:00Z'),
      discountEndsAt: new Date('2027-01-01T00:00:00Z'),
    };
    expect(activePercent(sale, now)).toBe(20);
    expect(activePercent(sale, new Date('2026-12-19T23:59:59Z'))).toBe(0);
    expect(activePercent(sale, new Date('2027-01-01T00:00:00Z'))).toBe(0);
    expect(
      activePercent({ discountPercent: 10, discountStartsAt: null, discountEndsAt: null }, now),
    ).toBe(10);
    expect(
      activePercent({ discountPercent: null, discountStartsAt: null, discountEndsAt: null }, now),
    ).toBe(0);
  });

  it('is not a discount when it does not lower the price', () => {
    const product = {
      basePrice: d('0.01'),
      discountPercent: 30,
      discountStartsAt: null,
      discountEndsAt: null,
    };
    expect(priceOf(null, product, now)).toMatchObject({ percent: 0 });
    expect(priceOf(null, product, now).price.toFixed(2)).toBe('0.01');
  });

  it('applies to a size with its own price', () => {
    const product = {
      basePrice: d('20.00'),
      discountPercent: 25,
      discountStartsAt: null,
      discountEndsAt: null,
    };
    expect(priceOf(d('24.00'), product, now)).toMatchObject({ percent: 25 });
    expect(priceOf(d('24.00'), product, now).price.toFixed(2)).toBe('18.00');
    expect(priceOf(null, product, now).listPrice.toFixed(2)).toBe('20.00');
  });
});
