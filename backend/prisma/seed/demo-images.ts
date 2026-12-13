/**
 * Drawn product pictures for the demo catalogue: one per colour, the right garment shape in the
 * variant's colour, on the light grey of the store design. Rendered as SVG, then turned into the
 * same two WebP sizes as real uploads by the app's own image processor.
 */
type Shape = 'tee' | 'shirt' | 'top' | 'dress' | 'skirt' | 'trousers' | 'shorts' | 'jacket';

export const COLOR_HEX: Record<string, string> = {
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

/** Which drawing fits a product, from words in its name (and its category as a fallback). */
export function shapeFor(name: string, categorySlug: string): Shape {
  const n = name.toLowerCase();
  if (/dress/.test(n)) return 'dress';
  if (/skirt/.test(n)) return 'skirt';
  if (/shorts/.test(n)) return 'shorts';
  if (/jeans|pants|jogger|dungarees/.test(n)) return 'trousers';
  if (/jacket|sweatshirt|overshirt|bomber|puffer|windbreaker/.test(n)) return 'jacket';
  if (
    /tank|cami|halter|off-shoulder|square neck|tie-front|peplum|smocked|ruffle top|lace|wrap top|cropped|boat neck/.test(
      n,
    )
  )
    return 'top';
  if (/shirt|blouse|button/.test(n) && !/t-shirt|tee/.test(n)) return 'shirt';
  if (categorySlug === 'dresses') return 'dress';
  if (categorySlug.endsWith('jeans')) return 'trousers';
  if (categorySlug === 'jackets') return 'jacket';
  if (categorySlug === 'men-shirts') return 'shirt';
  if (categorySlug === 'women-tops') return 'top';
  return 'tee';
}

const BODY: Record<Shape, string> = {
  tee: 'M128 112 L170 96 Q200 122 230 96 L272 112 L334 172 L298 206 L272 182 L272 400 L128 400 L128 182 L102 206 L66 172 Z',
  shirt:
    'M142 104 L178 90 L200 118 L222 90 L258 104 L300 142 L320 356 L288 362 L272 194 L272 446 L128 446 L128 194 L112 362 L80 356 L100 142 Z',
  top: 'M152 96 L180 96 Q200 140 220 96 L248 96 Q254 150 282 172 L282 440 L118 440 L118 172 Q146 150 152 96 Z',
  dress: 'M170 84 L230 84 L226 168 Q264 224 304 456 L96 456 Q136 224 174 168 Z',
  skirt: 'M140 150 L260 150 L304 410 L96 410 Z',
  trousers: 'M132 80 L268 80 L286 452 L218 452 L200 196 L182 452 L114 452 Z',
  shorts: 'M126 150 L274 150 L292 340 L216 340 L200 246 L184 340 L108 340 Z',
  jacket:
    'M134 100 L174 86 L200 108 L226 86 L266 100 L312 142 L330 362 L294 368 L276 204 L276 440 L124 440 L124 204 L106 368 L70 362 L88 142 Z',
};

const DETAILS: Record<Shape, string> = {
  tee: 'M170 96 Q200 132 230 96 M102 206 L92 196 M298 206 L308 196',
  shirt:
    'M200 118 L200 446 M178 90 L190 132 L200 118 M222 90 L210 132 L200 118 M112 362 L114 342 M288 362 L286 342',
  top: 'M118 300 L282 300',
  dress: 'M174 168 L226 168 M178 84 L182 60 M222 84 L218 60',
  skirt: 'M140 172 L260 172 M168 172 L156 410 M200 172 L200 410 M232 172 L244 410',
  trousers:
    'M132 104 L268 104 M200 104 L200 196 M150 104 Q156 140 132 148 M250 104 Q244 140 268 148',
  shorts: 'M126 174 L274 174 M200 174 L200 246',
  jacket:
    'M200 108 L200 440 M124 412 L276 412 M106 346 L130 348 M294 346 L270 348 M174 86 L188 150 L200 108 M226 86 L212 150 L200 108',
};

/** Top and bottom of each drawing (to centre it), and how much to enlarge the small ones. */
const BOX: Record<Shape, { top: number; bottom: number; scale: number }> = {
  tee: { top: 96, bottom: 400, scale: 1 },
  shirt: { top: 90, bottom: 446, scale: 1 },
  top: { top: 96, bottom: 440, scale: 1 },
  dress: { top: 60, bottom: 456, scale: 0.98 },
  skirt: { top: 150, bottom: 410, scale: 1.2 },
  trousers: { top: 80, bottom: 452, scale: 1 },
  shorts: { top: 150, bottom: 340, scale: 1.45 },
  jacket: { top: 86, bottom: 440, scale: 1 },
};

const BUTTONS: Partial<Record<Shape, number[]>> = { shirt: [160, 210, 260, 310, 360, 410] };

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** Every garment is centred on this line. */
const CENTER_Y = 245;

/** 1200 × 1500 SVG (4:5, like real product photos). */
export function productSvg(shape: Shape, colorName: string): string {
  const fill = COLOR_HEX[colorName] ?? '#9a9a9a';
  const light = luminance(fill) > 0.6;
  const line = light ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.16)';
  const outline = light ? 'rgba(0,0,0,0.10)' : 'none';
  const box = BOX[shape];
  const middle = (box.top + box.bottom) / 2;
  const shadowY = CENTER_Y + (box.bottom - middle) * box.scale + 16;
  const buttons = (BUTTONS[shape] ?? [])
    .map((y) => `<circle cx="200" cy="${y}" r="3.2" fill="${line}"/>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1500" viewBox="0 0 400 500">
  <defs>
    <linearGradient id="shade" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity="0.10"/>
      <stop offset="1" stop-color="#000" stop-opacity="0.10"/>
    </linearGradient>
  </defs>
  <rect width="400" height="500" fill="#ececea"/>
  <ellipse cx="200" cy="${shadowY}" rx="${120 * box.scale}" ry="9" fill="#000" fill-opacity="0.06"/>
  <g transform="translate(200 ${CENTER_Y}) scale(${box.scale}) translate(-200 ${-middle})">
    <path d="${BODY[shape]}" fill="${fill}" stroke="${outline}" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="${BODY[shape]}" fill="url(#shade)"/>
    <path d="${DETAILS[shape]}" fill="none" stroke="${line}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    ${buttons}
  </g>
</svg>`;
}
