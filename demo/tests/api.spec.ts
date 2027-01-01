import { expect, test } from './fixtures.ts';

test('the API adds to the cart', async ({ request }) => {
  await expect(await request.post('/api/cart', { data: { id: 1 } })).toBeOK();
  const cart = await (await request.get('/api/cart')).json();
  expect(cart).toMatchObject({ count: 1, total: 12 });
});

test('the API refuses what it cannot sell', async ({ request }) => {
  expect((await request.post('/api/cart', { data: { id: 3 } })).status()).toBe(409);
  expect((await request.post('/api/cart', { data: { id: 99 } })).status()).toBe(404);
  expect((await request.get('/api/orders/5')).status()).toBe(404);
});
