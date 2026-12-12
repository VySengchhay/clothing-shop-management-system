import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed/index.ts',
  },
  datasource: {
    // Read directly (not env()) so `prisma generate` also works without a database, e.g. in a Docker build.
    url: process.env.DATABASE_URL ?? '',
  },
});
