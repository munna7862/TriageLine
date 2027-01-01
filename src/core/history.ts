import { createHash } from 'node:crypto';
import type { AnalysedRun, FailureGroup, RunInfo, TestRecord } from '../types.ts';
import { compareText } from './group.ts';
import { compilePattern } from './match.ts';
import { retryLosses } from './retry.ts';

const COMPARED_RUNS = 30;
/** With fewer earlier runs, nobody can say that a group is new. */
export const ENOUGH_RUNS = 3;
const UNSEEN_RUNS = 5;
const WEEK = 7 * 86_400_000;

/** The published name of a run (plan section 6). */
export function runKey({ startedAt, ci }: Pick<RunInfo, 'startedAt' | 'ci'>): string {
  const time = `${startedAt.slice(0, 19).replace(/[-:]/g, '')}Z`;
  return ci ? `${time}-${ci.runId}-${ci.attempt}` : `${time}-local-${createHash('sha1').update(startedAt).digest('hex').slice(0, 6)}`;
}

/** Oldest first. The same order for every publisher. */
export function sortRuns(runs: AnalysedRun[]): AnalysedRun[] {
  return [...runs].sort((a, b) => compareText(a.run.startedAt, b.run.startedAt) || compareText(runKey(a.run), runKey(b.run)));
}

const isComplete = (run: AnalysedRun) => run.verdict !== 'incomplete';
const didRun = (test: TestRecord) => test.status === 'passed' || test.status === 'failed' || test.status === 'flaky';
const lastComplete = (runs: AnalysedRun[]) => runs.filter(isComplete).slice(-COMPARED_RUNS);

/** All runs of a suite, and those on the branch of its latest run. Oldest first. */
export function suiteRuns(suite: string, runs: AnalysedRun[]): { all: AnalysedRun[]; branch: AnalysedRun[] } {
  const all = sortRuns(runs.filter((run) => run.run.suite === suite));
  return { all, branch: all.filter((run) => run.run.branch === all.at(-1)!.run.branch) };
}

/** The up to 30 complete runs of the same suite and branch before this one. An earlier attempt of the same CI run is no earlier run. */
export function earlierRuns(current: AnalysedRun, runs: AnalysedRun[]): AnalysedRun[] {
  const { suite, branch } = current.run;
  const same = sortRuns(runs.filter((run) => run.run.suite === suite && run.run.branch === branch));
  const at = same.findIndex((run) => runKey(run.run) === runKey(current.run));
  const { ci } = current.run;
  return lastComplete((at === -1 ? same : same.slice(0, at)).filter((run) => !ci || run.run.ci?.runId !== ci.runId));
}

export interface GroupHistory {
  /** In how many of `runs` earlier runs the group was seen. */
  seen: number;
  runs: number;
  /** When the first of these runs started. */
  first: string | null;
}

/** A group that was split by a known issue is still the same group, so the base id counts. */
export function groupHistory({ baseId }: FailureGroup, earlier: AnalysedRun[]): GroupHistory {
  const seen = earlier.filter((run) => run.groups.some((group) => group.baseId === baseId));
  return { seen: seen.length, runs: earlier.length, first: seen[0]?.run.startedAt ?? null };
}

export interface FlakyHistory {
  id: string;
  title: string;
  project: string;
  file: string;
  flaky: number;
  ran: number;
  /** Test time lost in the runs in which it was flaky. */
  retryMs: number;
}

/** Tests that were flaky in the last 30 complete runs and ran in at least 3 of them. The most expensive first. */
export function flakyHistory(runs: AnalysedRun[]): FlakyHistory[] {
  const byId = new Map<string, FlakyHistory>();
  for (const test of lastComplete(runs).flatMap((run) => run.tests.filter(didRun))) {
    const { id, title, project, file } = test;
    const before = byId.get(id) ?? { flaky: 0, ran: 0, retryMs: 0 };
    const isFlaky = test.status === 'flaky';
    byId.set(id, { id, title, project, file, flaky: before.flaky + Number(isFlaky), ran: before.ran + 1, retryMs: before.retryMs + (isFlaky ? test.retryMs : 0) });
  }
  return [...byId.values()]
    .filter((test) => test.flaky > 0 && test.ran >= ENOUGH_RUNS)
    .sort((a, b) => b.retryMs - a.retryMs || b.flaky / b.ran - a.flaky / a.ran || compareText(a.title, b.title) || compareText(a.id, b.id));
}

/** Test time lost in the 7 days up to the latest run. Incomplete runs lost time too, so they count. */
export function retriesOfLastWeek(runs: AnalysedRun[]): { runs: number; losses: ReturnType<typeof retryLosses> } {
  const latest = Math.max(...runs.map((run) => Date.parse(run.run.startedAt)));
  const week = runs.filter((run) => Date.parse(run.run.startedAt) >= latest - WEEK);
  return { runs: week.length, losses: retryLosses(week.flatMap((run) => run.tests)) };
}

/** Passed and flaky tests, as a share of the tests that ran. Null when none ran. */
export function passRate({ counts: { passed, flaky, failed } }: Pick<AnalysedRun, 'counts'>): number | null {
  const ran = passed + flaky + failed;
  return ran === 0 ? null : (passed + flaky) / ran;
}

export function passRates(runs: AnalysedRun[]): { run: AnalysedRun; rate: number }[] {
  return lastComplete(runs).flatMap((run) => {
    const rate = passRate(run);
    return rate === null ? [] : [{ run, rate }];
  });
}

/**
 * Known issues of the latest run that matched nothing in the last 5 complete runs, although tests
 * in their file or with their title ran in each of them. Runs from before the entry existed prove
 * nothing. A flaky test may still hit the problem on its first attempt, and a test that failed under
 * another known issue may match this one too.
 */
export function unseenIssues(runs: AnalysedRun[]): AnalysedRun['knownIssues'] {
  const last = runs.filter(isComplete).slice(-UNSEEN_RUNS);
  const latest = runs.at(-1);
  if (!latest || last.length < UNSEEN_RUNS) return [];
  return latest.knownIssues.filter(({ id, file, testTitle }) => {
    if (file === null && testTitle === null) return false;
    const [filePattern, titlePattern] = [file, testTitle].map((text) => (text === null ? null : compilePattern(text)));
    const covers = (test: TestRecord) => filePattern?.test(test.file) !== false && titlePattern?.test(test.title) !== false;
    return last.every((run) => {
      const covered = run.tests.filter((test) => didRun(test) && covers(test));
      const known = new Set(run.groups.flatMap((group) => (group.knownIssue ? group.testIds : [])));
      return run.knownIssues.some((issue) => issue.id === id) && covered.length > 0 && covered.every((test) => test.status !== 'flaky' && !known.has(test.id)) && !run.groups.some((group) => group.knownIssue?.id === id);
    });
  });
}

export interface SharedGroup {
  group: FailureGroup;
  runs: { run: AnalysedRun; group: FailureGroup }[];
}

/** Groups that are in the latest run of more than one suite. Largest first. */
export function sharedGroups(latest: AnalysedRun[]): SharedGroup[] {
  const byId = new Map<string, SharedGroup['runs']>();
  for (const run of latest) {
    // A group that is known in part has two entries with one base id.
    const seen = new Set<string>();
    for (const group of run.groups) {
      if (seen.has(group.baseId)) continue;
      seen.add(group.baseId);
      byId.set(group.baseId, [...(byId.get(group.baseId) ?? []), { run, group }]);
    }
  }
  return [...byId.values()].filter((runs) => runs.length > 1).map((runs) => ({ group: runs[0]!.group, runs }))
    .sort((a, b) => b.runs.length - a.runs.length || compareText(a.group.title, b.group.title) || compareText(a.group.baseId, b.group.baseId));
}
