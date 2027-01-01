/** The demo shop with faults. A test chooses one with the cookie `fault`. */
import type { ServerResponse } from 'node:http';
import { createShop, html, json, pageHtml, PRODUCTS } from '../../demo/shop/server.ts';

const CART = { lines: [{ id: 1, name: 'Coffee mug', price: 12, quantity: 1 }, { id: 2, name: 'Notebook', price: 8, quantity: 1 }], count: 2, total: 20 };
const BROKEN_PAGE = '<!doctype html><title>Error</title><h1>Something went wrong</h1>';

/** Fault → route → broken answer. */
const FAULTS: Record<string, Record<string, (res: ServerResponse) => unknown>> = {
  'cart-500': { 'GET /api/cart': (res) => json(res, 500, { error: 'Unexpected error' }) },
  'cart-503': { 'GET /api/cart': (res) => json(res, 503, { error: 'Try again later' }) },
  'cart-dropped': { 'GET /api/cart': (res) => res.socket?.destroy() },
  'cart-page-500': { 'GET /cart': (res) => html(res, 500, BROKEN_PAGE) },
  'cart-wrong-total': { 'GET /api/cart': (res) => json(res, 200, { ...CART, total: 0 }) },
  'cart-no-lines': { 'GET /api/cart': (res) => json(res, 200, { count: 2, total: 20 }) },
  'wrong-headings': {
    'GET /cart': (res) => html(res, 200, pageHtml('/cart').replace('<h1>Cart</h1>', '<h1>Basket</h1>')),
    'GET /orders': (res) => html(res, 200, pageHtml('/orders').replace('<h1>Orders</h1>', '<h1>History</h1>')),
  },
  'nothing-in-stock': { 'GET /api/products': (res) => json(res, 200, { products: PRODUCTS.map((product) => ({ ...product, stock: 0 })) }) },
  'no-voucher': { 'GET /api/voucher': (res) => json(res, 404, { error: 'Unknown voucher', help: 'After ECONNREFUSED or status code 503, try again later' }) },
  overlay: { 'GET /checkout': (res) => html(res, 200, pageHtml('/checkout').replace('</body>', '<div style="position:fixed;inset:0;background:#fff8"></div></body>')) },
  'pay-today': { 'GET /checkout': (res) => html(res, 200, pageHtml('/checkout').replace('Pay now', 'Pay today')) },
  'slow-orders': { 'GET /api/orders': () => { /* Never answers. */ } },
};

const port = Number(process.env.PORT ?? 4311);
createShop((req, res, url) => {
  const fault = /(?:^|; )fault=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];
  const answer = FAULTS[fault ?? '']?.[`${req.method} ${url.pathname}`];
  answer?.(res);
  return answer !== undefined;
}).listen(port, () => console.log(`Shop with faults: http://localhost:${port}`));
