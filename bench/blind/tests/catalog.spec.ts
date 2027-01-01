import { expect, test } from './fixtures.ts';
import { catalog, giftIdea } from './data/catalog.ts';
import { ShopPage } from './pages/shop-page.ts';

test.describe('Catalog', () => {
  test('lists every product', async ({ page }) => {
    const shop = new ShopPage(page);
    await page.goto('/catalog');
    await expect(shop.products).toHaveCount(3);
  });

  test('shows the name and price of each product', async ({ page }) => {
    const shop = new ShopPage(page);
    await shop.open();
    for (const { name, price } of catalog) {
      await expect.soft(shop.product(name)).toContainText(`${name} $${price}`);
    }
  });

  test('search ignores letter case', async ({ page }) => {
    const shop = new ShopPage(page);
    await shop.open();
    await expect(shop.products).toHaveCount(3);
    await shop.search('NOTEBOOK');
    await expect(shop.products).toHaveText([/Notebook/]);
  });

  test('a sold-out product cannot be added', async ({ page }) => {
    const shop = new ShopPage(page);
    await shop.open();
    await expect(shop.product('Desk lamp').getByRole('button')).toBeDisabled();
  });

  test('a gift can be found and added', async ({ page }) => {
    const shop = new ShopPage(page);
    await shop.open();
    await shop.search(giftIdea);
    await shop.add(giftIdea);
    await expect(shop.note).toContainText(`${giftIdea} added`);
  });
});
