/** Fixed set of failing tests. scripts/capture-samples.ts runs them and saves the raw error texts. */
import assert from 'node:assert';
import { createServer, type Server } from 'node:http';
import { expect, test, webkit } from '@playwright/test';

const PORT = 4555;
const BASE = `http://localhost:${PORT}`;
const CLOSED = 'http://localhost:4998';
let server: Server;

const PAGE = `<!doctype html><title>Shop</title><h1>Shop</h1>
<p data-testid="total">$0</p>
<button>Buy</button><button>Buy</button>
<button disabled>Go</button>
<div style="position:relative;width:200px;height:40px"><button style="width:200px;height:40px">Covered</button>
<div id="overlay" style="position:absolute;inset:0;background:#fff8"></div></div>
<input aria-label="Name" value="Ann">
<iframe srcdoc="<button>Inside</button>"></iframe>`;

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', BASE);
    if (url.pathname === '/api/cart') {
      const status = Number(url.searchParams.get('f') ?? 200);
      res.writeHead(status, { 'content-type': 'application/json', 'x-secret-header': 'header-secret' });
      res.end('{"error":"boom","token":"body-secret","card":"4111"}');
    } else if (url.pathname === '/api/html') {
      res.writeHead(500, { 'content-type': 'text/html' });
      res.end('<!DOCTYPE html><h1>body-secret</h1>');
    } else {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(PAGE);
    }
  });
  await new Promise<void>((done) => server.listen(PORT, done));
});
test.afterAll(() => { server.closeAllConnections(); server.close(); });

const quick = { timeout: 500 };

test.describe('page', () => {
  test.beforeEach(async ({ page }) => { await page.goto(BASE); });

  test('to-have-text', async ({ page }) => { await expect(page.getByTestId('total')).toHaveText('$20', quick); });
  test('not-to-have-text', async ({ page }) => { await expect(page.getByTestId('total')).not.toHaveText('$0', quick); });
  test('soft-to-have-text', async ({ page }) => { await expect.soft(page.getByTestId('total')).toHaveText('$20', quick); });
  test('to-contain-text', async ({ page }) => { await expect(page.getByTestId('total')).toContainText('20', quick); });
  test('to-have-text-missing', async ({ page }) => { await expect(page.getByTestId('gone')).toHaveText('$20', quick); });
  test('to-have-count', async ({ page }) => { await expect(page.getByRole('button', { name: 'Buy' })).toHaveCount(3, quick); });
  test('to-have-value', async ({ page }) => { await expect(page.getByLabel('Name')).toHaveValue('Bob', quick); });
  test('to-be-visible-missing', async ({ page }) => { await expect(page.getByRole('link', { name: 'Gone' })).toBeVisible(quick); });
  test('to-be-enabled', async ({ page }) => { await expect(page.getByRole('button', { name: 'Go' })).toBeEnabled(quick); });
  test('custom-message', async ({ page }) => { await expect(page.getByTestId('total'), 'cart total shows').toHaveText('$9', quick); });
  test('click-missing', async ({ page }) => { await page.getByRole('button', { name: 'Pay now' }).click(quick); });
  test('click-missing-chained', async ({ page }) => { await page.locator('#cart').getByRole('button', { name: 'Pay now' }).first().click(quick); });
  test('click-missing-in-frame', async ({ page }) => { await page.frameLocator('iframe').getByRole('button', { name: 'Pay now' }).click(quick); });
  test('fill-missing', async ({ page }) => { await page.getByLabel('Card').fill('4111', quick); });
  test('page-click-missing', async ({ page }) => { await page.click('#gone', quick); });
  test('wait-for-missing', async ({ page }) => { await page.locator('#gone').waitFor(quick); });
  test('click-test-timeout', async ({ page }) => { test.setTimeout(1500); await page.getByText('never').click(); });
  test('expect-test-timeout', async ({ page }) => { test.setTimeout(1500); await expect(page.getByText('never')).toBeVisible({ timeout: 9000 }); });
  test('click-strict', async ({ page }) => { await page.getByRole('button', { name: 'Buy' }).click(quick); });
  test('expect-strict', async ({ page }) => { await expect(page.getByRole('button', { name: 'Buy' })).toHaveText('Buy', quick); });
  test('click-disabled', async ({ page }) => { await page.getByRole('button', { name: 'Go' }).click(quick); });
  test('click-covered', async ({ page }) => { await page.getByRole('button', { name: 'Covered' }).click(quick); });
  test('to-have-url', async ({ page }) => { await expect(page).toHaveURL(/done/, quick); });
  test('to-have-title', async ({ page }) => { await expect(page).toHaveTitle('Done', quick); });
  test('wait-for-response', async ({ page }) => { await page.waitForResponse('**/never', quick); });
  test('wait-for-url', async ({ page }) => { await page.waitForURL('**/never', quick); });
  test('evaluate-error', async ({ page }) => { await page.evaluate(() => (globalThis as any).nothing.foo); });
  test('snapshot-missing', async ({ page }) => { await expect(page).toHaveScreenshot('missing.png', quick); });
  test('screenshot-differs', async ({ page }) => { await expect(page).toHaveScreenshot('differs.png', quick); });
});

test('goto-refused', async ({ page }) => { await page.goto(`${CLOSED}/?token=query-secret`); });
test('api-refused', async ({ request }) => { await request.get(`${CLOSED}/a`); });
test('api-to-be-ok', async ({ request }) => { await expect(await request.get(`${BASE}/api/cart?f=500`)).toBeOK(); });
test('api-to-be-ok-503', async ({ request }) => { await expect(await request.get(`${BASE}/api/cart?f=503`)).toBeOK(); });
test('api-to-be-200', async ({ request }) => { expect((await request.get(`${BASE}/api/cart?f=500`)).status()).toBe(200); });
test('api-fail-on-status', async ({ request }) => { await request.get(`${BASE}/api/cart?f=500`, { failOnStatusCode: true }); });
test('api-json-of-html', async ({ request }) => { await (await request.get(`${BASE}/api/html`)).json(); });
test('api-timeout', async ({ request }) => { await request.get(`${BASE}/`, { timeout: 1 }); });
test('fetch-refused', async () => { await fetch(`${CLOSED}/a`); });
test('to-be', () => { expect('Total: 20').toBe('Total: 25'); });
test('to-equal-diff', () => { expect({ a: 1, card: '4111' }).toEqual({ a: 1, card: '4222' }); });
test('to-be-truthy', () => { expect(false).toBeTruthy(); });
test('poll', async () => { await expect.poll(() => 1, quick).toBe(2); });
test('type-error', () => { const answer: any = {}; void answer.user.foo; });
test('reference-error', () => { (0, eval)('missingName + 1'); });
test('json-parse', () => { JSON.parse('{"token":"body-secret",\n bad}'); });
test('throw-error', () => { throw new Error('Order was not created\nsecond line'); });
test('throw-string', () => { throw 'plain string'; });
test('node-assert', () => { assert.strictEqual(1, 2); });
test('browser-missing', async () => { await webkit.launch(); });
test('test-timeout-only', async () => { test.setTimeout(400); await new Promise(() => {}); });

test.describe('hook timeout', () => {
  test.beforeEach(async ({ page }) => { test.setTimeout(1500); await page.goto(BASE); await page.getByText('never').click(); });
  test('before-each-timeout', () => {});
});
