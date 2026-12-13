/**
 * npm run db:seed:demo
 *
 * Adds 100 demo products (on top of the normal seed: categories, first admin, 7 samples).
 * Refuses to run in production: demo products must never reach the real shop.
 */
import 'dotenv/config';
import { seedAdmin } from './admin.seed.js';
import { seedCatalog } from './catalog.seed.js';
import { createSeedClient } from './client.js';
import { seedDemoCatalog } from './demo-catalog.seed.js';

if (process.env.NODE_ENV === 'production') {
  console.error('db:seed:demo is for development and demos only — not run in production.');
  process.exit(1);
}

const prisma = createSeedClient();

try {
  console.log('Seeding demo data…');
  await seedAdmin(prisma);
  await seedCatalog(prisma); // categories (and the 7 samples) must exist first
  await seedDemoCatalog(prisma);
  console.log('Done.');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
