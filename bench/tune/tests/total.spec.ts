/** One file and one locator, three different problems. */
import { expect, test } from './fixtures.ts';

test('S11 the total is the sum of the lines', async ({ page, shop }) => {
  await shop.fault('cart-wrong-total');
  await page.goto('/cart');
  await expect(page.getByTestId('total')).toHaveText('$20');
});

test('S12 a mug and a notebook cost $18', async ({ page, shop }) => {
  await shop.fillCart();
  await page.goto('/cart');
  await expect(page.getByTestId('total')).toHaveText('$18');
});

test('S16 the total is shown next to the button', async ({ page, shop }) => {
  await shop.fault('cart-wrong-total');
  await page.goto('/cart');
  await expect(page.getByTestId('total'), 'the total of a full cart').toHaveText('$20');
});
