import { expect, test } from './fixtures.ts';
import { CartPage } from './pages/cart-page.ts';
import { ShopPage } from './pages/shop-page.ts';

test.describe('Cart', () => {
  test('two of the same product are both charged', async ({ page }) => {
    const shop = new ShopPage(page);
    const cart = new CartPage(page);
    await shop.open();
    await shop.add('Coffee mug');
    await expect(shop.note).toContainText('Items in cart: 1');
    await shop.add('Coffee mug');
    await expect(shop.note).toContainText('Items in cart: 2');
    await cart.open();
    await expect(cart.lines).toHaveText(['Coffee mug2$24']);
    await expect(cart.total).toHaveText('$24');
  });

  test('adding a product confirms it', async ({ page }) => {
    const shop = new ShopPage(page);
    await shop.open();
    await shop.add('Notebook');
    expect(await shop.note.textContent()).toBe('Notebook added. Items in cart: 1');
  });

  test('the first product can be added from the list', async ({ page }) => {
    const shop = new ShopPage(page);
    await shop.open();
    await expect(shop.products).toHaveCount(3);
    await page.getByRole('button', { name: 'Add to cart' }).click();
    await expect(shop.note).toContainText('Coffee mug added');
  });

  test('adding a product saves the cart', async ({ page }) => {
    const shop = new ShopPage(page);
    await shop.open();
    const saved = page.waitForResponse((response) => response.url().endsWith('/api/basket'), { timeout: 0 });
    await shop.add('Notebook');
    expect((await saved).status()).toBe(200);
  });

  test('an empty cart cannot be checked out', async ({ page }) => {
    const cart = new CartPage(page);
    await cart.open();
    await expect(cart.total).toHaveText('$0');
    await expect(cart.checkoutButton).toBeDisabled();
  });
});
