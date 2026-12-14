/**
 * 100 demo products for presentations: realistic names, prices, sizes, colours and stock.
 * Not part of the normal seed — run it on purpose:  npm run db:seed:demo
 *
 * Safe to run again: products that already exist (same slug) are left alone, so stock that
 * changed during a demo is never reset. Everything is generated from a fixed seed, so every
 * run (and every computer) gets the same catalogue.
 */
import { Prisma, StockMovementType, type PrismaClient } from '../../src/generated/prisma/client.js';
import { slugify } from '../../src/common/slug.js';

interface Family {
  category: string;
  /** Short code used in SKUs, e.g. MTS-014-BLAC-M */
  code: string;
  count: number;
  noun: string;
  styles: string[];
  materials: string[];
  sizes: string[];
  colors: string[];
  price: [number, number];
  describe: (style: string, material: string | null) => string;
}

/** " in soft cotton", or nothing when the style already says the fabric */
const inFabric = (material: string | null, adjective = '') =>
  material ? ` in ${adjective ? `${adjective} ` : ''}${material.toLowerCase()}` : '';

/** Descriptions start with a capital letter: "Corduroy jacket, good for the rainy season." */
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const FABRICS = [
  'Corduroy',
  'Denim',
  'Linen',
  'Satin',
  'Knit',
  'Flannel',
  'Chambray',
  'Seersucker',
  'Poplin',
  'Oxford',
  'Twill',
  'Nylon',
];

const ADULT = ['S', 'M', 'L', 'XL'];
const WOMEN = ['XS', 'S', 'M', 'L'];
const WAIST = ['28', '30', '32', '34', '36'];
const KIDS = ['4Y', '6Y', '8Y', '10Y', '12Y'];

const FAMILIES: Family[] = [
  {
    category: 'men-t-shirts',
    code: 'MTS',
    count: 14,
    noun: 'T-Shirt',
    styles: [
      'Crew Neck',
      'Pocket',
      'Heavyweight',
      'Striped',
      'V-Neck',
      'Oversized',
      'Henley',
      'Raglan',
      'Ringer',
      'Long Sleeve',
      'Boxy',
      'Washed',
      'Pique',
      'Slub',
    ],
    materials: ['Cotton', 'Organic Cotton', 'Cotton Jersey', 'Cotton Blend'],
    sizes: ADULT,
    colors: ['Black', 'White', 'Navy', 'Grey', 'Olive', 'Sand'],
    price: [6, 15],
    describe: (s, m) =>
      `${s.toLowerCase()} tee${inFabric(m, 'soft')}, cut for everyday wear in the heat.`,
  },
  {
    category: 'men-shirts',
    code: 'MSH',
    count: 12,
    noun: 'Shirt',
    styles: [
      'Oxford',
      'Poplin',
      'Linen',
      'Chambray',
      'Flannel Check',
      'Short Sleeve Resort',
      'Band Collar',
      'Twill Work',
      'Seersucker',
      'Corduroy',
      'Denim',
      'Striped Office',
    ],
    materials: ['Cotton', 'Linen', 'Cotton Linen'],
    sizes: ['M', 'L', 'XL', '2XL'],
    colors: ['White', 'Light Blue', 'Navy', 'Khaki', 'Black'],
    price: [15, 30],
    describe: (s, m) => `${s.toLowerCase()} shirt${inFabric(m)}, easy to dress up or down.`,
  },
  {
    category: 'men-jeans',
    code: 'MJN',
    count: 10,
    noun: 'Jeans',
    styles: [
      'Slim',
      'Straight',
      'Relaxed',
      'Tapered',
      'Carpenter',
      'Selvedge',
      'Stretch Skinny',
      'Loose',
      'Bootcut',
      'Rinse Wash',
    ],
    materials: ['Denim', 'Stretch Denim', 'Rigid Denim'],
    sizes: WAIST,
    colors: ['Indigo', 'Black', 'Light Wash', 'Grey'],
    price: [20, 40],
    describe: (s, m) => `${s.toLowerCase()} fit jeans${inFabric(m)}, five pockets.`,
  },
  {
    category: 'women-tops',
    code: 'WTP',
    count: 16,
    noun: 'Top',
    styles: [
      'Wrap',
      'Square Neck',
      'Puff Sleeve',
      'Ribbed Tank',
      'Peplum',
      'Cropped',
      'Smocked',
      'Off-Shoulder',
      'Tie-Front',
      'Lace Trim',
      'Button-Up',
      'Halter',
      'Ruffle',
      'Knit Polo',
      'Cami',
      'Boat Neck',
    ],
    materials: ['Cotton', 'Linen Blend', 'Viscose', 'Rib Knit', 'Chiffon'],
    sizes: WOMEN,
    colors: ['White', 'Black', 'Rose', 'Sage', 'Butter', 'Sky'],
    price: [9, 25],
    describe: (s, m) => `${s.toLowerCase()} top${inFabric(m, 'light')}.`,
  },
  {
    category: 'dresses',
    code: 'DRS',
    count: 16,
    noun: 'Dress',
    styles: [
      'Garden Floral',
      'Linen Shirt',
      'Slip',
      'Tiered Maxi',
      'Wrap',
      'Knit Mini',
      'Smocked Sundress',
      'Satin Midi',
      'Polka Dot',
      'Puff Sleeve Mini',
      'A-Line',
      'Shirred',
      'T-Shirt',
      'Pleated Midi',
      'Halter Maxi',
      'Gingham',
    ],
    materials: ['Viscose', 'Linen', 'Cotton', 'Satin', 'Crepe'],
    sizes: ['S', 'M', 'L'],
    colors: ['Rose', 'Blue', 'Black', 'Cream', 'Green'],
    price: [18, 45],
    describe: (s, m) => `${s.toLowerCase()} dress${inFabric(m)}, light and comfortable.`,
  },
  {
    category: 'women-jeans',
    code: 'WJN',
    count: 10,
    noun: 'Jeans',
    styles: [
      'High Rise Straight',
      'Mom',
      'Wide Leg',
      'Flare',
      'Skinny',
      'Barrel',
      'Cropped Kick',
      'Boyfriend',
      'Paperbag Waist',
      'Low Rise',
    ],
    materials: ['Denim', 'Stretch Denim', 'Organic Denim'],
    sizes: ['24', '26', '28', '30', '32'],
    colors: ['Indigo', 'Light Wash', 'Black', 'Ecru'],
    price: [20, 38],
    describe: (s, m) => `${s.toLowerCase()} jeans${inFabric(m)} that holds its shape.`,
  },
  {
    category: 'kids',
    code: 'KID',
    count: 12,
    noun: '',
    styles: [
      'Dino Graphic Tee',
      'Striped Polo',
      'Denim Shorts',
      'Jogger Pants',
      'Hooded Sweatshirt',
      'Party Dress',
      'Rainbow Tee',
      'Cargo Shorts',
      'Pajama Set',
      'Overall Dungarees',
      'School Shirt',
      'Ruffle Skirt',
    ],
    materials: ['Cotton', 'Cotton Jersey', 'Soft Denim'],
    sizes: KIDS,
    colors: ['Yellow', 'Blue', 'Pink', 'Green', 'Red'],
    price: [5, 15],
    describe: (s, m) => `Kids ${s.toLowerCase()}${inFabric(m)}, made for running around.`,
  },
  {
    category: 'jackets',
    code: 'JKT',
    count: 10,
    noun: 'Jacket',
    styles: [
      'Bomber',
      'Denim Trucker',
      'Rain',
      'Puffer',
      'Overshirt',
      'Coach',
      'Windbreaker',
      'Utility',
      'Varsity',
      'Corduroy',
    ],
    materials: ['Nylon', 'Denim', 'Cotton Twill', 'Recycled Polyester'],
    sizes: ['M', 'L', 'XL', '2XL'],
    colors: ['Black', 'Olive', 'Navy', 'Stone'],
    price: [25, 65],
    describe: (s, m) => `${s.toLowerCase()} jacket${inFabric(m)}, good for the rainy season.`,
  },
];

/** Small deterministic random generator (mulberry32): same catalogue on every run. */
export function random(seed: number): () => number {
  let state = seed;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const skuPart = (value: string) =>
  value
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 4);

/** Shop-style prices: $6.00, $12.50, $24.90 … */
function shopPrice(rand: () => number, [min, max]: [number, number]): string {
  const whole = Math.floor(min + rand() * (max - min + 1));
  const cents = [0, 0, 0.5, 0.9][Math.floor(rand() * 4)]!;
  return (whole + cents).toFixed(2);
}

/** Most sizes well stocked; some low, a few sold out — so the stock warnings show in a demo. */
function stockFor(rand: () => number): number {
  const r = rand();
  if (r < 0.06) return 0;
  if (r < 0.2) return 1 + Math.floor(rand() * 4); // 1–4: below the low-stock level (5)
  return 6 + Math.floor(rand() * 25);
}

function pick<T>(rand: () => number, list: T[], count: number): T[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy.slice(0, count);
}

export async function seedDemoCatalog(prisma: PrismaClient): Promise<void> {
  const rand = random(20261213);
  const categories = await prisma.category.findMany({ select: { id: true, slug: true } });
  const categoryIds = new Map(categories.map((c) => [c.slug, c.id]));

  let created = 0;
  let skipped = 0;
  let variants = 0;

  for (const family of FAMILIES) {
    const categoryId = categoryIds.get(family.category);
    if (!categoryId)
      throw new Error(`Category "${family.category}" is missing: run npm run db:seed first`);

    for (let i = 0; i < family.count; i++) {
      const style = family.styles[i]!;
      // A style that already names its fabric ("Corduroy", "Denim Trucker", "Linen Shirt")
      // keeps it, so a description never says "corduroy jacket in denim".
      const named = FABRICS.find((fabric) => style.toLowerCase().includes(fabric.toLowerCase()));
      const material = named ? null : family.materials[i % family.materials.length]!;
      const name = family.noun ? `${style} ${family.noun}` : `Kids ${style}`;
      const slug = slugify(name);
      const code = `${family.code}-${String(i + 1).padStart(3, '0')}`;

      // Consume the random numbers even when skipping, so the rest of the catalogue stays the same.
      const basePrice = shopPrice(rand, family.price);
      const colors = pick(rand, family.colors, 2 + Math.floor(rand() * 2));
      const sizes = family.sizes;
      const stock = colors.flatMap(() => sizes.map(() => stockFor(rand)));
      // A few products are drafts (not shown in the store) to demo the admin filter.
      const isActive = !(family.code === 'DRS' && i === 15) && !(family.code === 'MTS' && i === 13);
      // The biggest size of some products costs a little more.
      const bigSizeExtra = rand() < 0.3;

      if (await prisma.product.findUnique({ where: { slug }, select: { id: true } })) {
        skipped++;
        continue;
      }

      await prisma.$transaction(async (tx) => {
        const product = await tx.product.create({
          data: {
            name,
            slug,
            description: sentence(family.describe(style, material)),
            categoryId,
            basePrice: new Prisma.Decimal(basePrice),
            isActive,
          },
        });

        let k = 0;
        for (const color of colors) {
          for (const size of sizes) {
            const quantity = stock[k++]!;
            const isBiggest = size === sizes[sizes.length - 1];
            const variant = await tx.productVariant.create({
              data: {
                productId: product.id,
                sku: `${code}-${skuPart(color)}-${skuPart(size)}`,
                size,
                color,
                price: bigSizeExtra && isBiggest ? new Prisma.Decimal(basePrice).plus(2) : null,
                stockQuantity: quantity,
              },
            });
            variants++;
            if (quantity > 0) {
              // Opening stock is recorded like any other stock-in, so history adds up.
              await tx.stockMovement.create({
                data: {
                  variantId: variant.id,
                  type: StockMovementType.IN,
                  quantity,
                  stockAfter: quantity,
                  reason: 'Opening stock (demo data)',
                },
              });
            }
          }
        }
      });
      created++;
    }
  }

  const total = FAMILIES.reduce((sum, f) => sum + f.count, 0);
  console.log(
    `  ✓ demo catalogue: ${created} new products (${variants} sizes/colours), ${skipped} of ${total} already existed`,
  );
}
