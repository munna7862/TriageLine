import { expect, test } from './fixtures.ts';
import { ann } from './data/customers.ts';
import { LoginPage } from './pages/login-page.ts';

test.describe('Account', () => {
  test('signing in opens the account page', async ({ page }) => {
    await new LoginPage(page).signIn(ann.email, ann.password);
    await expect(page).toHaveURL('/account');
  });

  test('the account page greets the customer by name', async ({ page }) => {
    await new LoginPage(page).signIn('ann@shop.test', 'mug-lover');
    await expect(page).toHaveURL('/account');
    await expect(page.locator('#hello')).toHaveText('Hello, Ann');
  });

  test('older orders are on the archive page', async ({ page }) => {
    await page.goto('/orders/archive');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Order archive');
  });
});
