import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import sharp from 'sharp';
import { validateEnv, type Env } from '../../src/config/env.schema.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { productImageKeys } from '../../src/infra/storage/media-keys.js';
import { StorageService } from '../../src/infra/storage/storage.service.js';
import { processProductImage } from '../../src/modules/products/images/image-processor.js';
import { productSvg, shapeFor } from './demo-images.js';

const MAX_PER_PRODUCT = 3;

/**
 * One drawn picture per colour (up to 3) for every product that has no pictures yet,
 * stored exactly like an upload from the admin: same WebP sizes, same keys, same rows.
 * Products that already have pictures (real photos!) are never touched.
 */
export async function seedDemoImages(prisma: PrismaClient): Promise<void> {
  const env = validateEnv(process.env);
  const config = { get: (key: keyof Env) => env[key] } as unknown as ConfigService<Env, true>;
  const storage = new StorageService(config);
  if (!storage.enabled) {
    console.log('  - product pictures skipped: file storage is not set up (S3_BUCKET)');
    return;
  }

  const products = await prisma.product.findMany({
    where: { deletedAt: null, images: { none: {} } },
    select: {
      id: true,
      name: true,
      category: { select: { slug: true } },
      variants: { select: { color: true }, orderBy: { createdAt: 'asc' } },
    },
    orderBy: { createdAt: 'asc' },
  });

  let pictures = 0;
  for (const product of products) {
    const colors = [...new Set(product.variants.map((v) => v.color))].slice(0, MAX_PER_PRODUCT);
    const shape = shapeFor(product.name, product.category.slug);
    const rows = [];
    for (const [index, color] of colors.entries()) {
      const png = await sharp(Buffer.from(productSvg(shape, color)))
        .png()
        .toBuffer();
      const image = await processProductImage(png, `${product.name}.png`);
      const imageId = randomUUID();
      const keys = productImageKeys(product.id, imageId);
      await storage.put(keys.thumb, image.thumb, 'image/webp');
      await storage.put(keys.large, image.large, 'image/webp');
      rows.push({
        id: imageId,
        productId: product.id,
        keyThumb: keys.thumb,
        keyLarge: keys.large,
        alt: `${product.name}, ${color}`.slice(0, 150),
        sortOrder: index,
        isPrimary: index === 0,
      });
    }
    await prisma.productImage.createMany({ data: rows });
    pictures += rows.length;
  }
  console.log(`  ✓ pictures: ${pictures} for ${products.length} products without pictures`);
}
