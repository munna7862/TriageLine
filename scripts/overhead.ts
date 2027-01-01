/**
 * How much time does Triageline add? Runs 100 short tests on the demo shop without Triageline and
 * with its fixture and reporter, in turn, and compares the time of each test and of the whole run.
 *
 *   npm run overhead
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { must } from './tools.ts';

const ROUNDS = 5;
/** Limit from docs/PLAN.md T3.5. */
const LIMIT_MS = 50;
const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
// Inside the repository, so that the tests find @playwright/test.
const DIR = join(REPO, 'test', '.tmp', 'overhead');
const PORT = '4330';

/** Ten tests of each kind. Nothing here waits for a retry, which would hide the difference. */
const KINDS: Record<string, string> = {
  'product list': "await page.goto('/'); await expect(page.getByRole('listitem')).toHaveCount(3);",
  search: "await page.goto('/'); await page.getByRole('searchbox').fill('note'); await expect(page.getByRole('listitem')).toHaveCount(1);",
  'add to cart': "await page.goto('/'); await page.getByRole('button').first().click(); await expect(page.getByRole('status')).toContainText('added');",
  'empty cart': "await page.goto('/cart'); await expect(page.getByTestId('total')).toHaveText('$0');",
  'sign in': "await page.goto('/login'); await page.getByLabel('E-mail').fill('x@shop.test'); await page.getByRole('button').click(); await expect(page.getByRole('alert')).not.toBeEmpty();",
  'three pages': "for (const path of ['/', '/cart', '/orders']) { await page.goto(path); await expect(page.getByRole('heading')).toBeVisible(); }",
  'page not found': "await page.goto('/nowhere'); await expect(page.getByRole('heading')).toHaveText('Page not found');",
  orders: "await page.goto('/orders'); await expect(page).toHaveTitle(/Orders/);",
  api: "expect((await page.request.get('/api/products')).status()).toBe(200);",
  '20 calls': "await page.goto('/'); await page.evaluate(async () => { for (let call = 0; call < 20; call += 1) await fetch('/api/products'); });",
};

interface Suite { suites?: Suite[]; specs?: { title: string; tests: { results: { duration: number }[] }[] }[] }
interface Measured { tests: Map<string, number>; total: number }

rmSync(DIR, { recursive: true, force: true });
mkdirSync(join(DIR, 'tests'), { recursive: true });
writeFileSync(join(DIR, 'package.json'), '{ "private": true, "type": "module" }');
writeFileSync(join(DIR, 'playwright.config.ts'), `const json = ['json', { outputFile: process.env.OVERHEAD_JSON }];
export default {
  testDir: 'tests', fullyParallel: true, workers: 2, use: { baseURL: 'http://localhost:${PORT}' },
  reporter: process.env.OVERHEAD_WITH ? [json, ['../../../dist/playwright/reporter.js']] : [json],
  webServer: { command: 'node ../../../demo/shop/server.ts', url: 'http://localhost:${PORT}/api/health', env: { PORT: '${PORT}' } },
};
`);
writeFileSync(join(DIR, 'tests', 'fixtures.ts'), `import * as plain from '@playwright/test';
import * as triageline from '../../../../dist/playwright/index.js';
export const { test, expect } = process.env.OVERHEAD_WITH ? triageline : plain;
`);
Object.entries(KINDS).forEach(([kind, body], index) => {
  writeFileSync(join(DIR, 'tests', `kind-${index}.spec.ts`), `import { expect, test } from './fixtures.ts';
for (let n = 1; n <= 10; n += 1) test(\`${kind} \${n}\`, async ({ page }) => { ${body} });
`);
});

const without: Measured[] = [];
const withIt: Measured[] = [];
await measure(false); // Warms up the browser files and the compiler cache.
for (let round = 0; round < ROUNDS; round += 1) {
  // The order changes, so that a machine that gets slower does not favour one side.
  for (const on of round % 2 ? [true, false] : [false, true]) (on ? withIt : without).push(await measure(on));
}
rmSync(DIR, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });

const titles = [...without[0]!.tests.keys()];
const typical = (runs: Measured[], title: string) => median(runs.map((run) => run.tests.get(title)!));
const perTest = median(titles.map((title) => typical(withIt, title) - typical(without, title)));
const mean = titles.reduce((sum, title) => sum + typical(withIt, title) - typical(without, title), 0) / titles.length;
const total = median(withIt.map((run) => run.total)) - median(without.map((run) => run.total));
console.log(`${titles.length} tests, ${ROUNDS} runs each way, 2 workers`);
console.log(`A test takes ${median(titles.map((title) => typical(without, title))).toFixed(0)} ms without Triageline. It adds ${perTest.toFixed(1)} ms (median), ${mean.toFixed(1)} ms (mean).`);
console.log(`The whole run takes ${(median(without.map((run) => run.total)) / 1000).toFixed(1)} s without Triageline. It adds ${(total / 1000).toFixed(2)} s.`);
for (const kind of Object.keys(KINDS)) {
  const own = titles.filter((title) => title.startsWith(kind));
  console.log(`  ${kind.padEnd(16)}${median(own.map((title) => typical(withIt, title) - typical(without, title))).toFixed(1).padStart(6)} ms`);
}
if (Math.max(perTest, mean) > LIMIT_MS) {
  console.log(`\nMore than ${LIMIT_MS} ms for each test.`);
  process.exitCode = 1;
}

async function measure(on: boolean): Promise<Measured> {
  const file = join(DIR, 'result.json');
  const cli = join(dirname(createRequire(import.meta.url).resolve('@playwright/test/package.json')), 'cli.js');
  const started = Date.now();
  await must(process.execPath, [cli, 'test'], { cwd: DIR, env: { OVERHEAD_JSON: file, OVERHEAD_WITH: on ? '1' : undefined, GITHUB_STEP_SUMMARY: undefined } });
  const total = Date.now() - started;
  const tests = new Map<string, number>();
  const visit = (suite: Suite): void => {
    for (const spec of suite.specs ?? []) tests.set(spec.title, spec.tests[0]!.results[0]!.duration);
    suite.suites?.forEach(visit);
  };
  visit(JSON.parse(readFileSync(file, 'utf8')) as Suite);
  return { tests, total };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}
