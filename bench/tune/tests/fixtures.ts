import { test as base } from '../../../src/playwright/index.ts';

export { expect } from '../../../src/playwright/index.ts';

interface Shop {
  /** Switches a fault of bench/tune/server.ts on, for this test only. */
  fault(name: string): Promise<void>;
  /** A coffee mug and a notebook: $20. */
  fillCart(): Promise<void>;
}

export const test = base.extend<{ shop: Shop }>({
  shop: async ({ context, baseURL }, use) => {
    await use({
      fault: (value) => context.addCookies([{ name: 'fault', value, url: baseURL }]),
      fillCart: async () => {
        for (const id of [1, 2]) await context.request.post('/api/cart', { data: { id } });
      },
    });
  },
});
