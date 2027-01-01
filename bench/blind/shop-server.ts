import type { IncomingMessage, ServerResponse } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { createShop, html, json, pageHtml } from '../../demo/shop/server.ts';

interface Line { price: number; quantity: number }
interface Order { id: number; total: number; status: string }

const catalogUrl = process.env.CATALOG_URL ?? 'http://localhost:4328';

const placedOrders = new Map<number, Order>();

/** What Ann bought before; only visitors who are signed in as Ann can read it. */
const pastOrders: Order[] = [{ id: 874, total: 20, status: 'paid' }];
const signedIn = new Set<string>();

function visitorId(cookie: unknown): string {
  return /(?:^|; )visitor=(\w+)/.exec(String(cookie ?? ''))?.[1] ?? '';
}

/** Reads the body and leaves it readable for the shop. */
async function peekBody(req: IncomingMessage): Promise<string> {
  let text = '';
  for await (const chunk of req) text += chunk;
  Object.defineProperty(req, Symbol.asyncIterator, { value: async function* () { yield text; } });
  return text;
}

/** Lets `change` edit the JSON that the shop is about to send. */
function onJson(res: ServerResponse, change: (body: any) => unknown): void {
  const end = res.end.bind(res) as (text: string) => ServerResponse;
  res.end = ((text: string) => end(JSON.stringify(change(JSON.parse(text))))) as typeof res.end;
}

const shop = createShop(async (req, res, url) => {
  const route = `${req.method} ${url.pathname}`;

  if (route === 'GET /api/delivery/slots') return json(res, 503, { error: 'Service Unavailable' });
  if (route === 'GET /api/stores') {
    return html(res, 502, '<html><head><title>502 Bad Gateway</title></head><body><center><h1>502 Bad Gateway</h1></center><hr><center>nginx</center></body></html>');
  }
  if (route === 'GET /orders/archive') {
    req.socket.destroy();
    return true;
  }

  if (route === 'GET /catalog') {
    return html(res, 200, pageHtml('/').replace("'/api/products?q='", `'${catalogUrl}/products?q='`));
  }

  if (route === 'GET /api/products') {
    const query = url.searchParams.get('q') ?? '';
    onJson(res, (body) => ({
      products: body.products
        .filter((product: { name: string }) => query === query.toLowerCase() || product.name.includes(query))
        .map(({ stock, ...product }: { stock: number }) => (stock > 0 ? { ...product, stock } : product)),
    }));
  }

  if (url.pathname === '/api/cart') {
    if (req.method === 'POST') await sleep(300);
    onJson(res, (body) => (body.lines ? { ...body, total: body.lines.reduce((sum: number, line: Line) => sum + line.price, 0) } : body));
  }

  if (route === 'POST /api/orders') {
    const body = await peekBody(req);
    if (body.includes("'")) return json(res, 500, { error: 'Unexpected error' });
    if (/"card":\s*"5/.test(body)) return json(res, 504, { error: 'Gateway Timeout' });
    onJson(res, (order) => {
      if (order.id) placedOrders.set(order.id, order);
      return order;
    });
  }

  const order = placedOrders.get(Number(/^GET \/api\/orders\/(\d+)$/.exec(route)?.[1]));
  if (order) return json(res, 200, order);

  if (route === 'POST /api/login') {
    onJson(res, (body) => {
      if (body.name) signedIn.add(visitorId(req.headers.cookie ?? res.getHeader('set-cookie')));
      return body;
    });
  }
  if (signedIn.has(visitorId(req.headers.cookie))) {
    const past = pastOrders.find(({ id }) => route === `GET /api/orders/${id}`);
    if (past) return json(res, 200, past);
    if (route === 'GET /api/orders') onJson(res, ({ orders }) => ({ orders: [...pastOrders, ...orders] }));
  }

  if (route === 'GET /api/me') onJson(res, ({ name, ...body }) => (name ? { ...body, fullName: name } : body));
  return false;
});

shop.listen(Number(process.env.PORT ?? 4320));
