import { expect, test } from './fixtures.ts';
import { CartPage } from './pages/cart-page.ts';
import { CheckoutPage } from './pages/checkout-page.ts';
import { ShopPage } from './pages/shop-page.ts';

test.describe('Checkout', () => {
  test.beforeEach(async ({ page }) => {
    const shop = new ShopPage(page);
    await shop.open();
    await shop.add('Notebook');
    await expect(shop.note).toContainText('Items in cart: 1');
  });

  test('the cart leads to the checkout form', async ({ page }) => {
    const cart = new CartPage(page);
    await cart.open();
    await cart.checkoutButton.click();
    await expect(page).toHaveURL('/checkout');
  });

  test('a customer can pay by card', async ({ page }) => {
    const checkout = new CheckoutPage(page);
    await checkout.open();
    await checkout.pay('Ann Smith', 'ann@shop.test', '5555555555554444');
    await expect(checkout.confirmation).toHaveText(/^Order \d+ confirmed$/);
  });

  test('a customer named O\'Brien can pay', async ({ page }) => {
    const checkout = new CheckoutPage(page);
    await checkout.open();
    await checkout.pay("Maeve O'Brien", 'maeve@shop.test');
    await expect(checkout.confirmation).toHaveText(/^Order \d+ confirmed$/);
  });
});
