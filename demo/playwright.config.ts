import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['../src/playwright/reporter.ts', { suite: 'demo' }]],
  use: { baseURL: 'http://localhost:4310' },
  webServer: { command: 'node shop/server.ts', url: 'http://localhost:4310/api/health', env: { PORT: '4310' } },
});
