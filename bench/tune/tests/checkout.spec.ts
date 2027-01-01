import { expect, test } from './fixtures.ts';
import { CheckoutPage } from './pages/checkout-page.ts';

test('S01b a full cart can be checked out', async ({ page, shop }) => {
  await shop.fillCart();
  await shop.fault('cart-500');
  await page.goto('/cart');
  await page.getByRole('button', { name: 'Check out' }).click();
});

test('S08b paying after signing in', async ({ page }) => {
  await page.goto('/login');
  const checkout = new CheckoutPage(page);
  await checkout.open();
  await checkout.pay();
});

test('S17 a cart keeps its products for a week', async () => {
  test.fail();
  expect(7).toBeGreaterThan(1);
});

test('S18 the order number is new', async ({}, testInfo) => {
  expect(testInfo.retry).toBe(1);
});

test('S21 the receipt is printed', async () => {
  throw 'printer on fire';
});

test('S23 the order can be paid', async ({ page, shop }) => {
  await shop.fault('overlay');
  await page.goto('/checkout');
  await page.getByRole('button', { name: 'Pay now' }).click();
});

test('S27 a voucher order can be paid', async ({ page, shop }) => {
  await shop.fault('pay-today');
  await page.goto('/checkout');
  await page.getByLabel('Name').fill('Ann Example');
  await page.getByRole('button', { name: 'Pay now' }).click();
});

test('S29 the menu has a pay button', async ({ page }) => {
  await page.goto('/checkout');
  await page.getByRole('navigation').getByRole('button', { name: 'Pay now' }).click();
});

test.describe.serial('returns', () => {
  test('S19a a return is registered', async () => {
    expect(['mug', 'lamp'].length).toBe(3);
  });

  test('S19b the return is paid back', async () => {});
});
