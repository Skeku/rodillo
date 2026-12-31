import { defineConfig } from 'vitest/config';
export default defineConfig({
  base: './',
  // One text of the repository is read from outside app/. With the module cache on, Vitest refuses it unless it is named here.
  server: { fs: { allow: ['.', '../docs/credits.md'] } },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  test: { include: ['tests/**/*.test.ts'] },
});
