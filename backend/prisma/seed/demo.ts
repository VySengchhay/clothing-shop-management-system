/**
 * npm run db:seed:demo
 *
 * Demo data for presentations, on top of the normal seed (categories, first admin, 7 samples):
 * - 100 demo products with sizes, colours and stock
 * - a drawn picture per colour for every product without pictures (needs file storage)
 * - about a month of sales: counter and online orders, every status staff deal with
 * Safe to run again (each part only adds what is missing). Refused in production.
 */
import 'dotenv/config';
import { Redis } from 'ioredis';
import { seedAdmin } from './admin.seed.js';
import { seedCatalog } from './catalog.seed.js';
import { createSeedClient } from './client.js';
import { seedDemoCatalog } from './demo-catalog.seed.js';
import { seedDemoImages } from './demo-media.seed.js';
import { seedDemoSales } from './demo-sales.seed.js';

if (process.env.NODE_ENV === 'production') {
  console.error('db:seed:demo is for development and demos only — not run in production.');
  process.exit(1);
}

const prisma = createSeedClient();

/** The store caches product lists for 5 minutes: start fresh so the new data shows at once. */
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

try {
  console.log('Seeding demo data…');
  await seedAdmin(prisma);
  await seedCatalog(prisma); // categories (and the 7 samples) must exist first
  await seedDemoCatalog(prisma);
  await seedDemoImages(prisma);
  await seedDemoSales(prisma);
  await clearStoreCache();
  console.log('Done.');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
