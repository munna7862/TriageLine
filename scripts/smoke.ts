/**
 * Installs the packed package in new projects, as a user would, and checks what it finds there.
 *
 *   npm run smoke
 *
 * ES modules and CommonJS, each with Playwright 1.56.0 and the newest version.
 * With "-- --no-install" it uses the browsers that are already there.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { analyse as Analyse } from '../src/core/analyse.ts';
import type { RunFile } from '../src/types.ts';
import { must, npm, run } from './tools.ts';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const own = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')) as { version: string; devDependencies: Record<string, string> };

/** Five failures in two files: the groups below, and one test that passes. */
const EXPECTED = [
  'environment api-no-response: orders load',
  'product api-5xx: cart loads, checkout loads',
  'test-code undefined-name: a voucher is used',
  'unknown element-missing: an order can be sent',
];
const FILES: Record<string, string> = {
  'playwright.config.ts': `import { defineConfig } from '@playwright/test';
export default defineConfig({ testDir: 'tests', retries: 0, expect: { timeout: 1000 }, use: { actionTimeout: 1000 }, reporter: [['list'], ['triageline/reporter', { suite: 'smoke' }]] });
`,
  // Nothing listens anywhere: the page and its API are made up in the browser.
  'tests/fixtures.ts': `import { mergeTests, test as base, type Page } from '@playwright/test';
import { expect, test as triageline } from 'triageline/playwright';
const own = base.extend<{ openShop: (answer: 200 | 500 | 'dropped') => Promise<void> }>({
  openShop: async ({ page }: { page: Page }, use) => {
    await use(async (answer) => {
      await page.route('http://shop.test/', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Shop</h1><p role="status"></p><script>fetch("/api/items").then((r) => { document.querySelector("p").textContent = r.ok ? "Ready" : "Problem"; }, () => { document.querySelector("p").textContent = "Problem"; });</script>' }));
      await page.route('http://shop.test/api/items', (route) => (answer === 'dropped' ? route.abort('connectionrefused') : route.fulfill({ status: answer, json: {} })));
      await page.goto('http://shop.test/');
    });
  },
});
export const test = mergeTests(own, triageline);
export { expect };
`,
  'tests/cart.spec.ts': `import { expect, test } from './fixtures';
test('cart loads', async ({ page, openShop }) => { await openShop(500); await expect(page.getByRole('status')).toHaveText('Ready'); });
test('orders load', async ({ page, openShop }) => { await openShop('dropped'); await expect(page.getByRole('status')).toHaveText('Ready'); });
test('the shop opens', async ({ page, openShop }) => { await openShop(200); await expect(page.getByRole('status')).toHaveText('Ready'); });
`,
  'tests/checkout.spec.ts': `import { expect, test } from './fixtures';
test('checkout loads', async ({ page, openShop }) => { await openShop(500); await expect(page.getByRole('status')).toHaveText('Ready'); });
test('an order can be sent', async ({ page, openShop }) => { await openShop(200); await page.getByRole('button', { name: 'Send' }).click(); });
// @ts-expect-error This name does not exist on purpose.
test('a voucher is used', () => { voucher.use(); });
`,
};

const started = Date.now();
const temp = mkdtempSync(join(tmpdir(), 'triageline-smoke-'));
const problems: string[] = [];
try {
  const packed = JSON.parse((await must(process.execPath, npm('pack', '--json', '--silent', '--ignore-scripts', '--pack-destination', temp), { cwd: REPO })).replace(/^[^[]*/, '')) as { filename: string; files: { path: string }[] }[];
  const { filename, files } = packed[0]!;
  const foreign = files.map((file) => file.path).filter((path) => !/^(?:dist\/.+\.(?:js|d\.ts)|README\.md|LICENSE|package\.json)$/.test(path));
  if (foreign.length) problems.push(`The package contains ${foreign.join(', ')}`);
  console.log(`${filename}: ${files.length} files`);

  const projects = ['1.56.0', 'latest'].flatMap((playwright) => ['module', 'commonjs'].map((type) => ({ playwright, type })));
  const results = await Promise.allSettled(projects.map(({ playwright, type }) => check(join(temp, `${type}-${playwright}`), type, playwright, join(temp, filename))));
  results.forEach((result, index) => {
    const { playwright, type } = projects[index]!;
    const name = `${type}, Playwright ${playwright}`;
    if (result.status === 'rejected') problems.push(`${name}: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
    else console.log(`ok  ${name}${playwright === 'latest' ? ` (${result.value})` : ''}`);
  });
} finally {
  rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
console.log(problems.length ? `\n${problems.join('\n\n')}` : `Every project found exactly the ${EXPECTED.length} expected groups. ${Math.round((Date.now() - started) / 1000)} s`);
process.exitCode = problems.length ? 1 : 0;

/** Returns the version of Playwright that was used. */
async function check(dir: string, type: string, playwright: string, tarball: string): Promise<string> {
  mkdirSync(join(dir, 'tests'), { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'smoke', private: true, type }));
  for (const [name, text] of Object.entries(FILES)) {
    writeFileSync(join(dir, name), type === 'module' ? text.replaceAll("'./fixtures'", "'./fixtures.ts'") : text);
  }
  const typescript = type === 'commonjs' ? [`typescript@${own.devDependencies.typescript}`, `@types/node@${own.devDependencies['@types/node']}`] : [];
  await must(process.execPath, npm('install', '--no-audit', '--no-fund', `@playwright/test@${playwright}`, ...typescript, tarball), { cwd: dir });
  const modules = join(dir, 'node_modules');
  if (type === 'commonjs') {
    // The settings of an older project: no moduleResolution, so TypeScript does not read "exports".
    writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions: { module: 'commonjs', target: 'es2022', strict: true }, include: ['tests', 'playwright.config.ts'] }));
    await must(process.execPath, [join(modules, 'typescript', 'bin', 'tsc'), '--noEmit'], { cwd: dir });
  }
  const cli = join(modules, '@playwright', 'test', 'cli.js');
  if (!process.argv.includes('--no-install')) await must(process.execPath, [cli, 'install', '--only-shell', 'chromium'], { cwd: dir });

  const { status, output } = await run(process.execPath, [cli, 'test'], { cwd: dir, env: { GITHUB_STEP_SUMMARY: undefined } });
  if (status !== 1) throw new Error(`Playwright ended with exit code ${status}, expected 1\n${output}`);
  const installed = join(modules, 'triageline', 'dist');
  const { analyse } = (await import(pathToFileURL(join(installed, 'core', 'analyse.js')).href)) as { analyse: typeof Analyse };
  const result = analyse(JSON.parse(readFileSync(join(dir, 'triageline-results', 'run.json'), 'utf8')) as RunFile);
  const groups = result.groups.map((group) => {
    const tests = result.tests.filter((test) => group.testIds.includes(test.id));
    const { cause, rule } = tests[0]!.diagnosis!;
    return `${cause} ${rule}: ${tests.map((test) => test.title).sort().join(', ')}`;
  }).sort();
  if (JSON.stringify(groups) !== JSON.stringify(EXPECTED)) throw new Error(`found these groups:\n${groups.join('\n')}\n${output}`);

  const report = join(dir, 'triageline-results', 'report.html');
  rmSync(report);
  await must(process.execPath, [join(installed, 'cli.js'), 'report'], { cwd: dir });
  if (!readFileSync(report, 'utf8').includes('checkout loads')) throw new Error('"triageline report" wrote a report without the tests');
  return (JSON.parse(readFileSync(join(modules, '@playwright', 'test', 'package.json'), 'utf8')) as { version: string }).version;
}
