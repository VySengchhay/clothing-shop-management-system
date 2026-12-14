import { compareSizes, normalizeSize } from './sizes.js';

describe('sizes', () => {
  it('writes big sizes the Cambodian way: XXL → 2XL', () => {
    expect(normalizeSize(' xxl ')).toBe('2XL');
    expect(normalizeSize('XXXL')).toBe('3XL');
    expect(normalizeSize('2xl')).toBe('2XL');
    expect(normalizeSize('m')).toBe('M');
    expect(normalizeSize('one  size')).toBe('ONE SIZE');
  });

  it('puts sizes in the order shoppers expect', () => {
    expect(['2XL', 'XL', 'S', 'M', 'XS', 'L', '3XL'].sort(compareSizes)).toEqual([
      'XS',
      'S',
      'M',
      'L',
      'XL',
      '2XL',
      '3XL',
    ]);
    expect(['36', '28', '30', '24'].sort(compareSizes)).toEqual(['24', '28', '30', '36']);
    expect(['10Y', '4Y', '12Y', '6Y'].sort(compareSizes)).toEqual(['4Y', '6Y', '10Y', '12Y']);
    expect(['ONE SIZE', '32', 'M'].sort(compareSizes)).toEqual(['M', '32', 'ONE SIZE']);
  });
});
