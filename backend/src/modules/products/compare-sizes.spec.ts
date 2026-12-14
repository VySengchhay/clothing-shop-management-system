import { compareSizes } from './products.service.js';

describe('compareSizes', () => {
  it('puts sizes in the order shoppers expect', () => {
    expect(['XL', 'S', 'XXL', 'M', 'XS', 'L'].sort(compareSizes)).toEqual([
      'XS',
      'S',
      'M',
      'L',
      'XL',
      'XXL',
    ]);
    expect(['36', '28', '30', '24'].sort(compareSizes)).toEqual(['24', '28', '30', '36']);
    expect(['10Y', '4Y', '12Y', '6Y'].sort(compareSizes)).toEqual(['4Y', '6Y', '10Y', '12Y']);
    expect(['One size', '32', 'M'].sort(compareSizes)).toEqual(['M', '32', 'One size']);
  });
});
