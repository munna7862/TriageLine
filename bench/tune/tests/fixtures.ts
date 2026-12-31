// The built package, as in a real project. A CommonJS test cannot load the TypeScript source.
import { test as base } from '../../../dist/playwright/index.js';

export { expect } from '../../../dist/playwright/index.js';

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
