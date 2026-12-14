/** Swatch colours for the colour names the shop uses (same as the product pictures). */
const SWATCH: Record<string, string> = {
  Black: '#232323',
  White: '#f7f6f2',
  Navy: '#25324d',
  Grey: '#8d9096',
  Olive: '#6b6a3f',
  Sand: '#d8c7a6',
  'Light Blue': '#a9c3df',
  Khaki: '#b7a77c',
  Indigo: '#33466e',
  'Light Wash': '#8fa9c8',
  Rose: '#d9a2a0',
  Sage: '#a8b99c',
  Butter: '#efd98f',
  Sky: '#9fc4e6',
  Blue: '#4f74b3',
  Cream: '#efe6d2',
  Green: '#4f7d5c',
  Ecru: '#e6dcc6',
  Yellow: '#efc742',
  Pink: '#eaa3bd',
  Red: '#c0413b',
  Stone: '#a8a294',
};

/** A colour name the shop has not mapped shows as neutral grey. */
export function swatch(color: string): string {
  return (
    SWATCH[color] ??
    SWATCH[Object.keys(SWATCH).find((k) => k.toLowerCase() === color.toLowerCase()) ?? ''] ??
    '#bdbdbd'
  );
}

/** Very light swatches need an outline to be seen on white. */
export function swatchNeedsOutline(color: string): boolean {
  const hex = swatch(color);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! > 215;
}
