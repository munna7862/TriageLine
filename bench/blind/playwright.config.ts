import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  timeout: 8_000,
  expect: { timeout: 1_500 },
  reporter: [['../../src/playwright/reporter.ts', { suite: 'blind' }]],
  use: { baseURL: 'http://localhost:4320', actionTimeout: 2_000, navigationTimeout: 4_000 },
  webServer: { command: 'node shop-server.ts', url: 'http://localhost:4320/api/health', env: { PORT: '4320' } },
});
