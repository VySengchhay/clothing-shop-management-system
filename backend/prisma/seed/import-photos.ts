/**
 * Adds real products with their photos from a folder.
 *
 *   npm run db:import-photos -- seed-photos/men-t-shirts
 *
 * The folder holds products.json and one sub-folder of photos per product:
 *
 *   seed-photos/men-t-shirts/
 *     products.json
 *     01 Classic White Crew Tee/1.jpg 2.jpg …   (1.jpg becomes the main photo)
 *
 * products.json:
 *   { "category": "men-t-shirts", "skuPrefix": "MTP",
 *     "products": [{ "folder": "01 Classic White Crew Tee", "name": "Classic White Crew Tee",
 *                    "price": "12.50", "colors": ["White"], "sizes": ["S","M","L"],
 *                    "description": "…" }] }
 *
 * Photos are stored exactly like an upload in the staff area (same WebP sizes and keys).
 * Safe to run again: a product whose name already exists is left alone, except that one
 * without any photo gets them.
 */
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import { z } from 'zod';
import { slugify } from '../../src/common/slug.js';
import { normalizeSize } from '../../src/common/sizes.js';
import { validateEnv, type Env } from '../../src/config/env.schema.js';
import { Prisma, StockMovementType } from '../../src/generated/prisma/client.js';
import { productImageKeys } from '../../src/infra/storage/media-keys.js';
import { StorageService } from '../../src/infra/storage/storage.service.js';
import { processProductImage } from '../../src/modules/products/images/image-processor.js';
import { createSeedClient } from './client.js';

const MAX_PHOTOS = 8; // same limit as the staff area

const manifestSchema = z.object({
  category: z.string().min(1),
  skuPrefix: z
    .string()
    .regex(/^[A-Z0-9]{2,5}$/)
    .default('IMP'),
  products: z
    .array(
      z.object({
        folder: z.string().min(1),
        name: z.string().trim().min(2).max(100),
        price: z.string().regex(/^\d+(\.\d{1,2})?$/),
        colors: z.array(z.string().trim().min(1).max(30)).min(1),
        sizes: z.array(z.string().trim().min(1).max(10)).min(1),
        description: z.string().trim().max(5000).optional(),
        /** Units per size and colour; default 12. */
        stock: z.number().int().min(0).max(9999).optional(),
      }),
    )
    .min(1),
});

/** 1.jpg, 2.jpg … 10.jpg in number order (not 1, 10, 2); other image files after, by name. */
export function photoFiles(names: string[]): string[] {
  const images = names.filter((n) => /\.(jpe?g|png|webp)$/i.test(n) && !n.startsWith('.'));
  const num = (n: string) => {
    const m = /^(\d+)\./.exec(n);
    return m ? Number(m[1]) : Number.POSITIVE_INFINITY;
  };
  return images.sort((a, b) => num(a) - num(b) || a.localeCompare(b));
}

const skuPart = (value: string) =>
  value
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 4);

async function main(dir: string): Promise<void> {
  const manifest = manifestSchema.parse(
    JSON.parse(readFileSync(join(dir, 'products.json'), 'utf8')),
  );
  const env = validateEnv(process.env);
  const config = { get: (key: keyof Env) => env[key] } as unknown as ConfigService<Env, true>;
  const storage = new StorageService(config);
  if (!storage.enabled) throw new Error('File storage is not set up (S3_BUCKET).');

  const prisma = createSeedClient();
  try {
    const category = await prisma.category.findUnique({
      where: { slug: manifest.category },
      select: { id: true, name: true },
    });
    if (!category) throw new Error(`Category "${manifest.category}" does not exist.`);
    console.log(`Importing into ${category.name}`);

    for (const [index, item] of manifest.products.entries()) {
      const folder = join(dir, item.folder);
      if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) {
        console.log(`  ! ${item.name}: folder "${item.folder}" not found, skipped`);
        continue;
      }
      const files = photoFiles(readdirSync(folder)).slice(0, MAX_PHOTOS);
      const slug = slugify(item.name);

      let product = await prisma.product.findUnique({
        where: { slug },
        select: { id: true, _count: { select: { images: true } } },
      });
      if (product && product._count.images > 0) {
        console.log(`  - ${item.name}: already in the shop, left alone`);
        continue;
      }

      if (!product) {
        const code = `${manifest.skuPrefix}-${String(index + 1).padStart(3, '0')}`;
        const sizes = item.sizes.map(normalizeSize);
        const quantity = item.stock ?? 12;
        product = await prisma.$transaction(async (tx) => {
          const created = await tx.product.create({
            data: {
              name: item.name,
              slug,
              description: item.description,
              categoryId: category.id,
              basePrice: new Prisma.Decimal(item.price),
            },
            select: { id: true, _count: { select: { images: true } } },
          });
          for (const color of item.colors) {
            for (const size of sizes) {
              // A SKU can already be taken (e.g. by a product deleted earlier): add -2, -3 …
              const base = `${code}-${skuPart(color)}-${skuPart(size)}`;
              let sku = base;
              for (let n = 2; await tx.productVariant.findUnique({ where: { sku } }); n++) {
                sku = `${base}-${n}`;
              }
              const variant = await tx.productVariant.create({
                data: {
                  productId: created.id,
                  sku,
                  size,
                  color,
                  stockQuantity: quantity,
                },
              });
              if (quantity > 0) {
                // Opening stock is recorded like any stock-in, so the history adds up.
                await tx.stockMovement.create({
                  data: {
                    variantId: variant.id,
                    type: StockMovementType.IN,
                    quantity,
                    stockAfter: quantity,
                    reason: 'Opening stock (photo import)',
                  },
                });
              }
            }
          }
          return created;
        });
      }

      // Uploads happen outside any transaction (never wait on S3 inside one).
      const rows = [];
      for (const [i, file] of files.entries()) {
        const image = await processProductImage(readFileSync(join(folder, file)), file);
        const imageId = randomUUID();
        const keys = productImageKeys(product.id, imageId);
        await storage.put(keys.thumb, image.thumb, 'image/webp');
        await storage.put(keys.large, image.large, 'image/webp');
        rows.push({
          id: imageId,
          productId: product.id,
          keyThumb: keys.thumb,
          keyLarge: keys.large,
          alt: item.name.slice(0, 150),
          sortOrder: i,
          isPrimary: i === 0,
        });
      }
      if (rows.length) await prisma.productImage.createMany({ data: rows });
      console.log(
        `  ✓ ${item.name}: ${item.colors.join(', ')}, ${item.sizes.length} sizes, ${rows.length} photos`,
      );
    }
  } finally {
    await prisma.$disconnect();
  }

  // The store caches product lists: start fresh so the new products show at once.
  if (process.env.REDIS_URL) {
    const redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1 });
    await redis.incr('cache:catalog:version').catch(() => undefined);
    redis.disconnect();
  }
}

// Run only as a script (the unit test imports photoFiles).
if (process.argv[1]?.endsWith('import-photos.ts')) {
  const dir = process.argv[2];
  if (!dir) {
    console.error('Give the folder: npm run db:import-photos -- seed-photos/men-t-shirts');
    process.exit(1);
  }
  main(dir).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
