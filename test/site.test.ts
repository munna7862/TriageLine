/** The published pages, opened from disk in a real browser (docs/PLAN.md 7.10). */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { type Browser, type BrowserContextOptions, chromium, type Page } from '@playwright/test';
import { analyse, DEFAULT_SETTINGS } from '../src/core/analyse.ts';
import type { KnownIssue } from '../src/core/known.ts';
import { buildSite } from '../src/page/site.ts';
import type { AnalysedRun, RunInfo, TestRecord } from '../src/types.ts';
import { attempt, call, record, runFile, TEXT } from './helpers/build.ts';
import { LOW_CONTRAST } from './helpers/contrast.ts';
import { ROOT } from './helpers/project.ts';

const EVIL = '<img src=x onerror=alert(1)>';
const LONG = 'a-very-long-name-without-any-space-'.repeat(8);
const issue: KnownIssue = { id: 'KI-1', title: `Voucher ${EVIL}`, url: 'https://x.test/1', file: 'quiet.spec.ts', testTitle: null, expires: '2027-12-31', match: { file: /quiet/ } };
const run = (suite: string, day: number, tests: TestRecord[], info: Partial<RunInfo> = {}): AnalysedRun => analyse(
  runFile(tests, {
    suite, branch: 'main', startedAt: new Date(Date.UTC(2027, 0, day, 2)).toISOString(), repository: 'o/r', sha: 'abcdef1234',
    ci: { runId: String(day), attempt: 1, runNumber: day, workflow: 'w', url: `https://github.com/o/r/actions/runs/${day}` }, ...info,
  }),
  { ...DEFAULT_SETTINGS, knownIssues: suite === 'ui' ? [issue] : [] },
);
const cart = () => record({ id: 'cart', title: 'cart', failure: attempt(TEXT.missing(), { calls: [call(500)] }) });
const quiet = () => record({ id: 'quiet', title: 'quiet', file: 'tests/quiet.spec.ts' });
const evil = (day: number) => record({ id: 'evil', title: EVIL + LONG, file: `${LONG}.ts`, ...(day % 2 ? { status: 'flaky' as const, failure: attempt(TEXT.value()), retryMs: 61_000 } : {}) });
const RUNS = [
  ...Array.from({ length: 6 }, (_, index) => run('ui', index + 1, [quiet(), evil(index + 1), index === 5 ? cart() : record({ id: 'cart', title: 'cart' })])),
  run('api', 6, [cart()]),
  run('missing', 6, [], { runnerStatus: 'missing', playwrightVersion: null, durationMs: 0 }),
  run(EVIL.replace(/[^\w]/g, ''), 7, [record({ status: 'not-run' })], { branch: EVIL }),
];

let dir = '';
let browser: Browser;
before(async () => {
  mkdirSync(join(ROOT, 'test', '.tmp'), { recursive: true });
  dir = mkdtempSync(join(ROOT, 'test', '.tmp', 'site-'));
  for (const [path, text] of buildSite(RUNS, '0.1.0')) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  browser = await chromium.launch();
});
after(async () => {
  await browser.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

async function open(path: string, options: BrowserContextOptions, body: (page: Page) => Promise<void>): Promise<void> {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('request', (request) => { if (!request.isNavigationRequest()) problems.push(`request ${request.url()}`); });
  page.on('console', (message) => problems.push(`console ${message.text()}`));
  page.on('dialog', (dialog) => { problems.push('dialog'); void dialog.dismiss(); });
  await page.goto(pathToFileURL(join(dir, path)).href);
  await body(page);
  assert.equal(await page.locator('img, [style], [onerror]').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
}

test('one page for every run and suite, and the home page', () => {
  const paths = [...buildSite(RUNS, '0.1.0').keys()];
  assert.equal(paths.length, 1 + 4 + RUNS.length);
  assert.ok(paths.includes('index.html') && paths.includes('suites/ui.html') && paths.includes('runs/ui/20270106T020000Z-6-1.html'));
  assert.deepEqual([...buildSite([...RUNS].reverse(), '0.1.0')].sort(), [...buildSite(RUNS, '0.1.0')].sort(), 'the order of the files does not matter');
});

test('home: shared groups first, then every suite with its latest result', () => open('index.html', {}, async (page) => {
  const headings = await page.getByRole('heading', { level: 2 }).allInnerTexts();
  assert.deepEqual(headings, ['In more than one suite', 'Suites']);
  const shared = page.getByRole('article').filter({ hasText: 'GET /api/cart answered 500' });
  assert.match(await shared.innerText(), /api[\s\S]*ui/);
  const row = (name: string) => page.getByRole('listitem').filter({ has: page.getByRole('link', { name, exact: true }) }).last();
  assert.match(await row('ui').innerText(), /Needs attention[\s\S]*3 tests: 2 passed, 1 failed, 0 flaky[\s\S]*2027-01-06 02:00 UTC/);
  assert.match(await row('missing').innerText(), /Incomplete[\s\S]*No results were produced/);
}));

test('the links lead from home to suite, run and group, and back', () => open('index.html', {}, async (page) => {
  await page.getByRole('article').getByRole('link', { name: 'ui' }).click();
  await page.waitForURL(/runs\/ui\/20270106T020000Z-6-1\.html#g-[0-9a-f]{10}$/);
  const group = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'GET /api/cart answered 500' }) });
  assert.match(await group.innerText(), /New: not seen in the last 5 complete runs/);
  await page.getByRole('link', { name: 'ui', exact: true }).click();
  await page.waitForURL(/suites\/ui\.html$/);
  await page.getByRole('link', { name: '2027-01-05 02:00 UTC' }).first().click();
  await page.waitForURL(/runs\/ui\/20270105T/);
  await page.getByRole('link', { name: 'All suites' }).click();
  await page.waitForURL(/index\.html$/);
}));

test('suite: pass rate, flaky tests, lost time, unseen known issues and the runs', () => open('suites/ui.html', {}, async (page) => {
  const text = await page.locator('main').innerText();
  assert.match(text, /Pass rate[\s\S]*67% in the latest complete run, 94% on average over 6 runs/);
  assert.match(text, /Tests that are sometimes flaky[\s\S]*Flaky in 3 of 6 runs \(50%\)[\s\S]*3 min 3 s of test time lost/);
  assert.match(text, /In the 7 days up to 2027-01-06, in 6 runs: retries used 3 min 3 s of test time: 3 min 3 s on flaky tests\./);
  assert.match(text, /Known issues not seen[\s\S]*KI-1: Voucher/);
  assert.equal(await page.getByRole('region', { name: 'Runs' }).getByRole('listitem').count(), 6);
  assert.match(await page.getByRole('img', { name: /Pass rate/ }).getAttribute('aria-label') ?? '', /from 100% on 2027-01-01 to 67% on 2027-01-06/);
}));

test('a suite without results has a page that says so', () => open('suites/missing.html', {}, async (page) => {
  const text = await page.locator('main').innerText();
  assert.match(text, /Incomplete[\s\S]*No results were produced/);
  assert.doesNotMatch(text, /NaN|undefined|null|Infinity/);
}));

test('nothing scrolls sideways at 360 px', async () => {
  for (const path of ['index.html', 'suites/ui.html', 'suites/imgsrcxonerroralert1.html', 'runs/ui/20270106T020000Z-6-1.html']) {
    await open(path, { viewport: { width: 360, height: 800 } }, async (page) => {
      assert.ok(await page.evaluate('document.documentElement.scrollWidth <= 360'), path);
    });
  }
});

test('every page is complete without JavaScript, and its text has enough contrast in both themes', async () => {
  for (const colorScheme of ['light', 'dark'] as const) {
    for (const path of ['index.html', 'suites/ui.html']) {
      await open(path, { colorScheme }, async (page) => assert.deepEqual(await page.evaluate(LOW_CONTRAST), [], `${path} ${colorScheme}`));
    }
  }
  await open('suites/ui.html', { javaScriptEnabled: false }, async (page) => assert.match(await page.locator('main').innerText(), /Runs/));
});
