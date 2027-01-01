/**
 * A small shop: pages that load their data from a JSON API, with a cart for each visitor.
 *
 *   node demo/shop/server.ts        then open http://localhost:4310
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';

export interface Product { id: number; name: string; price: number; stock: number }

export const PRODUCTS: Product[] = [
  { id: 1, name: 'Coffee mug', price: 12, stock: 20 },
  { id: 2, name: 'Notebook', price: 8, stock: 35 },
  { id: 3, name: 'Desk lamp', price: 40, stock: 0 },
];
const USER = { email: 'ann@shop.test', password: 'mug-lover', name: 'Ann' };

interface Visitor { cart: Map<number, number>; user: string | null; orders: { id: number; total: number; status: string }[] }

type Handler = (req: IncomingMessage, res: ServerResponse, url: URL) => boolean | Promise<boolean>;

const layout = (title: string, main: string, script = '') => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${title} · Mug &amp; Co</title>
<style>body{font:16px system-ui;max-width:46rem;margin:2rem auto;padding:0 1rem}nav a{margin-right:1rem}td,th{padding:.3rem 1rem .3rem 0;text-align:left}label{display:block;margin:.6rem 0}</style></head>
<body><nav aria-label="Main"><a href="/">Shop</a><a href="/cart">Cart</a><a href="/orders">Orders</a><a href="/login">Sign in</a></nav>
<main><h1>${title}</h1>${main}<p role="alert" id="problem"></p></main>
<script>
const problem = (text) => { document.getElementById('problem').textContent = text; };
const api = async (path, options) => {
  const response = await fetch(path, options);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error);
  return body;
};
const send = (path, data) => api(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
${script}</script></body></html>`;

const PAGES: Record<string, string> = {
  '/': layout('Shop', `
<label>Search <input type="search" id="search"></label>
<ul id="products" aria-label="Products"></ul><p role="status" id="note"></p>`, `
const list = document.getElementById('products');
async function load() {
  try {
    const { products } = await api('/api/products?q=' + encodeURIComponent(document.getElementById('search').value));
    list.replaceChildren(...products.map((product) => {
      const item = document.createElement('li');
      item.append(product.name + ' $' + product.price + ' ');
      const button = document.createElement('button');
      button.textContent = 'Add to cart';
      button.disabled = product.stock === 0;
      button.onclick = async () => {
        try { const cart = await send('/api/cart', { id: product.id }); document.getElementById('note').textContent = product.name + ' added. Items in cart: ' + cart.count; }
        catch { problem('The cart is not available.'); }
      };
      item.append(button);
      return item;
    }));
  } catch { problem('Products could not be loaded.'); }
}
document.getElementById('search').oninput = load;
load();`),
  '/cart': layout('Cart', `
<table><thead><tr><th>Product</th><th>Quantity</th><th>Price</th></tr></thead><tbody id="lines"></tbody></table>
<p>Total: <strong data-testid="total"></strong></p><button id="checkout" disabled>Check out</button>`, `
api('/api/cart').then((cart) => {
  document.getElementById('lines').replaceChildren(...cart.lines.map((line) => {
    const row = document.createElement('tr');
    row.append(...[line.name, line.quantity, '$' + line.price * line.quantity].map((text) => { const cell = document.createElement('td'); cell.textContent = text; return cell; }));
    return row;
  }));
  document.querySelector('[data-testid=total]').textContent = '$' + cart.total;
  document.getElementById('checkout').disabled = cart.count === 0;
}, () => problem('Your cart could not be loaded.'));
document.getElementById('checkout').onclick = () => { location.href = '/checkout'; };`),
  '/checkout': layout('Checkout', `
<form id="form"><label>Name <input name="name" required></label><label>E-mail <input name="email" type="email" required></label>
<label>Card number <input name="card" inputmode="numeric" required></label><button>Pay now</button></form><p role="status" id="note"></p>`, `
document.getElementById('form').onsubmit = async (event) => {
  event.preventDefault();
  problem('');
  try {
    const order = await send('/api/orders', Object.fromEntries(new FormData(event.target)));
    document.getElementById('note').textContent = 'Order ' + order.id + ' confirmed';
  } catch (error) { problem('Payment failed: ' + error.message); }
};`),
  '/orders': layout('Orders', '<ul id="orders" aria-label="Orders"></ul>', `
api('/api/orders').then(({ orders }) => {
  document.getElementById('orders').replaceChildren(...orders.map((order) => { const item = document.createElement('li'); item.textContent = 'Order ' + order.id + ': $' + order.total + ', ' + order.status; return item; }));
}, () => problem('Your orders could not be loaded.'));`),
  '/login': layout('Sign in', `
<form id="form"><label>E-mail <input name="email" type="email"></label><label>Password <input name="password" type="password"></label><button>Sign in</button></form>`, `
document.getElementById('form').onsubmit = async (event) => {
  event.preventDefault();
  try { await send('/api/login', Object.fromEntries(new FormData(event.target))); location.href = '/account'; }
  catch (error) { problem(error.message); }
};`),
  '/account': layout('Account', '<p id="hello"></p>', `
api('/api/me').then((me) => { document.getElementById('hello').textContent = 'Hello, ' + me.name; }, () => { location.href = '/login'; });`),
};

export function json(res: ServerResponse, status: number, body: unknown): true {
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  return true;
}

export function html(res: ServerResponse, status: number, body: string): true {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' }).end(body);
  return true;
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  let text = '';
  for await (const chunk of req) text += chunk;
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

/** The HTML of a page, before any script ran. */
export function pageHtml(path: string): string {
  return PAGES[path] ?? layout('Page not found', '');
}

/** `extra` sees every request first and returns true when it answered. */
export function createShop(extra: Handler = () => false): Server {
  const visitors = new Map<string, Visitor>();
  let nextVisitor = 1;
  let nextOrder = 1001;

  function visitorOf(req: IncomingMessage, res: ServerResponse): Visitor {
    const id = /(?:^|; )visitor=(\w+)/.exec(req.headers.cookie ?? '')?.[1] ?? `v${nextVisitor++}`;
    if (!visitors.has(id)) {
      visitors.set(id, { cart: new Map(), user: null, orders: [] });
      res.setHeader('set-cookie', `visitor=${id}; Path=/`);
    }
    return visitors.get(id)!;
  }

  function cartOf(visitor: Visitor) {
    const lines = [...visitor.cart].map(([id, quantity]) => ({ ...PRODUCTS.find((product) => product.id === id)!, quantity }));
    return {
      lines: lines.map(({ id, name, price, quantity }) => ({ id, name, price, quantity })),
      count: lines.reduce((sum, line) => sum + line.quantity, 0),
      total: lines.reduce((sum, line) => sum + line.quantity * line.price, 0),
    };
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<unknown> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (await extra(req, res, url)) return;
    const visitor = visitorOf(req, res);
    const route = `${req.method} ${url.pathname}`;
    if (route === 'GET /api/health') return json(res, 200, { ok: true });
    if (route === 'GET /api/products') {
      const query = (url.searchParams.get('q') ?? '').toLowerCase();
      return json(res, 200, { products: PRODUCTS.filter((product) => product.name.toLowerCase().includes(query)) });
    }
    if (route === 'GET /api/cart') return json(res, 200, cartOf(visitor));
    if (route === 'POST /api/cart') {
      const { id } = await readBody(req);
      const product = PRODUCTS.find((candidate) => candidate.id === id);
      if (!product) return json(res, 404, { error: 'No such product' });
      const quantity = (visitor.cart.get(product.id) ?? 0) + 1;
      if (quantity > product.stock) return json(res, 409, { error: 'Not in stock' });
      visitor.cart.set(product.id, quantity);
      return json(res, 200, cartOf(visitor));
    }
    if (route === 'GET /api/orders') return json(res, 200, { orders: visitor.orders });
    const order = /^GET \/api\/orders\/(\d+)$/.exec(route);
    if (order) {
      const found = visitor.orders.find((candidate) => candidate.id === Number(order[1]));
      return found ? json(res, 200, found) : json(res, 404, { error: 'No such order' });
    }
    if (route === 'POST /api/orders') {
      const { name, email, card } = await readBody(req);
      if (visitor.cart.size === 0) return json(res, 400, { error: 'Your cart is empty' });
      if (!name || !email || !/^\d{16}$/.test(String(card))) return json(res, 400, { error: 'Check your details' });
      const placed = { id: nextOrder++, total: cartOf(visitor).total, status: 'paid' };
      visitor.orders.push(placed);
      visitor.cart.clear();
      return json(res, 201, placed);
    }
    if (route === 'POST /api/login') {
      const { email, password } = await readBody(req);
      if (email !== USER.email || password !== USER.password) return json(res, 401, { error: 'Wrong e-mail or password' });
      visitor.user = USER.name;
      return json(res, 200, { name: USER.name });
    }
    if (route === 'GET /api/me') return visitor.user ? json(res, 200, { name: visitor.user }) : json(res, 401, { error: 'Not signed in' });
    return html(res, req.method === 'GET' && PAGES[url.pathname] ? 200 : 404, pageHtml(url.pathname));
  }

  return createServer((req, res) => {
    handle(req, res).catch(() => json(res, 500, { error: 'Unexpected error' }));
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 4310);
  createShop().listen(port, () => console.log(`Shop: http://localhost:${port}`));
}
