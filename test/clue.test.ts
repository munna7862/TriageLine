import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyse } from '../src/core/analyse.ts';
import { clueText, pageClue, readSnapshot, similarity, wantedElement } from '../src/core/clue.ts';
import { diagnose } from '../src/core/cause.ts';
import type { PageClue, TestRecord } from '../src/types.ts';
import { attempt, record, TEXT } from './helpers/build.ts';

const button = (name: string) => ({ role: 'button', name });
const page = (...lines: string[]) => [{ url: 'http://localhost/cart', snapshot: lines.join('\n') }];
const near = (wanted: string, ...names: string[]) => pageClue(page(...names.map((name) => `- button ${JSON.stringify(name)}`)), button(wanted))?.near ?? null;

test('the four pairs of the plan', () => {
  const pairs: [string, string, number, boolean][] = [['Pay now', 'Pay today', 0.56, true], ['Log in', 'Login', 0.83, true], ['Submit order', 'Cancel order', 0.5, false], ['Save', 'Same', 0.75, false]];
  for (const [a, b, score, similar] of pairs) {
    assert.equal(similarity(a, b).similar, similar, `${a} / ${b}`);
    assert.equal(Math.round(similarity(a, b).score * 100) / 100, score);
    assert.deepEqual(near(a, b), similar ? { kind: 'similar', ...button(b) } : null);
  }
});

test('opposite and numbered names are never similar', () => {
  for (const [a, b] of [['Accept all cookies', 'Reject all cookies'], ['Add this item', 'Remove this item'], ['Sign in now please', 'Sign out now please'], ['Show all details', 'Hide all details'], ['Order 12', 'Order 13'], ['Go to page 2', 'Go to page 10']]) {
    assert.equal(similarity(a!, b!).similar, false, `${a} / ${b}`);
    assert.equal(near(a!, b!), null);
  }
});

test('present: the same name, ignoring case and outer spaces, also when others are similar', () => {
  assert.deepEqual(near('Pay now', 'Pay nou', ' PAY NOW '), { kind: 'present', role: 'button', name: 'PAY NOW' });
});

test('a tie gives nothing, a repeated name is no tie', () => {
  assert.equal(near('Pay now', 'Pay today', 'Pay later'), null);
  assert.deepEqual(near('Pay now', 'Pay today', 'Pay today', 'Help')?.name, 'Pay today');
  assert.equal(near('Order 12', 'Order 13', 'Orders 12'), null, 'a name that is never similar can still fit as well');
});

test('only elements with the wanted role count', () => {
  const pages = page('- link "Pay now"', '- heading "Cart" [level=1]');
  assert.equal(pageClue(pages, button('Pay now'))?.near, null);
  assert.deepEqual(pageClue(pages, { role: null, name: 'pay now' })?.near, { kind: 'present', role: 'link', name: 'Pay now' });
  assert.equal(pageClue(page('- paragraph: Pay now'), { role: null, name: 'Pay now' })?.near, null, 'text after the colon is not a name');
});

test('what the locator wants: the last step, without first, last, nth and filter', () => {
  const cases: [string, ReturnType<typeof wantedElement>][] = [
    ["getByRole('button', { name: 'Pay now' })", button('Pay now')],
    ["getByRole('button', { name: 'Pay now', exact: true }).first()", button('Pay now')],
    ["getByRole('checkbox', { checked: true, name: 'A' }).nth(2)", { role: 'checkbox', name: 'A' }],
    ["getByRole('button', { name: 'It\\'s (now).nth(1)' }).filter({ hasText: /a[/)]b/ }).last()", button("It's (now).nth(1)")],
    ["getByRole('row', { name: 'Order 12' }).getByRole('button')", null],
    ["getByRole('row', { name: 'Order 12' }).getByRole('button', { name: 'Open' })", button('Open')],
    ["locator('#a').contentFrame().getByText('Hello')", { role: null, name: 'Hello' }],
    ["getByLabel('E-mail', { exact: true })", { role: null, name: 'E-mail' }],
    ["getByPlaceholder('Search')", { role: null, name: 'Search' }],
    ["getByRole('button', { name: /pay ('now'|\\/today)/i })", null],
    ['getByText(/pay/)', null],
    ["getByTestId('total')", null],
    ["locator('button')", null],
    ["getByRole('button', { name: 'cut o…", null],
    ['nonsense', null],
  ];
  for (const [locator, wanted] of cases) assert.deepEqual(wantedElement(locator), wanted, locator);
  assert.equal(wantedElement(null), null);
});

/** Printed by Playwright 1.56.0 and 1.66.1 alike. */
const REAL = `- 'heading "Pay: \\"now\\" it''s" [level=1]'
- heading "Sub" [level=2]
- text: Name
- textbox "Name":
  - /placeholder: Your name
  - text: typed one
- textbox "Plain": typed two
- 'button "Pay ''today'': now"'
- button "a\\\\b \\"c\\""
- combobox "Sel":
  - option "One" [selected]
- text: Name
- combobox "cb": "typed: three"
- spinbutton "n": "5"
- navigation "Main":
  - link "Shop":
    - /url: /`;

test('a real snapshot: names with quotes, and typed text with and without a placeholder', () => {
  const { elements, typed } = readSnapshot(REAL);
  assert.deepEqual(elements.map((element) => element.name), ['Pay: "now" it\'s', 'Sub', 'Name', 'Plain', "Pay 'today': now", 'a\\b "c"', 'Sel', 'One', 'cb', 'n', 'Main', 'Shop']);
  assert.deepEqual(typed, ['typed one', 'typed two', 'typed: three', '5']);
  assert.equal(pageClue(page(REAL), button("pay 'today': now"))?.near?.kind, 'present');
});

test('typed text is dropped from names and headings', () => {
  const typed = page('- heading "Welcome Ann Example" [level=1]', '- heading "Profile" [level=2]', '- textbox "Name ANN  example":', '  - text: Ann Example', '- button "Save Ann Example"');
  assert.deepEqual(pageClue(typed, button('Save Ann')), { path: '/cart', heading: 'Profile', near: null });
  assert.equal(pageClue(typed, { role: null, name: 'Name' })?.near, null, 'a label with an input inside it');
});

test('heading and path: level 1 first, masked and cut, and only for http', () => {
  const heading = (...lines: string[]) => pageClue(page(...lines), null)?.heading;
  assert.equal(heading('- heading "Two" [level=2]', '- heading "One" [level=1]'), 'One');
  assert.equal(heading('- heading "Two" [level=2]', '- heading "Three" [level=3]'), 'Two');
  assert.equal(heading('- paragraph: x'), null);
  assert.equal(heading('- heading "Mail ann@example.com" [level=1]'), 'Mail [email]');
  assert.equal(heading(`- heading "${'x'.repeat(200)}" [level=1]`)?.length, 80);
  assert.equal(pageClue([{ url: 'http://a.test/orders/12?token=x#y', snapshot: '' }], null)?.path, '/orders/:id');
  assert.deepEqual(pageClue([{ url: 'about:blank', snapshot: '' }], null), { path: null, heading: null, near: null });
});

test('hidden parts of names never match each other', () => {
  assert.equal(near('Mail ann@example.com', 'Mail bob@example.com'), null);
});

test('several open pages: any of them can have the element, and path and heading are left out', () => {
  const pages = [{ url: 'http://a.test/a', snapshot: '- heading "A" [level=1]' }, { url: 'http://a.test/b', snapshot: '- button "Pay today"' }];
  assert.deepEqual(pageClue(pages, button('Pay now')), { path: null, heading: null, near: { kind: 'similar', ...button('Pay today') } });
  assert.equal(pageClue([], button('Pay now')), null, 'no open page');
});

const failed = (clue: PageClue | null, message = TEXT.missing()): TestRecord => {
  const failure = attempt(message, { page: clue });
  return record({ failure, diagnosis: diagnose(failure) });
};
const clue = (values: Partial<PageClue>): PageClue => ({ path: null, heading: null, near: null, ...values });

test('the sentences', () => {
  const text = (values: Partial<PageClue>) => clueText([failed(clue(values))]);
  assert.equal(text({ path: '/cart', near: { kind: 'similar', ...button('Pay today') } }), 'The page has a button named "Pay today". Was "Pay now" renamed?');
  assert.equal(text({ path: '/cart', near: { kind: 'present', ...button('Pay now') } }), 'A button named "Pay now" was on the page when the test ended. It may have appeared too late, or the locator looks in the wrong place.');
  assert.equal(text({ near: { kind: 'similar', role: 'option', name: 'Pay today' } }), 'One of the open pages has an option named "Pay today". Was "Pay now" renamed?');
  assert.equal(text({ near: { kind: 'present', ...button('Pay now') } }), 'One of the open pages has a button named "Pay now". It may have appeared too late, or the locator looks in the wrong place.');
  assert.equal(text({ path: '/login', heading: 'Sign in' }), 'The test was on "Sign in" (/login).');
  assert.equal(text({ heading: 'Sign in' }), 'The test was on "Sign in".');
  assert.equal(text({ path: '/login' }), 'The test was on /login.');
  assert.equal(text({}), null);
});

test('only for missing elements, and from the first test that has one', () => {
  const seen = clue({ path: '/login' });
  assert.equal(clueText([failed(null), failed(seen)]), 'The test was on /login.');
  assert.equal(clueText([failed(seen, TEXT.mismatch())]), null);
});

test('clues change no cause and no group', () => {
  const run = (value: PageClue | null) => analyse({
    schemaVersion: 1, tool: '0', globalErrors: [],
    tests: [TEXT.missing(), TEXT.missing(), TEXT.notFound(), TEXT.mismatch(), TEXT.strict()].map((message, index) => ({ ...failed(value, message), id: `t${index}`, title: `t${index}` })),
    run: {
      suite: 'x', startedAt: '2027-01-01T00:00:00.000Z', durationMs: 1, playwrightVersion: null, runnerStatus: 'failed', shard: null, missingShards: [],
      ci: null, branch: null, sha: null, repository: null, workingDir: '', configArg: null,
    },
  }).groups;
  assert.deepEqual(run(clue({ path: '/x', near: { kind: 'present', ...button('Pay now') } })), run(null));
});
