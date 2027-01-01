import { expect, test } from './fixtures.ts';
import { catalog } from './data/catalog.ts';
import { annsFirstOrder } from './data/customers.ts';

const carrierUrl = process.env.CARRIER_URL ?? 'http://localhost:4327';

test.describe('Shop API', () => {
  test('GET /api/products returns the catalog', async ({ request }) => {
    const { products } = await (await request.get('/api/products')).json();
    expect(products.map(({ name, price }: { name: string; price: number }) => ({ name, price }))).toEqual(catalog);
  });

  test('GET /api/cart totals the quantities', async ({ request }) => {
    await request.post('/api/cart', { data: { id: 2 } });
    await request.post('/api/cart', { data: { id: 2 } });
    await request.post('/api/cart', { data: { id: 2 } });
    const cart = await (await request.get('/api/cart')).json();
    expect(cart).toMatchObject({ count: 3, total: 24 });
  });

  test('POST /api/cart returns the new line', async ({ request }) => {
    const response = await request.post('/api/cart', { data: { id: 1 } });
    await expect(response).toBeOK();
    const cart = await response.json();
    expect(cart.items[0].quantity).toBe(1);
  });

  test('GET /api/orders/:id returns a past order', async ({ request }) => {
    await expect(await request.post('/api/login', { data: { email: 'ann@shop.test', password: 'mug-lover' } })).toBeOK();
    const { orders } = await (await request.get('/api/orders')).json();
    expect(orders).toHaveLength(1);
    const response = await request.get(`/api/orders/${annsFirstOrder.id}`);
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual(annsFirstOrder);
  });

  test('GET /api/orders/:id hides the orders of other customers', async ({ request, playwright, baseURL }) => {
    await request.post('/api/cart', { data: { id: 2 } });
    const placed = await request.post('/api/orders', { data: { name: 'Ann', email: 'ann@shop.test', card: '4111111111111111' } });
    expect(placed.status()).toBe(201);
    const { id } = await placed.json();
    const stranger = await playwright.request.newContext({ baseURL });
    const response = await stranger.get(`/api/orders/${id}`);
    expect(response.status()).toBe(404);
    await stranger.dispose();
  });
});

test.describe('Delivery API', () => {
  test('offers at least one delivery slot', async ({ request }) => {
    const response = await request.get('/api/delivery/slots');
    await expect(response).toBeOK();
    expect((await response.json()).slots.length).toBeGreaterThan(0);
  });

  test('lists the pick-up stores', async ({ request }) => {
    const { stores } = await (await request.get('/api/stores')).json();
    expect(stores).toContainEqual(expect.objectContaining({ city: 'Utrecht' }));
  });

  test('the carrier quotes a price for a parcel', async ({ request }) => {
    const response = await request.get(`${carrierUrl}/quotes?weight=500`);
    expect(await response.json()).toHaveProperty('price');
  });
});
