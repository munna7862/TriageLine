import { expect, test } from './fixtures.ts';

test('S15a the cart has a heading', async ({ page, shop }) => {
  await shop.fault('wrong-headings');
  await page.goto('/cart');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cart');
});

test('S15b the orders have a heading', async ({ page, shop }) => {
  await shop.fault('wrong-headings');
  await page.goto('/orders');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Orders');
});
