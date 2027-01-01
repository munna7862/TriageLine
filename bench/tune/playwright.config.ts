import { defineConfig } from '@playwright/test';

// `bench/run.ts` runs parts of this set side by side.
const port = process.env.TUNE_PORT ?? '4311';

/** Every test fails on purpose, so only `npm run bench:tune` can say whether this run is right. */
export default defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  // Most tests only wait, so more workers than cores is fine.
  workers: 8,
  retries: 1,
  reporter: [['../../src/playwright/reporter.ts', { suite: 'tune' }]],
  expect: { timeout: 2000 },
  use: { baseURL: `http://localhost:${port}`, actionTimeout: 2000 },
  webServer: { command: 'node server.ts', url: `http://localhost:${port}/api/health`, env: { PORT: port } },
});
