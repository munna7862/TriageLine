/** What the published runs say about a group, a test or a known issue (docs/PLAN.md 7.7 and 7.13). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyse, DEFAULT_SETTINGS } from '../src/core/analyse.ts';
import { earlierRuns, flakyHistory, groupHistory, retriesOfLastWeek, runKey, sharedGroups, sortRuns, suiteRuns, unseenIssues } from '../src/core/history.ts';
import type { KnownIssue } from '../src/core/known.ts';
import { compilePattern } from '../src/core/match.ts';
import { historyText } from '../src/page/format.ts';
import type { AnalysedRun, RunInfo, TestRecord } from '../src/types.ts';
import { attempt, call, record, runFile, TEXT } from './helpers/build.ts';

const DAY = 86_400_000;
/** Day 0 is 2027-01-01. */
const day = (number: number) => new Date(Date.UTC(2027, 0, 1) + number * DAY).toISOString();
const failing = () => record({ id: 'cart', title: 'cart', failure: attempt(TEXT.missing(), { calls: [call(500)] }) });
const passing = (id = 'cart') => record({ id, title: id });
const run = (number: number, tests: TestRecord[] = [passing()], info: Partial<RunInfo> = {}, knownIssues: KnownIssue[] = []): AnalysedRun =>
  analyse(runFile(tests, { startedAt: day(number), branch: 'main', ...info }), { ...DEFAULT_SETTINGS, knownIssues });
const textFor = (current: AnalysedRun, all: AnalysedRun[]) => historyText(groupHistory(current.groups[0]!, earlierRuns(current, [...all, current])));
const many = (count: number, make: (index: number) => AnalysedRun = (index) => run(index)) => Array.from({ length: count }, (_, index) => make(index));

test('run key: start, CI run and attempt, or a short hash outside CI', () => {
  const ci = { runId: '77', attempt: 2, runNumber: 1, workflow: 'w', url: 'u' };
  assert.equal(runKey(run(0, [], { startedAt: '2027-01-02T03:04:05.678Z', ci }).run), '20270102T030405Z-77-2');
  const local = [runKey(run(0, [], { startedAt: '2027-01-02T03:04:05.678Z' }).run), runKey(run(0, [], { startedAt: '2027-01-02T03:04:05.679Z' }).run)];
  assert.match(local[0]!, /^20270102T030405Z-local-[0-9a-f]{6}$/);
  assert.notEqual(local[0], local[1]);
});

test('a group without enough history is not called new', () => {
  assert.equal(textFor(run(50, [failing()]), []), 'Not enough history yet (0 of 3 complete runs)');
  assert.equal(textFor(run(50, [failing()]), many(2)), 'Not enough history yet (2 of 3 complete runs)');
  assert.equal(textFor(run(50, [failing()]), many(3)), 'New: not seen in the last 3 complete runs');
  assert.equal(textFor(run(50, [failing()]), [run(1, [failing()]), run(2)]), 'Seen in 1 of the last 2 complete runs, first on 2027-01-02');
});

test('only the last 30 runs count', () => {
  const since = (index: number) => many(31, (number) => run(number, number === index ? [failing()] : undefined));
  assert.equal(textFor(run(50, [failing()]), since(0)), 'New: not seen in the last 30 complete runs');
  assert.equal(textFor(run(50, [failing()]), since(1)), 'Seen in 1 of the last 30 complete runs, first on 2027-01-02');
  assert.equal(textFor(run(50, [failing()]), many(31, (number) => run(number, [failing()]))), 'Seen in 30 of the last 30 complete runs, first on 2027-01-02');
});

test('later runs, other branches, other suites and incomplete runs do not count', () => {
  const others = [
    run(60, [failing()]), run(1, [failing()], { branch: 'feature' }), run(2, [failing()], { suite: 'other' }),
    run(3, [failing()], { runnerStatus: 'interrupted' }), run(4, [failing()], { branch: null }),
  ];
  assert.equal(textFor(run(50, [failing()]), others), 'Not enough history yet (0 of 3 complete runs)');
  assert.equal(textFor(run(50, [failing()]), [...others, ...many(3)]), 'New: not seen in the last 3 complete runs');
});

test('an earlier attempt of the same CI run is no earlier run', () => {
  const ci = (runId: string, attempt: number) => ({ ci: { runId, attempt, runNumber: 1, workflow: 'w', url: 'u' } });
  const first = run(49, [failing()], ci('7', 1));
  assert.equal(textFor(run(50, [failing()], ci('7', 2)), [...many(3), first]), 'New: not seen in the last 3 complete runs');
  assert.equal(textFor(run(50, [failing()], ci('8', 1)), [...many(3), first]), 'Seen in 1 of the last 4 complete runs, first on 2027-02-19');
});

test('a group that is marked as known later is not new', () => {
  const issue: KnownIssue = { id: 'K', title: 'K', url: null, file: null, testTitle: 'cart', expires: '2027-12-31', match: { title: /^cart$/ } };
  const split = run(50, [failing(), { ...failing(), id: 'b', title: 'b' }], {}, [issue]);
  const earlier = many(3, (index) => run(index, [failing()]));
  assert.equal(split.groups.length, 2);
  for (const group of split.groups) assert.equal(historyText(groupHistory(group, earlierRuns(split, [...earlier, split]))), 'Seen in 3 of the last 3 complete runs, first on 2027-01-01');
});

test('runs are sorted by time, whatever their order', () => {
  const list = sortRuns([run(2), run(0), run(1)]);
  assert.deepEqual(list.map((item) => item.run.startedAt), [day(0), day(1), day(2)]);
});

const flaky = (id: string, retryMs: number) => record({ id, title: id, status: 'flaky', failure: attempt(TEXT.value()), retryMs });

test('flaky share: only runs in which the test ran, at least three of them', () => {
  const runs = many(10, (index) => run(index, [
    passing('always fine'),
    index < 2 ? flaky('sometimes', 1000) : index < 5 ? passing('sometimes') : record({ id: 'sometimes', title: 'sometimes', status: 'skipped' }),
    ...(index < 2 ? [flaky('twice', 9000)] : []),
  ]));
  assert.deepEqual(flakyHistory(runs).map(({ title, flaky: times, ran, retryMs }) => [title, times, ran, retryMs]), [['sometimes', 2, 5, 2000]]);
});

test('flaky tests are sorted by lost time, then by share', () => {
  const runs = many(4, (index) => run(index, [
    index < 1 ? flaky('slow', 5000) : passing('slow'),
    index < 1 ? flaky('rare', 1000) : passing('rare'),
    index < 2 ? flaky('often', 500) : passing('often'),
  ]));
  assert.deepEqual(flakyHistory(runs).map((item) => item.title), ['slow', 'often', 'rare']);
});

test('flaky history looks at the last 30 complete runs', () => {
  const runs = [run(0, [flaky('old', 1)]), ...many(30, (index) => run(index + 1, [passing('old')]))];
  assert.deepEqual(flakyHistory(runs), []);
  const incomplete = many(3, (index) => run(index, [flaky('a', 1)], { runnerStatus: 'interrupted' }));
  assert.deepEqual(flakyHistory(incomplete), []);
});

test('retry time of the last 7 days counts every run, back from the latest one', () => {
  const lost = (number: number, info: Partial<RunInfo> = {}) => run(number, [flaky('a', 100), record({ id: 'b', failure: attempt(TEXT.value()), retryMs: 10 })], info);
  const runs = [lost(0), lost(3), lost(4, { runnerStatus: 'interrupted' }), run(5), lost(10)];
  assert.deepEqual(retriesOfLastWeek(runs), { runs: 4, losses: { total: 330, flaky: 300, failed: 30 } }, 'day 3 is exactly 7 days before day 10');
  assert.deepEqual(retriesOfLastWeek([lost(0), run(20)]), { runs: 1, losses: null });
});

const issue = (change: Partial<KnownIssue> = {}): KnownIssue => {
  const entry = { id: 'K', title: 'Cart', url: null, file: 'a.spec.ts', testTitle: null, expires: '2027-12-31', ...change };
  return { ...entry, match: { error: /Timeout/, ...(entry.file ? { file: compilePattern(entry.file) } : {}), ...(entry.testTitle ? { title: compilePattern(entry.testTitle) } : {}) } };
};
const unseen = (runs: AnalysedRun[]) => unseenIssues(runs).map(({ id }) => id);

test('a known issue that stopped appearing is listed', () => {
  const quiet = (index: number) => run(index, undefined, {}, [issue()]);
  const seen = (index: number) => run(index, [failing()], {}, [issue()]);
  assert.deepEqual(unseen(many(5, quiet)), ['K']);
  assert.deepEqual(unseen([seen(0), ...many(5, (index) => quiet(index + 1))]), ['K']);
  assert.deepEqual(unseen([seen(1), ...many(4, (index) => quiet(index + 2))]), [], 'seen in the last 5 runs');
  assert.deepEqual(unseen(many(4, quiet)), [], 'only 4 runs');
  assert.deepEqual(unseen([...many(4, quiet), run(9, undefined, { runnerStatus: 'interrupted' }, [issue()])]), [], 'only 4 complete runs');
  assert.deepEqual(unseen([...many(4, quiet), run(4, [flaky('a', 1)], {}, [issue()])]), [], 'a flaky test may still hit it');
});

test('a known issue is not listed when its test failed under another known issue', () => {
  const other: KnownIssue = { id: 'A', title: 'A', url: null, file: null, testTitle: 'cart', expires: '2027-12-31', match: { title: /^cart$/ } };
  const runs = many(5, (index) => run(index, [failing()], {}, [other, issue()]));
  assert.equal(runs[0]!.groups[0]!.knownIssue?.id, 'A');
  assert.deepEqual(unseen(runs), []);
});

test('a known issue whose tests did not run is not listed', () => {
  const list = (tests: () => TestRecord[], change: Partial<KnownIssue> = {}) => unseen(many(5, (index) => run(index, tests(), {}, [issue(change)])));
  assert.deepEqual(list(() => [record({ file: 'tests/a.spec.ts', status: 'skipped' }), record({ file: 'tests/b.spec.ts' })]), []);
  assert.deepEqual(list(() => [record({ title: 'x' })], { testTitle: 'cart' }), []);
  assert.deepEqual(list(() => [record({ title: 'cart' })], { testTitle: 'cart' }), ['K']);
  assert.deepEqual(list(() => [passing()], { file: null }), [], 'no file and no title: nothing to check');
});

test('runs from before the entry existed say nothing about it', () => {
  assert.deepEqual(unseen([...many(4, (index) => run(index, [failing()])), run(5, undefined, {}, [issue()])]), []);
  assert.deepEqual(unseen([...many(5, (index) => run(index, undefined, {}, [issue()])), run(6)]), [], 'removed from the latest run');
});

test('a suite is judged by the branch of its latest run', () => {
  const runs = [run(0), run(1, undefined, { branch: 'feature' }), run(2), run(3, undefined, { suite: 'other' })];
  const { all, branch } = suiteRuns('default', runs);
  assert.deepEqual([all.length, branch.length], [3, 2]);
});

test('groups in the latest run of more than one suite are found', () => {
  const ui = run(1, [failing(), record({ failure: attempt(TEXT.value()) })], { suite: 'ui' });
  const api = run(2, [failing()], { suite: 'api' });
  assert.deepEqual(sharedGroups([ui, api]).map(({ group, runs }) => [group.title, runs.map((item) => item.run.run.suite)]), [['GET /api/cart answered 500', ['ui', 'api']]]);
  assert.deepEqual(sharedGroups([ui]), []);
});
