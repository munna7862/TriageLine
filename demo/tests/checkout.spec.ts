import { expect, test } from './fixtures.ts';
import { ShopPage } from './pages/shop-page.ts';

test('a customer can pay', async ({ page }) => {
  const shop = new ShopPage(page);
  await test.step('fill the cart', async () => {
    await shop.open();
    await shop.add('Notebook');
    await expect(shop.note).toContainText('Items in cart: 1');
  });
  await test.step('pay', async () => {
    await page.goto('/cart');
    await page.getByRole('button', { name: 'Check out' }).click();
    await page.getByLabel('Name').fill('Ann');
    await page.getByLabel('E-mail').fill('ann@shop.test');
    await page.getByLabel('Card number').fill('4111111111111111');
    await page.getByRole('button', { name: 'Pay now' }).click();
  });
  await expect(page.getByRole('status')).toHaveText(/^Order \d+ confirmed$/);
  await page.goto('/orders');
  await expect(page.getByRole('list', { name: 'Orders' })).toContainText('$8, paid');
});

test('an empty cart cannot be paid', async ({ page }) => {
  await page.goto('/cart');
  await expect(page.getByTestId('total')).toHaveText('$0');
  await expect(page.getByRole('button', { name: 'Check out' })).toBeDisabled();
});

test('sign in greets the user, and a wrong password does not', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill('ann@shop.test');
  await page.getByLabel('Password').fill('wrong');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('Wrong e-mail or password');
  await page.getByLabel('Password').fill('mug-lover');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Hello, Ann')).toBeVisible();
});
