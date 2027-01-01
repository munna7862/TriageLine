/** The evidence fixture in the real test runner, with a real browser. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import type { RunFile } from '../src/types.ts';
import { configText, ES_MODULES, find, FIXTURE, Project } from './helpers/project.ts';

const SPEC = `import { test, expect } from ${JSON.stringify(FIXTURE)};
import { mergeTests, test as plain } from '@playwright/test';
const page500 = { status: 500, contentType: 'text/html', body: '<h1>Oops</h1><p>private body</p>' };
test.beforeEach(async ({}, info) => { info.annotations.push({ type: 'x' }); });

/** Opens a page that makes one call. */
async function open(page, answer, url = '/api/users/ann%40example.com/orders/12?token=private-query') {
  await page.route('**/*', (route) => route.request().url().includes('/api/') ? answer(route)
    : route.fulfill({ contentType: 'text/html', body: '<h1>Shop</h1>' }));
  await page.goto('http://shop.test/');
  await page.evaluate((u) => fetch(u, { method: 'POST', headers: { 'x-private': 'private-header' }, body: 'private-body' }).then((r) => r.text(), () => {}), url);
}
const status = (code) => (route) => route.fulfill({ status: code, body: 'private answer', headers: { 'x-private': 'private-header' } });

test('a 500', async ({ page }) => { await open(page, status(500)); expect(1).toBe(2); });
test('a dropped call', async ({ page }) => { await open(page, (route) => route.abort('failed'), '/api/cart'); expect(1).toBe(2); });
test('a 404', async ({ page }) => { await open(page, status(404), '/api/cart'); expect(1).toBe(2); });
test('no failed calls', async ({ page }) => { await open(page, status(200)); expect(1).toBe(2); });
test('a page with 500', async ({ page }) => { await page.route('**/*', (route) => route.fulfill(page500)); await page.goto('http://shop.test/a'); expect(1).toBe(2); });
test('many calls', async ({ page }) => {
  await open(page, status(500), '/api/first');
  await page.evaluate(async () => { for (let i = 0; i < 52; i++) await fetch('/api/n' + String.fromCharCode(97 + i % 26)); });
  expect(1).toBe(2);
});
test('passes', async ({ page }) => { await open(page, status(500)); });
test('fails as expected', async ({ page }) => { test.fail(); await open(page, status(500)); expect(1).toBe(2); });
test('times out', async ({ page }) => { test.setTimeout(2000); await open(page, status(500), '/api/cart'); await page.getByText('never').click(); });
test('api only', async ({ request }) => { expect(1).toBe(2); });
test('a renamed button', async ({ page }) => {
  await page.setContent('<h1>Till for typed-value</h1><h2>Till</h2><label>Name <input placeholder="n"></label><label>Card <input></label><button>Pay today</button>');
  await page.getByLabel('Name').fill('typed-value'); await page.getByLabel('Card').fill('typed-value');
  await page.getByRole('button', { name: 'Pay now' }).click({ timeout: 300 });
});
test('two pages', async ({ page, context }) => {
  await context.newPage(); await page.setContent('<h1>Till</h1><button>Pay today</button>');
  await page.getByRole('button', { name: 'Pay now' }).click({ timeout: 300 });
});
test('closed page', async ({ page }) => { await page.close(); expect(1).toBe(2); });
test('listener error', async ({ context }) => {
  context.emit('response', {}); context.emit('requestfailed', {});
});
const merged = mergeTests(plain.extend({ mine: async ({}, use) => { await use('mine'); } }), test);
merged('merged fixtures', async ({ page, mine }) => { await open(page, status(500), '/api/' + mine); expect(1).toBe(2); });
`;

/** Notes which tests opened a browser and which have the attachment. */
const SPY = `import { writeFileSync } from 'node:fs';
const seen = {}; const bodies = [];
export default class {
  onStepBegin(test, result, step) { if (/launch browser/i.test(step.title)) (seen[test.title] ??= {}).browser = true; }
  onTestEnd(test, result) { for (const a of result.attachments) if (a.name === 'triageline-evidence') bodies.push(String(a.body)); (seen[test.title] ??= {}).attached = result.attachments.some((a) => a.name === 'triageline-evidence'); }
  onEnd() { writeFileSync('spy.json', JSON.stringify(seen)); writeFileSync('evidence.txt', bodies.join('\\n')); }
  printsToStdio() { return false; } }\n`;

let project: Project;
let run: RunFile;
let spy: Record<string, { attached: boolean; browser?: boolean }>;

before(async () => {
  project = new Project('evidence', { ...ES_MODULES,
    'playwright.config.ts': configText('fullyParallel: true,').replace('workers: 1', 'workers: 3').replace('reporter: [', "reporter: [['./spy.js'], "),
    'spy.js': SPY,
    'tests/a.spec.ts': SPEC,
  });
  await project.playwright();
  run = project.run();
  spy = JSON.parse(readFileSync(project.path('spy.json'), 'utf8'));
});
after(() => project.remove());

const calls = (title: string) => find(run, title).failure?.calls;
const origin = 'http://shop.test';

test('a 500, a dropped call, a 404 and a page with 500 are recorded', () => {
  assert.deepEqual(calls('a 500'), [{ method: 'POST', origin, path: '/api/users/[email]/orders/:id', status: 500, failure: null }]);
  assert.deepEqual(calls('a dropped call'), [{ method: 'POST', origin, path: '/api/cart', status: null, failure: 'net::ERR_FAILED' }]);
  assert.deepEqual(calls('a 404'), [{ method: 'POST', origin, path: '/api/cart', status: 404, failure: null }]);
  assert.deepEqual(calls('a page with 500'), [{ method: 'GET', origin, path: '/a', status: 500, failure: null }]);
});

test('no failed calls gives an empty list, and no fixture gives null', () => {
  assert.deepEqual(calls('no failed calls'), []);
  assert.equal(calls('api only'), null);
});

test('the last 50 calls are kept and the rest is counted', () => {
  assert.equal(calls('many calls')?.length, 50);
  assert.equal(find(run, 'many calls').failure?.callsDropped, 3);
  assert.equal(calls('many calls')?.at(-1)?.path, '/api/nz');
});

test('it works after a test timeout and with mergeTests', () => {
  assert.equal(calls('times out')?.[0]?.status, 500);
  assert.equal(calls('merged fixtures')?.[0]?.path, '/api/mine');
});

test('only failed attempts have the attachment, and API tests open no browser', () => {
  assert.equal(spy['a 500']?.attached, true);
  assert.equal(spy['passes']?.attached, false);
  assert.equal(spy['fails as expected']?.attached, false);
  assert.equal(spy['api only']?.attached, false);
  assert.equal(spy['api only']?.browser, undefined);
  assert.ok(Object.values(spy).some((test) => test.browser), 'the spy sees browsers');
});

test('an error inside the listeners does not fail the test', () => {
  assert.equal(find(run, 'listener error').status, 'passed');
});

test('the page clue: a renamed button, two pages, a closed page and a test timeout', () => {
  const page = (title: string) => find(run, title).failure?.page;
  const near = { kind: 'similar', role: 'button', name: 'Pay today' };
  assert.deepEqual(page('a renamed button'), { path: null, heading: 'Till', near });
  assert.deepEqual(page('two pages'), { path: null, heading: null, near });
  assert.equal(page('closed page'), null);
  assert.deepEqual(page('times out'), { path: '/', heading: 'Shop', near: null });
  assert.equal(page('api only'), null);
});

test('typed text is stored nowhere: not in the results and not in the attachment', () => {
  for (const file of ['triageline-results/run.json', 'triageline-results/report.html', 'evidence.txt']) {
    const text = readFileSync(project.path(file), 'utf8');
    assert.ok(text.includes('Pay today'), file);
    assert.doesNotMatch(text, /typed-value/, file);
  }
});

test('pageClues: false and storeValues: false leave no clue', async () => {
  await Promise.all(['pageClues', 'storeValues'].map(async (option) => {
    const own = new Project('no-clue', { ...ES_MODULES,
      'playwright.config.ts': configText('', `{ ${option}: false }`),
      'tests/a.spec.ts': `import { test } from ${JSON.stringify(FIXTURE)};
test('a renamed button', async ({ page }) => { await page.setContent('<h1>Till</h1><button>Pay today</button>'); await page.getByRole('button', { name: 'Pay now' }).click({ timeout: 300 }); });\n`,
    });
    try {
      await own.playwright();
      assert.equal(find(own.run(), 'a renamed button').failure?.page, null);
      assert.equal(find(own.run(), 'a renamed button').failure?.calls?.length, 0, 'the fixture was used');
      for (const file of ['run.json', 'report.html']) assert.doesNotMatch(readFileSync(own.path(`triageline-results/${file}`), 'utf8'), /Pay today|Till/);
    } finally {
      own.remove();
    }
  }));
});

test('no query, header or body is stored', () => {
  assert.doesNotMatch(readFileSync(project.path('triageline-results/run.json'), 'utf8'), /private-|private answer|private body|example\.com/);
});
