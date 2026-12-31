import { expect, test } from './fixtures.ts';
import { ShopPage } from './pages/shop-page.ts';

test('the shop lists its products', async ({ page }) => {
  const shop = new ShopPage(page);
  await shop.open();
  await expect(shop.products).toHaveCount(3);
  await expect(shop.products.first()).toContainText('Coffee mug $12');
});

test('search narrows the list', async ({ page }) => {
  const shop = new ShopPage(page);
  await shop.open();
  await shop.search('note');
  await expect(shop.products).toHaveText(['Notebook $8 Add to cart']);
});

test('a product without stock cannot be added', async ({ page }) => {
  const shop = new ShopPage(page);
  await shop.open();
  await expect(shop.products.filter({ hasText: 'Desk lamp' }).getByRole('button')).toBeDisabled();
});

test('the cart adds up', async ({ page }) => {
  const shop = new ShopPage(page);
  await shop.open();
  await shop.add('Coffee mug');
  await shop.add('Notebook');
  await expect(shop.note).toHaveText('Notebook added. Items in cart: 2');
  await page.goto('/cart');
  await expect(page.getByTestId('total')).toHaveText('$20');
});
