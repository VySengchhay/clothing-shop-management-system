import { defineConfig } from 'vitest/config';

// Unit tests: *.spec.ts next to the code. No database needed.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['src/**/*.spec.ts', 'prisma/**/*.spec.ts'],
  },
});
