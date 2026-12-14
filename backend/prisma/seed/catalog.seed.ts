import { Prisma, StockMovementType, type PrismaClient } from '../../src/generated/prisma/client.js';

interface CategorySeed {
  name: string;
  slug: string;
  children?: { name: string; slug: string }[];
}

interface ProductSeed {
  name: string;
  slug: string;
  category: string;
  description: string;
  basePrice: string;
  sizes: string[];
  colors: string[];
  stock: number;
  /** Optional price per size, e.g. bigger sizes cost more. */
  sizePrice?: Record<string, string>;
}

const CATEGORIES: CategorySeed[] = [
  {
    name: 'Men',
    slug: 'men',
    children: [
      { name: 'Men T-Shirts', slug: 'men-t-shirts' },
      { name: 'Men Shirts', slug: 'men-shirts' },
      { name: 'Men Jeans', slug: 'men-jeans' },
    ],
  },
  {
    name: 'Women',
    slug: 'women',
    children: [
      { name: 'Women Tops', slug: 'women-tops' },
      { name: 'Dresses', slug: 'dresses' },
      { name: 'Women Jeans', slug: 'women-jeans' },
    ],
  },
  { name: 'Kids', slug: 'kids' },
  { name: 'Jackets', slug: 'jackets' },
];

const PRODUCTS: ProductSeed[] = [
  {
    name: 'Essential Cotton T-Shirt',
    slug: 'essential-cotton-t-shirt',
    category: 'men-t-shirts',
    description: 'Soft 100% cotton crew-neck tee for everyday wear.',
    basePrice: '10.00',
    sizes: ['S', 'M', 'L', 'XL'],
    colors: ['Black', 'White', 'Navy'],
    stock: 20,
  },
  {
    name: 'Oxford Button-Down Shirt',
    slug: 'oxford-button-down-shirt',
    category: 'men-shirts',
    description: 'Classic oxford cloth shirt with a button-down collar.',
    basePrice: '24.00',
    sizes: ['M', 'L', 'XL'],
    colors: ['Light Blue', 'White'],
    stock: 12,
  },
  {
    name: 'Slim Fit Denim Jeans',
    slug: 'slim-fit-denim-jeans',
    category: 'men-jeans',
    description: 'Stretch denim with a modern slim fit.',
    basePrice: '32.00',
    sizes: ['30', '32', '34', '36'],
    colors: ['Indigo', 'Black'],
    stock: 8,
  },
  {
    name: 'Linen Blend Blouse',
    slug: 'linen-blend-blouse',
    category: 'women-tops',
    description: 'Breathable linen-blend blouse, perfect for hot days.',
    basePrice: '18.50',
    sizes: ['XS', 'S', 'M', 'L'],
    colors: ['Cream', 'Sage'],
    stock: 10,
  },
  {
    name: 'Floral Midi Dress',
    slug: 'floral-midi-dress',
    category: 'dresses',
    description: 'Lightweight midi dress with a floral print.',
    basePrice: '29.90',
    sizes: ['S', 'M', 'L'],
    colors: ['Rose', 'Blue'],
    stock: 6,
  },
  {
    name: 'Kids Graphic Tee',
    slug: 'kids-graphic-tee',
    category: 'kids',
    description: 'Fun printed tee in soft cotton.',
    basePrice: '7.50',
    sizes: ['4Y', '6Y', '8Y', '10Y'],
    colors: ['Yellow', 'Green'],
    stock: 15,
  },
  {
    name: 'Lightweight Bomber Jacket',
    slug: 'lightweight-bomber-jacket',
    category: 'jackets',
    description: 'Water-resistant bomber jacket for the rainy season.',
    basePrice: '45.00',
    sizes: ['M', 'L', 'XL', '2XL'],
    colors: ['Olive', 'Black'],
    stock: 4, // low stock on purpose, to see the warning
    sizePrice: { '2XL': '49.00' },
  },
];

function skuPart(value: string): string {
  return value
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 4);
}

function sku(productSlug: string, color: string, size: string): string {
  const base = productSlug
    .split('-')
    .map((word) => word[0]!.toUpperCase())
    .join('');
  return `${base}-${skuPart(color)}-${skuPart(size)}`;
}

export async function seedCatalog(prisma: PrismaClient): Promise<void> {
  const categoryIds = new Map<string, string>();

  for (const [index, category] of CATEGORIES.entries()) {
    const parent = await prisma.category.upsert({
      where: { slug: category.slug },
      update: {},
      create: { name: category.name, slug: category.slug, sortOrder: index },
    });
    categoryIds.set(parent.slug, parent.id);

    for (const [childIndex, child] of (category.children ?? []).entries()) {
      const created = await prisma.category.upsert({
        where: { slug: child.slug },
        update: {},
        create: { name: child.name, slug: child.slug, parentId: parent.id, sortOrder: childIndex },
      });
      categoryIds.set(created.slug, created.id);
    }
  }
  console.log(`  ✓ ${categoryIds.size} categories`);

  let createdProducts = 0;
  for (const seed of PRODUCTS) {
    const exists = await prisma.product.findUnique({ where: { slug: seed.slug } });
    if (exists) {
      continue; // never touch stock of a product that already exists
    }

    const categoryId = categoryIds.get(seed.category);
    if (!categoryId) {
      throw new Error(`Unknown category ${seed.category} for ${seed.slug}`);
    }

    await prisma.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          name: seed.name,
          slug: seed.slug,
          description: seed.description,
          categoryId,
          basePrice: new Prisma.Decimal(seed.basePrice),
        },
      });

      for (const color of seed.colors) {
        for (const size of seed.sizes) {
          const variant = await tx.productVariant.create({
            data: {
              productId: product.id,
              sku: sku(seed.slug, color, size),
              size,
              color,
              price: seed.sizePrice?.[size] ? new Prisma.Decimal(seed.sizePrice[size]) : null,
              stockQuantity: seed.stock,
            },
          });
          // Opening stock is recorded like any other stock-in, so history adds up.
          await tx.stockMovement.create({
            data: {
              variantId: variant.id,
              type: StockMovementType.IN,
              quantity: seed.stock,
              stockAfter: seed.stock,
              reason: 'Opening stock (seed)',
            },
          });
        }
      }
    });
    createdProducts++;
  }
  console.log(
    `  ✓ ${createdProducts} new products (${PRODUCTS.length - createdProducts} already existed)`,
  );
}
