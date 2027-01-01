/** Known issues (docs/PLAN.md 7.6). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyse, type AnalyseSettings, DEFAULT_SETTINGS } from '../src/core/analyse.ts';
import { groupId } from '../src/core/group.ts';
import type { KnownIssue } from '../src/core/known.ts';
import type { Match } from '../src/core/match.ts';
import { groupMarkdown, summaryMarkdown } from '../src/page/markdown.ts';
import { runPage } from '../src/page/run-page.ts';
import type { RunInfo, TestRecord } from '../src/types.ts';
import { attempt, call, record, runFile, TEXT } from './helpers/build.ts';

const issue = (id: string, match: Match, change: Partial<KnownIssue> = {}): KnownIssue =>
  ({ id, title: `Issue ${id}`, url: null, file: null, testTitle: null, expires: '2027-03-31', match, ...change });
const run = (knownIssues: KnownIssue[], tests: TestRecord[], settings: Partial<AnalyseSettings> = {}, info: Partial<RunInfo> = {}) =>
  analyse(runFile(tests, info), { ...DEFAULT_SETTINGS, knownIssues, ...settings });
const cart = (title: string, file = 'tests/a.spec.ts') => record({ title, file, failure: attempt(TEXT.missing(), { calls: [call(500)] }) });

test('error, endpoint, file and title each match, and all that are given must match', () => {
  const all = { error: /Timeout 500ms/, endpoint: /^GET \/api\/cart$/, file: /a\.spec/, title: /^pay$/ };
  for (const [key, pattern] of Object.entries(all)) {
    assert.equal(run([issue('K', { [key]: pattern })], [cart('pay')]).verdict, 'known-only', key);
    assert.equal(run([issue('K', { ...all, [key]: /nothing/ })], [cart('pay')]).verdict, 'needs-attention', key);
  }
  const result = run([issue('K', all, { url: 'https://x.test/1' })], [cart('pay')]);
  assert.deepEqual(result.groups[0]!.knownIssue, { id: 'K', title: 'Issue K', url: 'https://x.test/1' });
  assert.deepEqual(result.verdictReasons, ['The 1 failed test matches a known issue']);
  assert.equal(result.groups[0]!.diagnosis.cause, 'product', 'the cause stays');
});

test('an entry applies until the end of its last day in UTC', () => {
  const on = (startedAt: string) => run([issue('K', { title: /pay/ })], [cart('pay')], {}, { startedAt });
  const last = on('2027-03-31T23:59:59.999Z');
  assert.deepEqual([last.verdict, last.expiredKnownIssues, last.knownIssues.length], ['known-only', [], 1]);
  const next = on('2027-04-01T00:00:00.000Z');
  assert.deepEqual([next.verdict, next.knownIssues], ['needs-attention', []]);
  assert.deepEqual(next.expiredKnownIssues, ['K: Issue K (expired on 2027-03-31)']);
  assert.equal(next.groups[0]!.knownIssue, null);
});

test('a group that is known in part is split, and keeps its base id', () => {
  const tests = [cart('pay one'), cart('cart two'), cart('pay three')];
  const key = 'api|GET /api/cart|500';
  const { groups, verdict, verdictReasons } = run([issue('K', { title: /^pay/ })], tests);
  assert.deepEqual(groups.map((group) => [group.key, group.knownIssue?.id ?? null, group.testIds.length]), [[key, null, 1], [`${key}|K`, 'K', 2]]);
  assert.deepEqual(groups.map((group) => group.baseId), [groupId(key), groupId(key)]);
  assert.deepEqual(groups.map((group) => group.id), [groupId(key), groupId(`${key}|K`)]);
  assert.equal(verdict, 'needs-attention');
  assert.deepEqual(verdictReasons, ['1 failed test in 1 group without a known issue']);
  assert.equal(run([], tests).groups.length, 1);
});

test('two issues in one group make two known groups', () => {
  const { groups, verdict } = run([issue('A', { title: /^a/ }), issue('B', { title: /^b/ })], [cart('a1'), cart('b1'), cart('b2')]);
  assert.deepEqual(groups.map((group) => group.knownIssue?.id), ['B', 'A']);
  assert.equal(verdict, 'known-only');
});

test('an issue that matches the whole group wins over an earlier one that matches a part', () => {
  const { groups } = run([issue('part', { title: /^a/ }), issue('all', { endpoint: /cart/ })], [cart('a1'), cart('b1')]);
  assert.deepEqual(groups.map((group) => [group.knownIssue?.id, group.key]), [['all', 'api|GET /api/cart|500']]);
});

test('groups without a known issue come first, even when they are smaller', () => {
  const other = record({ title: 'z', failure: attempt(TEXT.value()) });
  const { groups } = run([issue('K', { endpoint: /cart/ })], [cart('a'), cart('b'), other]);
  assert.deepEqual(groups.map((group) => group.knownIssue?.id ?? null), [null, 'K']);
});

test('a known issue never hides that a run is incomplete', () => {
  assert.equal(run([issue('K', { title: /pay/ })], [cart('pay'), record({ status: 'not-run' })]).verdict, 'incomplete');
});

test('pages and Markdown name the known issue, and the page lists expired ones', () => {
  const issues = [issue('K', { title: /pay/ }, { title: '<b>Cart</b>', url: 'https://x.test/1' }), issue('old', { title: /x/ }, { expires: '2026-12-31' })];
  const result = run(issues, [cart('pay')]);
  const page = runPage(result);
  assert.match(page, /Known issue[^\n]*<a href="https:\/\/x\.test\/1">K: &#60;b&#62;Cart/);
  assert.match(page, /Expired known issues[\s\S]*old: Issue old \(expired on 2026-12-31\)/);
  assert.match(groupMarkdown(result, result.groups[0]!), /\*\*Known issue:\*\* K: &lt;b\\>Cart&lt;\/b\\> \(https:\/\/x\.test\/1\)/);
  assert.match(summaryMarkdown(result), /\(known issue K\)/);
});
