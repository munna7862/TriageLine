import { expect, test } from './fixtures.ts';
import { CheckoutPage } from './pages/checkout-page.ts';

const CLOSED_PORT = 'http://localhost:45998';

test('S01a the cart shows its total', async ({ page, shop }) => {
  await shop.fault('cart-500');
  await page.goto('/cart');
  await expect(page.getByTestId('total')).toHaveText('$20');
});

test('S04 the cart page opens', async ({ page, shop }) => {
  await shop.fault('cart-page-500');
  await page.goto('/cart');
  await expect(page.getByRole('heading', { name: 'Cart' })).toBeVisible();
});

test('S05 the cart lists its products', async ({ page, shop }) => {
  await shop.fault('cart-503');
  await page.goto('/cart');
  await expect(page.getByRole('cell', { name: 'Coffee mug' })).toBeVisible();
});

test('S06 the cart can be checked out', async ({ page, shop }) => {
  await shop.fault('cart-dropped');
  await page.goto('/cart');
  await page.getByRole('button', { name: 'Check out' }).click();
});

test('S07 the stock page opens', async ({ page }) => {
  await page.goto(`${CLOSED_PORT}/stock`);
});

test('S08a paying from the cart', async ({ page }) => {
  const checkout = new CheckoutPage(page);
  await checkout.open();
  await checkout.pay();
});

test('S09 a product can be added', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('listitem')).toHaveCount(3);
  await page.getByRole('button', { name: 'Add to cart' }).click();
});

test('S10 the total has the right currency', async ({ page }) => {
  await page.goto('/cart');
  // @ts-expect-error This name does not exist: that is the seed.
  await expect(page.getByTestId('total')).toContainText(currency);
});

test('S13 an old order is not offered', async ({ page }) => {
  await page.goto('/orders');
  expect(await page.evaluate(() => fetch('/api/orders/1').then((response) => response.status))).toBe(404);
  await page.getByRole('link', { name: 'Order history' }).click();
});

test('S14 orders can be cancelled while they load', async ({ page, shop }) => {
  await page.goto('/orders');
  await shop.fault('slow-orders');
  await page.evaluate(async () => {
    const controller = new AbortController();
    const answer = fetch('/api/orders', { signal: controller.signal }).catch(() => {});
    setTimeout(() => controller.abort(), 100);
    await answer;
  });
  await page.getByRole('button', { name: 'Load again' }).click();
});

test('S20 the voucher button works', async ({ page }) => {
  test.setTimeout(6000);
  await page.goto('/cart');
  await page.getByRole('button', { name: 'Use voucher' }).click({ timeout: 0 });
});

test('S22 a mug can be added', async ({ page, shop }) => {
  await shop.fault('nothing-in-stock');
  await page.goto('/');
  await page.getByRole('listitem').filter({ hasText: 'Coffee mug' }).getByRole('button', { name: 'Add to cart' }).click();
});

test('S28 a returning customer can pay', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Pay now' }).click();
});

test('S31 a failed payment shows its error', async ({ page }) => {
  await page.goto('/cart');
  await expect(page.getByText('Payment failed with status code 500')).toBeVisible();
});
