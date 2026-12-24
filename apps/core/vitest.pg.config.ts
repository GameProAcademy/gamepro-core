import { defineConfig } from 'vitest/config';

/** Testes que precisam de um PostgreSQL de servidor (conexões, quedas, sono). `pnpm test:pg`. */
export default defineConfig({
  test: {
    include: ['test-pg/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
