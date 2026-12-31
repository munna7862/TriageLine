import { expect, test } from './fixtures.ts';

const withFault = (name: string) => ({ headers: { cookie: `fault=${name}` } });

test('S02 the cart answers', async ({ request }) => {
  const response = await request.get('/api/cart', withFault('cart-500'));
  expect(response.status()).toBe(200);
});

test('S03 the cart is OK', async ({ request }) => {
  await expect(await request.get('/api/cart', withFault('cart-500'))).toBeOK();
});

test('S24 the cart is JSON', async ({ request }) => {
  const cart = await (await request.get('/cart', withFault('cart-page-500'))).json();
  expect(cart.count).toBe(2);
});

test('S25 the first line is a mug', async ({ request }) => {
  const cart = await (await request.get('/api/cart', withFault('cart-no-lines'))).json();
  expect(cart.lines[0].name).toBe('Coffee mug');
});

test('S26 the stock service answers', async () => {
  const response = await fetch('http://localhost:45998/api/stock');
  expect(response.ok).toBe(true);
});

test('S30 the voucher can be read', async ({ request }) => {
  await request.get('/api/voucher', { ...withFault('no-voucher'), failOnStatusCode: true });
});
