const LETTER_SIZES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL'];

/** Same order as the API: XS < S < … < XL < 2XL; 24 < 26; 4Y < 6Y; anything else last. */
export function compareSizes(a: string, b: string): number {
  const rank = (size: string): [number, number, string] => {
    const letter = LETTER_SIZES.indexOf(size.toUpperCase());
    if (letter >= 0) return [0, letter, size];
    const number = /^(\d+(?:\.\d+)?)\s*([a-z]*)$/i.exec(size);
    if (number) return [number[2] ? 2 : 1, Number(number[1]), size];
    return [3, 0, size];
  };
  const [ga, na, sa] = rank(a);
  const [gb, nb, sb] = rank(b);
  return ga - gb || na - nb || sa.localeCompare(sb);
}
