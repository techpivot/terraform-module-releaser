import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: false,
    environment: 'node',
    coverage: {
      provider: 'v8',
      reporter: ['json-summary', 'text', 'lcov', 'cobertura'],
      include: ['src'],
      exclude: ['__tests__', '__mocks__', 'src/types'],
    },
    setupFiles: ['__tests__/_setup'],
    include: ['__tests__/**/*.test.ts'],
    // Two test files install terraform-docs for real. Windows does not replace a program while another test runs it.
    fileParallelism: process.platform !== 'win32',
    forceRerunTriggers: ['**/vitest.config.*/**', '**/__mocks__/**/*', '__tests__/_setup.ts'],
    alias: {
      '@/tests/': `${resolve(import.meta.dirname, '__tests__')}/`,
      '@/mocks/': `${resolve(import.meta.dirname, '__mocks__')}/`,
      '@/': `${resolve(import.meta.dirname, 'src')}/`,
    },
  },
});
