import { createPgAdapter } from '../../src/infra/prisma/pg-adapter.js';
import { PrismaClient } from '../../src/generated/prisma/client.js';

export function createSeedClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is not set');
  }
  return new PrismaClient({ adapter: createPgAdapter(connectionString) });
}
