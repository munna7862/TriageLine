import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyse, type AnalyseSettings, DEFAULT_SETTINGS } from '../src/core/analyse.ts';
import { normaliseLocator } from '../src/core/group.ts';
import { compilePattern } from '../src/core/match.ts';
import type { FailedAttempt, Location, RunFile, RunInfo, TestRecord, TestStatus } from '../src/types.ts';
import { attempt, call, record, runFile, TEXT } from './helpers/build.ts';

const INFO: RunInfo = {
  suite: 'default', startedAt: '2027-01-01T00:00:00.000Z', durationMs: 1, playwrightVersion: '1.66.1', runnerStatus: 'failed', shard: null,
  missingShards: [], ci: null, branch: null, sha: null, repository: null, workingDir: '', configArg: null,
};
const file = (tests: TestRecord[], run: Partial<RunInfo> = {}, globalErrors: string[] = []): RunFile =>
  ({ schemaVersion: 1, tool: '0.0.0', run: { ...INFO, ...run }, globalErrors, tests });
const run = (...args: Parameters<typeof file>) => analyse(file(...args));

const PAGE: Location = { file: 'pages/cart.ts', line: 12 };
type Options = Partial<FailedAttempt> & { location?: Location };
/** Number of groups that two failures in two tests make. */
function groups(a: [string | null, Options?, Partial<TestRecord>?], b: [string | null, Options?, Partial<TestRecord>?], settings: AnalyseSettings = DEFAULT_SETTINGS): number {
  const tests = [a, b].map(([message, options, test]) => record({ failure: attempt(message, options), ...test }));
  return analyse(file(tests), settings).groups.length;
}
const otherFile = { file: 'tests/b.spec.ts' };

test('grouping: the same API answer is one group in any file; another path or status is not', () => {
  assert.equal(groups([TEXT.missing(), { calls: [call(500)] }], [TEXT.mismatch(), { calls: [call(500)] }, otherFile]), 1);
  assert.equal(groups([TEXT.missing(), { calls: [call(500)] }], [TEXT.missing(), { calls: [call(500, '/api/other')] }]), 2);
  assert.equal(groups([TEXT.missing(), { calls: [call(500)] }], [TEXT.missing(), { calls: [call(503)] }]), 2);
  assert.equal(groups([TEXT.missing(), { calls: [call(null)] }], [TEXT.missing(), { calls: [call(null, '/api/cart', 'net::ERR_TIMED_OUT')] }]), 2);
});

test('grouping: an unreachable address, a missing browser', () => {
  assert.equal(groups([TEXT.refused()], [TEXT.refused('http://localhost:4999/other'), {}, otherFile]), 1);
  assert.equal(groups([TEXT.refused()], [TEXT.refused('http://localhost:5000/')]), 2);
  assert.equal(groups([TEXT.noBrowser], [TEXT.noBrowser, {}, otherFile]), 1);
});

test('grouping: a locator in a shared page object joins its tests', () => {
  for (const text of [TEXT.missing, TEXT.notReady, TEXT.strict]) {
    assert.equal(groups([text(), { location: PAGE }], [text(), { location: { ...PAGE, line: 40 } }, otherFile]), 1);
    assert.equal(groups([text(), { location: PAGE }], [text("getByRole('button', { name: 'Else' })"), { location: PAGE }]), 2);
    assert.equal(groups([text()], [text(), {}, otherFile]), 2, 'two spec files');
  }
  assert.equal(groups([TEXT.missing(), { location: PAGE }], [TEXT.notReady("getByRole('button', { name: 'Pay now' })"), { location: PAGE }]), 2, 'two rules');
  assert.equal(groups([TEXT.missing(), { location: PAGE }], [TEXT.missing(undefined, 'hover'), { location: PAGE }]), 2, 'two actions');
});

test('grouping: wrong values are only joined at the same place', () => {
  assert.equal(groups([TEXT.mismatch()], [TEXT.mismatch()]), 2, 'two tests of one spec file');
  assert.equal(groups([TEXT.mismatch(), { location: PAGE }], [TEXT.mismatch(undefined, '"$5"', '"$6"'), { location: PAGE }, otherFile]), 1, 'one line of a page object');
  assert.equal(groups([TEXT.mismatch(), { location: PAGE }], [TEXT.mismatch(), { location: { ...PAGE, line: 13 } }]), 2, 'two lines of a page object');
  assert.equal(groups([TEXT.value(), { location: PAGE }], [TEXT.value('3', '4'), { location: PAGE }]), 1);
  assert.equal(groups([TEXT.value()], [TEXT.value()]), 2);
});

test('grouping: other errors by headline without changing parts, and place', () => {
  const at = { location: PAGE };
  assert.equal(groups(['Error: Order 12 failed', at], ['Error: Order 13 failed', at, otherFile]), 1);
  assert.equal(groups(['Error: Order 12 failed', at], ['Error: Cart 12 failed', at]), 2);
  assert.equal(groups([null], [null]), 2, 'each test.fail() that passed stands alone');
});

test('grouping: numbers in quotes do not split a locator, nth does', () => {
  assert.equal(normaliseLocator("getByText('Order 123').nth(1)"), "getByText('Order #').nth(1)");
  assert.equal(normaliseLocator("getByText('It\\'s 5')"), "getByText('It\\'s #')");
  assert.equal(groups([TEXT.missing("getByText('Order 9')")], [TEXT.missing("getByText('Order 10')")]), 1);
  assert.equal(groups([TEXT.missing("getByRole('row').nth(1)")], [TEXT.missing("getByRole('row').nth(2)")]), 2);
});

test('groups are ordered by size and then title, with an id that stays the same', () => {
  const at = { location: PAGE };
  const tests = [
    record({ failure: attempt('Error: b') }), record({ failure: attempt('Error: a') }),
    record({ failure: attempt(TEXT.missing(), at) }), record({ failure: attempt(TEXT.missing(), at) }),
  ];
  const { groups: found } = run(tests);
  assert.deepEqual(found.map((group) => group.title), ["click getByRole('button', { name: 'Pay now' })", 'Error: a', 'Error: b']);
  assert.match(found[0]!.id, /^[0-9a-f]{10}$/);
  assert.deepEqual(run([...tests].reverse()).groups.map((group) => group.id), found.map((group) => group.id));
  assert.equal(run([record({ failure: attempt(TEXT.missing(), { calls: [call(500)] }) })]).groups[0]!.title, 'GET /api/cart answered 500');
});

test('flaky tests get a diagnosis but no group', () => {
  const result = run([record({ status: 'flaky', failure: attempt(TEXT.value()) })], { runnerStatus: 'passed' });
  assert.deepEqual(result.groups, []);
  assert.equal(result.tests[0]!.diagnosis?.rule, 'value-mismatch');
  assert.equal(result.verdict, 'passed');
  assert.equal(result.counts.flaky, 1);
});

const failed = () => record({ failure: attempt(TEXT.value()) });
const of = (status: TestStatus) => record({ status });
const VERDICTS: [name: string, tests: TestRecord[], info: Partial<RunInfo>, globalErrors: string[], verdict: string, reason: RegExp][] = [
  ['all passed', [of('passed')], { runnerStatus: 'passed' }, [], 'passed', /^$/],
  ['skipped only', [of('skipped')], { runnerStatus: 'passed' }, [], 'passed', /^$/],
  ['a failure', [failed()], {}, [], 'needs-attention', /^1 failed test in 1 group without a known issue$/],
  ['a failure and a blocked test', [failed(), of('blocked')], {}, [], 'needs-attention', /^1 failed test/],
  ['--fail-on-flaky-tests', [record({ status: 'flaky', failure: attempt(TEXT.value()) })], {}, [], 'needs-attention', /flaky tests/],
  ['global timeout', [of('passed')], { runnerStatus: 'timedout' }, [], 'incomplete', /global timeout/],
  ['interrupted run', [of('passed')], { runnerStatus: 'interrupted' }, [], 'incomplete', /The run was interrupted/],
  ['no results', [], { runnerStatus: 'missing' }, [], 'incomplete', /No results were produced/],
  ['global error', [of('passed')], {}, ['Error: x'], 'incomplete', /1 error outside the tests/],
  ['missing shard', [of('passed')], { runnerStatus: 'passed', shard: { current: 1, total: 4 }, missingShards: [3] }, [], 'incomplete', /^Shard 3 of 4 is missing$/],
  ['not-run tests', [of('passed'), of('not-run'), of('not-run')], { runnerStatus: 'passed' }, [], 'incomplete', /^2 tests did not run$/],
  ['interrupted test', [of('interrupted')], { runnerStatus: 'passed' }, [], 'incomplete', /^1 test was interrupted$/],
  ['failed without a failed test', [of('passed')], {}, [], 'incomplete', /no test failed/],
  ['incomplete with a failure lists both', [failed(), of('not-run')], {}, [], 'incomplete', /1 test did not run; 1 failed test in 1 group/],
];
for (const [name, tests, info, globalErrors, verdict, reason] of VERDICTS) {
  test(`verdict: ${name} is ${verdict}`, () => {
    const result = run(tests, info, globalErrors);
    assert.equal(result.verdict, verdict);
    assert.match(result.verdictReasons.join('; '), reason);
  });
}

test('verdict: fewer tests than minTests is incomplete', () => {
  const settings = { ...DEFAULT_SETTINGS, minTests: 2 };
  assert.equal(analyse(file([of('passed')], { runnerStatus: 'passed' }), settings).verdict, 'incomplete');
  assert.equal(analyse(file([of('passed'), of('passed')], { runnerStatus: 'passed' }), settings).verdict, 'passed');
});

test('an ignored endpoint does not decide', () => {
  const settings = { ...DEFAULT_SETTINGS, ignoreEndpoints: [compilePattern('localhost/api/cart')] };
  const result = analyse(file([record({ failure: attempt(TEXT.missing(), { calls: [call(500)] }) })]), settings);
  assert.equal(result.groups[0]!.diagnosis.rule, 'element-missing');
});

test('the report address is filled in, or left out when a value is missing', () => {
  const settings = { ...DEFAULT_SETTINGS, reportUrl: 'https://x.test/{suite}/{runNumber}/{runId}-{attempt}/' };
  const ci = { runId: '7', attempt: 2, runNumber: 5, workflow: 'w', url: 'u' };
  assert.equal(analyse(file([], { ci }), settings).reportUrl, 'https://x.test/default/5/7-2/');
  assert.equal(analyse(file([]), settings).reportUrl, null);
});

test('grouping: titles that differ only in a hidden part stay apart', () => {
  for (const title of ['login [email]', 'login [hidden]']) assert.equal(groups([TEXT.value(), {}, { title }], [TEXT.value(), {}, { title }]), 2);
});

test('two elements next to the same label with a secret name stay two groups', () => {
  for (const [first, second] of [
    [`locator('label:has-text("Password:") + input')`, `locator('label:has-text("Password:") ~ button.show')`],
    [`locator('//label[contains(text(),"Password:")]/following::input')`, `locator('//label[contains(text(),"Password:")]/following::button')`],
    ["getByTestId('token:row')", "getByTestId('token:revoke')"],
    ["getByText(/Password:/).locator('input')", "getByText(/Password:/).locator('button')"],
  ]) {
    const run = analyse(runFile([first, second].map((locator) => record({ failure: attempt(TEXT.missing(locator)) }))));
    assert.deepEqual(run.groups.map((group) => group.title).sort(), [`click ${first}`, `click ${second}`].sort());
  }
});
