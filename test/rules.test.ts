/** Custom rules, and settings applied to a run file that exists already. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyse, type AnalyseSettings, DEFAULT_SETTINGS } from '../src/core/analyse.ts';
import { diagnose } from '../src/core/cause.ts';
import { compilePattern, type CustomRule, type Match } from '../src/core/match.ts';
import { applyPrivacy } from '../src/core/privacy.ts';
import type { FailedAttempt, RunFile } from '../src/types.ts';
import { attempt, call, record, TEXT } from './helpers/build.ts';

const rule = (match: Match): CustomRule => ({ id: 'mine', match, cause: 'test-data', reason: 'R.', nextStep: 'N.' });
const file = (...failures: FailedAttempt[]): RunFile => ({
  schemaVersion: 1, tool: '0', globalErrors: [], tests: failures.map((failure, index) => record({ title: `test ${index}`, failure })),
  run: {
    suite: 'x', startedAt: '2027-01-01T00:00:00.000Z', durationMs: 1, playwrightVersion: null, runnerStatus: 'failed', shard: null, missingShards: [],
    ci: null, branch: null, sha: null, repository: null, workingDir: '', configArg: null,
  },
});
const run = (settings: Partial<AnalyseSettings>, ...failures: FailedAttempt[]) => analyse(file(...failures), { ...DEFAULT_SETTINGS, ...settings });

/** One failure for every built-in rule. */
const EVERY_RULE: FailedAttempt[] = [
  attempt(null), attempt(TEXT.noBrowser), attempt(TEXT.refused()), attempt(TEXT.strict()), attempt(TEXT.missing(), { calls: [call(null)] }),
  attempt(TEXT.missing(), { calls: [call(503)] }), attempt(TEXT.missing(), { calls: [call(500)] }), attempt(TEXT.value('200', '500')),
  attempt('ReferenceError: x is not defined'), attempt('TypeError: x'), attempt('Error: expect(page).toHaveScreenshot(expected) failed'),
  attempt(TEXT.notReady()), attempt(TEXT.missing()), attempt(TEXT.mismatch()), attempt('Error: x'),
];

test('a custom rule wins over every built-in rule', () => {
  assert.equal(new Set(EVERY_RULE.map((failure) => diagnose(failure).rule)).size, 15, 'all built-in rules');
  const result = run({ rules: [rule({ title: /test/ })] }, ...EVERY_RULE);
  for (const item of result.tests) assert.deepEqual(item.diagnosis, { cause: 'test-data', lean: null, rule: 'mine', reason: 'R.', nextStep: 'N.' });
});

test('error, endpoint, file and title must all match, and the first rule wins', () => {
  const failure = attempt(TEXT.missing(), { calls: [call(500)] });
  const ruleOf = (match: Match) => run({ rules: [rule(match)] }, failure).tests[0]!.diagnosis!.rule;
  const all = { error: /Timeout/, endpoint: /^GET \/api\/cart$/, file: /a\.spec/, title: /^test 0$/ };
  assert.equal(ruleOf(all), 'mine');
  for (const key of Object.keys(all)) assert.equal(ruleOf({ ...all, [key]: /nothing/ }), 'api-5xx', key);
  const second = { ...rule({ title: /test/ }), id: 'second' };
  assert.equal(run({ rules: [second, rule({ title: /test/ })] }, failure).tests[0]!.diagnosis!.rule, 'second');
});

test('an endpoint pattern sees the decisive call only', () => {
  const failure = attempt(TEXT.missing(), { calls: [call(404)] });
  assert.equal(run({ rules: [rule({ endpoint: /cart/ })] }, failure).tests[0]!.diagnosis!.rule, 'element-missing');
});

test('failures of one custom rule are grouped by endpoint, else by locator, else by headline', () => {
  const groups = (...failures: FailedAttempt[]) => run({ rules: [rule({ title: /test/ })] }, ...failures).groups.length;
  assert.equal(groups(attempt(TEXT.missing(), { calls: [call(500)] }), attempt(TEXT.value(), { calls: [call(503)] })), 1);
  assert.equal(groups(attempt(TEXT.missing(), { calls: [call(500)] }), attempt(TEXT.missing(), { calls: [call(500, '/b')] })), 2);
  assert.equal(groups(attempt(TEXT.missing()), attempt(TEXT.notReady("getByRole('button', { name: 'Pay now' })"))), 1);
  assert.equal(groups(attempt('Error: 1 down'), attempt('Error: 2 down')), 1);
  assert.equal(groups(attempt('Error: a'), attempt('Error: b')), 2);
});

test('patterns: a plain text is a substring, /…/ is a regular expression that can be used twice', () => {
  assert.equal(compilePattern('a.b').test('xA.Bx'), true);
  assert.equal(compilePattern('a.b').test('aXb'), false);
  const regex = compilePattern('/^a.b$/gi');
  assert.deepEqual([regex.test('aXB'), regex.test('aXB')], [true, true]);
  assert.equal(compilePattern('/api/cart').test('GET /api/cart/1'), true, 'a path is no regular expression');
  assert.equal(compilePattern('/api/cart').test('GET /api/other'), false);
  for (const unclear of ['/api/us', '/api/v', '/x/mi']) assert.throws(() => compilePattern(unclear), /could be a path/, unclear);
});

test('settings also apply to a run file that was written before', () => {
  const settings = { redact: [/ACCT-\d+/g], storeValues: true, pageClues: true };
  const page = { path: '/a', heading: 'ACCT-3', near: null };
  const before = file(attempt(TEXT.mismatch(undefined, '"ACCT-1"', '"ACCT-2"'), { steps: ['ACCT-3'], otherErrors: ['ACCT-3'], calls: [call(500, '/ACCT-3')], page }));
  before.globalErrors.push('ACCT-3');
  before.tests[0]!.title = 'ACCT-3';
  const after = applyPrivacy(before, settings);
  assert.doesNotMatch(JSON.stringify(after), /ACCT/);
  assert.equal(after.tests[0]!.failure!.error!.expected, '"[hidden]"');
  assert.equal(after.tests[0]!.failure!.page!.path, '/a');

  const early = { ...before, globalErrors: ['Error: expect(received).toBe(expected)\n\nExpected: 1\nReceived: "gval-1"'] };
  assert.deepEqual(applyPrivacy(early, { redact: [], storeValues: false, pageClues: true }).globalErrors, ['Error: expect(received).toBe(expected)']);
  const hidden = applyPrivacy(before, { redact: [], storeValues: false, pageClues: true }).tests[0]!.failure!;
  assert.deepEqual([hidden.error!.expected, hidden.error!.received, hidden.page], [null, null, null]);
  assert.equal(hidden.error!.text, hidden.error!.headline);
  assert.equal(applyPrivacy(before, { redact: [], storeValues: true, pageClues: false }).tests[0]!.failure!.page, null);
  assert.deepEqual(applyPrivacy(before, { redact: [], storeValues: true, pageClues: true }), before);
});
