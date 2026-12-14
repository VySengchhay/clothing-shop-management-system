/**
 * Cheap prices for testing real Bakong payments.
 *
 *   npm run db:test-prices                      every product → $0.01 to $0.10
 *   npm run db:test-prices -- --restore <file>  put the saved prices back
 *
 * Before changing anything it saves every current price to
 * price-backups/prices-<date>.json (not committed), which --restore reads.
 * Size prices (e.g. 2XL costs more) become 1 cent above the product's price, at most $0.10.
 * Orders already placed keep the amounts they were placed with.
 */
import 'dotenv/config';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Redis } from 'ioredis';
import { createSeedClient } from './client.js';

interface Backup {
  savedAt: string;
  products: { id: string; basePrice: string }[];
  variants: { id: string; price: string | null }[];
}

const prisma = createSeedClient();
const cents = (n: number) => (n / 100).toFixed(2);

/** The store caches product lists: start fresh so the new prices show at once. */
async function clearStoreCache(): Promise<void> {
  if (!process.env.REDIS_URL) return;
  const redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1 });
  try {
    await redis.incr('cache:catalog:version');
  } catch {
    // not critical: the cache expires by itself
  } finally {
    redis.disconnect();
  }
}

async function makeCheap(): Promise<void> {
  const products = await prisma.product.findMany({
    select: { id: true, basePrice: true },
    orderBy: { createdAt: 'asc' },
  });
  const variants = await prisma.productVariant.findMany({
    select: { id: true, productId: true, price: true },
  });

  const backup: Backup = {
    savedAt: new Date().toISOString(),
    products: products.map((p) => ({ id: p.id, basePrice: p.basePrice.toString() })),
    variants: variants.map((v) => ({
      id: v.id,
      price: v.price?.toString() ?? null,
    })),
  };
  mkdirSync('price-backups', { recursive: true });
  const file = `price-backups/prices-${backup.savedAt.replace(/[:.]/g, '-')}.json`;
  writeFileSync(file, JSON.stringify(backup, null, 2));
  console.log(`Saved the current prices to ${file}`);

  // 1¢, 2¢ … 10¢, then again: a spread of prices, all between $0.01 and $0.10.
  const newPrice = new Map(products.map((p, i) => [p.id, (i % 10) + 1]));
  await prisma.$transaction([
    ...products.map((p) =>
      prisma.product.update({
        where: { id: p.id },
        data: { basePrice: cents(newPrice.get(p.id)!) },
      }),
    ),
    ...variants
      .filter((v) => v.price !== null)
      .map((v) =>
        prisma.productVariant.update({
          where: { id: v.id },
          data: { price: cents(Math.min(newPrice.get(v.productId)! + 1, 10)) },
        }),
      ),
  ]);
  console.log(`${products.length} products now cost $0.01 to $0.10.`);
}

async function restore(file: string): Promise<void> {
  const backup = JSON.parse(readFileSync(file, 'utf8')) as Backup;
  await prisma.$transaction([
    ...backup.products.map((p) =>
      prisma.product.updateMany({ where: { id: p.id }, data: { basePrice: p.basePrice } }),
    ),
    ...backup.variants.map((v) =>
      prisma.productVariant.updateMany({
        where: { id: v.id },
        data: { price: v.price },
      }),
    ),
  ]);
  console.log(
    `Put back the prices saved at ${backup.savedAt} (${backup.products.length} products).`,
  );
}

try {
  const at = process.argv.indexOf('--restore');
  if (at >= 0) {
    const file = process.argv[at + 1];
    if (!file)
      throw new Error(
        'Give the backup file: npm run db:test-prices -- --restore price-backups/<file>.json',
      );
    await restore(file);
  } else {
    await makeCheap();
  }
  await clearStoreCache();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
