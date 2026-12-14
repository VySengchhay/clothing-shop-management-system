/**
 * Clothing sizes, the way shops in Cambodia write them: XS, S, M, L, XL, 2XL, 3XL…
 * "XXL" / "xxl" typed by staff is stored as "2XL", so one product never has both.
 */

const ALIASES: Record<string, string> = {
  XXL: '2XL',
  XXXL: '3XL',
  XXXXL: '4XL',
  XXXXXL: '5XL',
};

/** " xxl " → "2XL", "m" → "M", "one size" → "ONE SIZE". */
export function normalizeSize(raw: string): string {
  const value = raw.trim().replace(/\s+/g, ' ').toUpperCase();
  return ALIASES[value] ?? value;
}

const LETTER_SIZES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL'];

/** XS < S < M < L < XL < 2XL; 24 < 26 < 28; 4Y < 6Y < 10Y; anything else alphabetically, last. */
export function compareSizes(a: string, b: string): number {
  const rank = (size: string): [number, number, string] => {
    const letter = LETTER_SIZES.indexOf(normalizeSize(size));
    if (letter >= 0) return [0, letter, size];
    const number = /^(\d+(?:\.\d+)?)\s*([a-z]*)$/i.exec(size);
    if (number) return [number[2] ? 2 : 1, Number(number[1]), size];
    return [3, 0, size];
  };
  const [ga, na, sa] = rank(a);
  const [gb, nb, sb] = rank(b);
  return ga - gb || na - nb || sa.localeCompare(sb);
}
