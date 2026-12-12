import { defineConfig } from 'vitest/config';

// E2E tests boot the whole app: they need PostgreSQL and Redis running and a .env file
// (`docker compose up -d postgres redis` from the repository root).
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    setupFiles: ['dotenv/config', './test/setup-env.ts'],
    fileParallelism: false,
    hookTimeout: 30_000,
  },
});
