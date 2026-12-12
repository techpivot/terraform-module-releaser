import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

/**
 * End-to-end tests: each scenario runs the action in a throwaway repository of the sandbox organization, and checks what
 * it did on GitHub. Kept apart from `npm run test` because a scenario takes minutes and needs the sandbox's App
 * credentials. See docs/testing.md ("End-to-end tests").
 */
export default defineConfig({
  test: {
    globals: false,
    environment: 'node',
    include: ['__tests__/e2e/**/*.e2e.ts'],
    globalSetup: ['__tests__/e2e/harness/global-setup.ts'],
    // A scenario waits for several workflow runs, each about half a minute including the queue
    testTimeout: 15 * 60_000,
    hookTimeout: 5 * 60_000,
    // Every scenario has a repository of its own and mostly waits for GitHub, so they all run in parallel, also those in
    // one file. Up to 10 files x 2 scenarios: the 20 jobs that GitHub's Free plan runs at once for the sandbox organization
    maxWorkers: 10,
    maxConcurrency: 2,
    sequence: { concurrent: true },
    alias: {
      '@/tests/': `${resolve(import.meta.dirname, '__tests__')}/`,
      '@/mocks/': `${resolve(import.meta.dirname, '__mocks__')}/`,
      '@/': `${resolve(import.meta.dirname, 'src')}/`,
    },
  },
});
