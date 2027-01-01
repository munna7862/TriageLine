/** The run page, opened from disk in a real browser. */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { type Browser, type BrowserContextOptions, chromium, type Page } from '@playwright/test';
import { analyse } from '../src/core/analyse.ts';
import { resultLine } from '../src/core/verdict.ts';
import { durationText, sourceUrl } from '../src/page/format.ts';
import { escapeHtml, html, link } from '../src/page/html.ts';
import { codeBlock, codeSpan, escapeMarkdown, groupMarkdown, summaryMarkdown } from '../src/page/markdown.ts';
import { runPage } from '../src/page/run-page.ts';
import type { RunFile, RunInfo, TestRecord } from '../src/types.ts';
import { attempt, call, record, TEXT } from './helpers/build.ts';
import { ROOT } from './helpers/project.ts';

const EVIL = '<img src=x onerror=alert(1)>';
const LONG = 'a-very-long-name-without-any-space-'.repeat(8);
const INFO: RunInfo = {
  suite: 'nightly', startedAt: '2027-01-01T05:30:00.000Z', durationMs: 200_000, playwrightVersion: '1.66.1', runnerStatus: 'failed', shard: null, missingShards: [],
  ci: { runId: '7', attempt: 1, runNumber: 5, workflow: 'w', url: 'https://github.com/o/r/actions/runs/7' }, branch: EVIL, sha: 'abcdef1234', repository: 'o/r', workingDir: '', configArg: null,
};
const file = (tests: TestRecord[], globalErrors: string[] = [], run: Partial<RunInfo> = {}): RunFile => ({ schemaVersion: 1, tool: '0.1.0', run: { ...INFO, ...run }, globalErrors, tests });

const FULL = analyse(file([
  record({ title: 'cart total', failure: attempt(TEXT.mismatch(), { calls: [call(500), call(404, '/api/other')], callsDropped: 3, steps: ['open the cart', 'read the total'] }) }),
  record({ title: 'cart lines', file: 'tests/b.spec.ts', failure: attempt(TEXT.missing(), { calls: [call(500)] }) }),
  record({ title: EVIL, project: EVIL, file: `tests/${LONG}.spec.ts`, failure: attempt(`Error: ${EVIL} "'\` ${LONG}`, { calls: null, steps: [EVIL], otherErrors: [EVIL] }) }),
  record({ title: 'strict one', failure: attempt(TEXT.strict(), { calls: null }) }),
  record({ title: 'sometimes', status: 'flaky', failure: attempt(TEXT.value()) }),
  record({ title: 'after a failure', status: 'blocked' }),
  record({ title: 'never started', status: 'not-run' }),
  record({ title: 'cut off', status: 'interrupted' }),
  record(),
], [`Error: ${EVIL}`]));

const TMP = join(ROOT, 'test', '.tmp');
let dir = '';
let browser: Browser;
before(async () => {
  mkdirSync(TMP, { recursive: true });
  dir = mkdtempSync(join(TMP, 'page-'));
  browser = await chromium.launch();
});
after(async () => {
  await browser.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

/** Opens the page from disk, and fails when anything is requested or reported as an error. */
async function open(run = FULL, options: BrowserContextOptions = {}, body: (page: Page) => Promise<void> = async () => {}): Promise<void> {
  const path = join(dir, `${Math.random().toString(36).slice(2)}.html`);
  writeFileSync(path, runPage(run));
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const problems: string[] = [];
  const address = pathToFileURL(path).href;
  page.on('request', (request) => { if (request.url() !== address) problems.push(`request ${request.url()}`); });
  page.on('console', (message) => problems.push(`console ${message.text()}`));
  page.on('pageerror', (error) => problems.push(`error ${error.message}`));
  page.on('dialog', (dialog) => { problems.push('dialog'); void dialog.dismiss(); });
  await page.goto(address);
  await body(page);
  assert.deepEqual(problems, []);
  await context.close();
}

test('text from tests is shown as text, and nothing is requested', () =>
  open(FULL, {}, async (page) => {
    assert.equal(await page.locator('img').count(), 0);
    assert.equal(await page.getByText(EVIL).first().isVisible(), true);
    assert.equal(await page.locator('[style], [onclick], [onerror]').count(), 0);
  }));

test('every group shows cause, reason, next step and evidence', () =>
  open(FULL, {}, async (page) => {
    const card = (title: string) => page.getByRole('article').filter({ has: page.getByRole('heading', { name: title }) });
    const api = card('GET /api/cart answered 500');
    const text = await api.innerText();
    for (const part of ['Product', '2 tests', 'In: cart total, and 1 more', 'GET /api/cart answered 500 during the test.', 'Next: Check the service behind GET /api/cart first.']) assert.ok(text.includes(part), part);
    await api.getByText('Show the 2 tests').click();
    const open = await api.innerText();
    for (const part of ['"$20"', '"$0"', '3 earlier failed calls are not listed.', 'GET http://localhost/api/other → 404', 'open the cart', 'tests/a.spec.ts:1']) assert.ok(open.includes(part), part);
    assert.equal(await api.getByRole('link', { name: 'tests/a.spec.ts:1' }).getAttribute('href'), 'https://github.com/o/r/blob/abcdef1234/tests/a.spec.ts#L1');
    assert.match(await card('click getByRole').first().innerText(), /API calls were not recorded for this test\./);
    const whole = await page.locator('main').innerText();
    for (const part of ['sometimes', 'after a failure', 'never started', 'cut off', 'Errors outside the tests', 'did not run', 'Incomplete']) assert.ok(whole.includes(part), part);
  }));

test('a card shows the page clue and the command, and the page shows the retry time', async () => {
  const page = { path: '/checkout', heading: 'Checkout', near: { kind: 'similar', role: 'button', name: 'Pay today' } } as const;
  const run = analyse(file([record({ file: 'e2e/a.spec.ts', project: 'chromium', retryMs: 80_000, attempts: 2, failure: attempt(TEXT.missing(), { page }) })], [], { workingDir: 'e2e' }));
  const command = 'npx playwright test --project="chromium" a.spec.ts:1';
  const clue = 'The page has a button named "Pay today". Was "Pay now" renamed?';
  await open(run, { permissions: ['clipboard-read', 'clipboard-write'] }, async (tab) => {
    const text = await tab.locator('main').innerText();
    for (const part of [clue, 'Run in e2e:', command, 'Retries used 1 min 20 s of test time: 1 min 20 s on failed tests.']) assert.ok(text.includes(part), part);
    await tab.getByRole('button', { name: 'Copy command' }).click();
    await tab.getByRole('button', { name: 'Copied' }).waitFor();
    assert.equal(await tab.evaluate('navigator.clipboard.readText()'), command);
  });
  const markdown = groupMarkdown(run, run.groups[0]!);
  for (const part of [clue, 'Run in `e2e`:', `\`\`\`bash\n${command}\n\`\`\``]) assert.ok(markdown.includes(part), `${part} in ${markdown}`);
});

test('no sideways scroll at 360 px, and text has enough contrast in both themes', async () => {
  for (const colorScheme of ['light', 'dark'] as const) {
    await open(FULL, { viewport: { width: 360, height: 800 }, colorScheme }, async (page) => {
      await page.evaluate("document.querySelectorAll('details').forEach((d) => { d.open = true; })");
      const width = await page.evaluate('document.documentElement.scrollWidth');
      assert.ok(Number(width) <= 360, `${width} px wide`);
      const low = await page.evaluate(`(() => {
        const parts = (color) => color.match(/[\\d.]+/g).map(Number);
        const light = ([r, g, b]) => [r, g, b].map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
        const background = (node) => { for (; node; node = node.parentElement) { const color = parts(getComputedStyle(node).backgroundColor); if (color.length === 3 || color[3] === 1) return color; } };
        const found = [];
        for (const node of document.querySelectorAll('main *, footer')) {
          if (![...node.childNodes].some((child) => child.nodeType === 3 && child.data.trim())) continue;
          const [a, b] = [light(parts(getComputedStyle(node).color)), light(background(node))].sort((x, y) => y - x);
          const contrast = (a + 0.05) / (b + 0.05);
          if (contrast < 4.5) found.push(node.className + ' ' + node.tagName + ' ' + contrast.toFixed(2));
        }
        return found;
      })()`);
      assert.deepEqual(low, []);
    });
  }
});

test('all groups can be opened by keyboard', () =>
  open(FULL, {}, async (page) => {
    const wanted = await page.locator('article details').count();
    assert.ok(wanted >= 4);
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press('Tab');
      if (await page.evaluate("document.activeElement.matches('article details:not([open]) > summary')")) await page.keyboard.press('Enter');
    }
    assert.equal(await page.locator('article details[open]').count(), wanted);
  }));

test('the page is complete without JavaScript, and shows no dead controls', () =>
  open(FULL, { javaScriptEnabled: false }, async (page) => {
    assert.equal(await page.getByRole('button').count(), 0);
    assert.equal(await page.getByRole('searchbox').count(), 0);
    await page.getByText('Show the 2 tests').click();
    assert.equal(await page.getByText('open the cart').isVisible(), true);
  }));

test('the filter hides other groups, and the copy button copies Markdown', () =>
  open(FULL, { permissions: ['clipboard-read', 'clipboard-write'] }, async (page) => {
    await page.getByRole('searchbox').fill('product cart');
    assert.deepEqual(await page.getByRole('article').filter({ visible: true }).getByRole('heading').allInnerTexts(), ['GET /api/cart answered 500', 'sometimes']);
    assert.match(await page.getByRole('status').innerText(), /^1 of 3 shown$/);
    await page.getByRole('button', { name: 'Copy as Markdown' }).filter({ visible: true }).click();
    await page.getByRole('button', { name: 'Copied' }).waitFor();
    // The clipboard of Windows has its own line ends.
    assert.equal(String(await page.evaluate('navigator.clipboard.readText()')).replaceAll('\r\n', '\n'), groupMarkdown(FULL, FULL.groups[0]!));
  }));

test('the policy allows only the one style and the one script of the page', () => {
  const text = runPage(FULL);
  const policy = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(text)![1]!;
  assert.match(policy, /^default-src 'none'; style-src 'sha256-[^']+'; script-src 'sha256-[^']+'; img-src data:; base-uri 'none'; form-action 'none'$/);
  assert.equal(text.match(/<style>/g)?.length, 1);
  assert.equal(text.match(/<script>/g)?.length, 1);
});

test('a run without failures says so and shows the counts', () => {
  const calm = analyse(file([record(), record({ status: 'flaky', failure: attempt(TEXT.value()) })], [], { runnerStatus: 'passed' }));
  assert.match(runPage(calm), /No test failed\./);
  assert.match(runPage(calm), /<b>1<\/b> flaky/);
  assert.match(runPage(calm), /<b>0<\/b> blocked/);
  assert.match(runPage(analyse(file([record({ status: 'not-run' })], [], { runnerStatus: 'passed' }))), /No test failed, but the run is not complete\./);
});

test('an endpoint that decides most failures gives the ignoreEndpoints hint', () => {
  const tests = (count: number) => Array.from({ length: count }, () => record({ failure: attempt(TEXT.missing(), { calls: [call(500)] }) }));
  const hint = /add it to <code>ignoreEndpoints/;
  assert.match(runPage(analyse(file(tests(5)))), hint);
  assert.doesNotMatch(runPage(analyse(file(tests(4)))), hint);
  assert.doesNotMatch(runPage(analyse(file([...tests(5), ...Array.from({ length: 5 }, () => record({ failure: attempt(TEXT.value()) }))]))), hint);
});

test('links: only https, http and relative addresses', () => {
  for (const good of ['https://a.test/x', 'http://a.test', 'runs/a.html', '../index.html']) assert.match(link(good, 't').text, /^<a href="/, good);
  for (const bad of ['javascript:alert(1)', ' javascript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,x', '//evil.test', '\\\\evil', 'file:///x', null, '']) assert.equal(link(bad, 't').text, 't', String(bad));
  assert.equal(escapeHtml(`<&>"'`), '&#60;&#38;&#62;&#34;&#39;');
  assert.equal(html`<b title="${'"'}">${['<', html`<i>`]}</b>`.text, '<b title="&#34;">&#60;<i></b>');
});

test('texts: durations, source links and the line in the terminal', () => {
  assert.deepEqual([0, 850, 12_400, 120_000, 200_000, 3_900_000].map(durationText), ['0 ms', '850 ms', '12 s', '2 min', '3 min 20 s', '1 h 5 min']);
  assert.equal(sourceUrl(INFO, 'a b/[id]#.ts', 3), 'https://github.com/o/r/blob/abcdef1234/a%20b/%5Bid%5D%23.ts#L3');
  assert.equal(sourceUrl({ ...INFO, sha: null }, 'a.ts', 3), null);
  assert.equal(resultLine(FULL), '4 failed tests in 3 groups (2 named, 1 to investigate). 1 flaky test. Incomplete: 1 error outside the tests.');
});

test('Markdown: data cannot become markup, mentions or an open fence', () => {
  assert.equal(escapeMarkdown('a_b* [x](y) <b> @ann #1\nnext'), 'a\\_b\\* \\[x\\]\\(y\\) &lt;b> @\u200bann \\#1 next'.replace('<b>', '<b\\>').replace('&lt;b>', '&lt;b\\>'));
  assert.equal(codeSpan('a`b'), '``a`b``');
  assert.equal(codeSpan('`a`'), '`` `a` ``');
  assert.equal(codeBlock('x\n```\ny'), '````text\nx\n```\ny\n````');
  const text = groupMarkdown(FULL, FULL.groups[0]!);
  for (const part of ['### GET /api/cart answered 500', '**Cause:** Product', '**2 failed tests:**', '- `cart total` at `tests/a.spec.ts:1`', '[CI run](https://github.com/o/r/actions/runs/7)']) assert.ok(text.includes(part), `${part} in ${text}`);
  const summary = summaryMarkdown(FULL);
  for (const part of ['## Incomplete: nightly', '- 1 test did not run', '| GET /api/cart answered 500 | 2 | Product |', '4 failed']) assert.ok(summary.includes(part), `${part} in ${summary}`);
  assert.ok(!summary.includes('<img'));
});

test('no page text says what the page does not know', () => {
  assert.doesNotMatch(readFileSync(join(ROOT, 'src/page/run-page.ts'), 'utf8'), /probably|likely/i);
});
