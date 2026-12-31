import { defineConfig } from '@playwright/test';

/** Every test fails on purpose, so only `npm run bench:tune` can say whether this run is right. */
export default defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  // Most tests only wait, so more workers than cores is fine.
  workers: 8,
  retries: 1,
  reporter: [['../../src/playwright/reporter.ts', { suite: 'tune' }]],
  expect: { timeout: 2000 },
  use: { baseURL: 'http://localhost:4311', actionTimeout: 2000 },
  webServer: { command: 'node server.ts', url: 'http://localhost:4311/api/health', env: { PORT: '4311' } },
});
