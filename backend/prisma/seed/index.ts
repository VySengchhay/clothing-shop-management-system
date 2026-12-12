/**
 * npm run db:seed  (or: npx prisma db seed)
 *
 * Safe to run many times: it only creates what is missing.
 * - Always: the first admin (SUPER_ADMIN_EMAIL)
 * - Not in production (or when SEED_SAMPLE_DATA=false): sample categories and products
 */
import 'dotenv/config';
import { seedAdmin } from './admin.seed.js';
import { seedCatalog } from './catalog.seed.js';
import { createSeedClient } from './client.js';

const prisma = createSeedClient();

async function main(): Promise<void> {
  console.log('Seeding database…');
  await seedAdmin(prisma);

  const sampleData =
    process.env.SEED_SAMPLE_DATA !== undefined
      ? process.env.SEED_SAMPLE_DATA === 'true'
      : process.env.NODE_ENV !== 'production';

  if (sampleData) {
    await seedCatalog(prisma);
  } else {
    console.log('  - sample catalog skipped');
  }
  console.log('Done.');
}

try {
  await main();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
