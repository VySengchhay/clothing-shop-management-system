import { formatPhone, normalizePhone } from './phone.js';

describe('normalizePhone', () => {
  it.each([
    ['012 345 678', '+85512345678'],
    ['012-345-678', '+85512345678'],
    ['(012) 345678', '+85512345678'],
    ['+855 12 345 678', '+85512345678'],
    ['85512345678', '+85512345678'],
    ['12345678', '+85512345678'],
    ['096 123 4567', '+855961234567'],
    ['+1 415 555 0100', '+14155550100'],
  ])('%s → %s', (input, expected) => expect(normalizePhone(input)).toBe(expected));

  it.each(['', 'abc', '012 345', '0123456789012', '+855 012 345 678', '+12'])(
    'rejects %s',
    (input) => expect(normalizePhone(input)).toBeNull(),
  );
});

describe('formatPhone', () => {
  it('formats Cambodian numbers the local way', () => {
    expect(formatPhone('+85512345678')).toBe('012 345 678');
    expect(formatPhone('+855961234567')).toBe('096 123 4567');
    expect(formatPhone('+14155550100')).toBe('+14155550100');
    expect(formatPhone(null)).toBeNull();
  });
});
