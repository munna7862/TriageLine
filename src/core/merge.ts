import type { RunFile, RunInfo, TestRecord, TestStatus } from '../types.ts';

/** The result of `mergeRuns` has this shard number: it stands for all of them. */
export const ALL_SHARDS = 0;

const WORST_RUNNER: RunInfo['runnerStatus'][] = ['missing', 'interrupted', 'timedout', 'failed', 'passed'];
const WORST_TEST: TestStatus[] = ['failed', 'interrupted', 'not-run', 'blocked', 'flaky', 'passed', 'skipped'];

/** Makes one run of the files of its shards (7.8). Throws one sentence when they do not belong together. */
export function mergeRuns(files: RunFile[]): RunFile {
  if (files.length === 0) throw new Error('There is no run to merge.');
  sameFor(files, 'suites', (run) => run.suite);
  sameFor(files, 'commits', (run) => run.sha ?? 'not known');
  sameFor(files, 'CI runs', (run) => run.ci?.runId ?? 'none');
  sameFor(files, 'numbers of shards', (run) => String(run.shard?.total ?? 'none'));
  const [only] = files;
  const total = only!.run.shard?.total;
  if (total === undefined) {
    if (files.length === 1) return only!;
    throw new Error(`These ${files.length} files have no shard information, so they are separate runs. Give each run its own suite name and publish it alone.`);
  }

  // When only failed shards are run again, the newer file wins.
  const byShard = new Map<number, RunFile>();
  for (const file of files) {
    const number = file.run.shard!.current;
    const other = byShard.get(number);
    if (!other || Date.parse(file.run.startedAt) > Date.parse(other.run.startedAt)) byShard.set(number, file);
  }
  const shards = [...byShard.values()].sort((a, b) => a.run.shard!.current - b.run.shard!.current);
  const runs = shards.map((file) => file.run);
  const first = shards[0]!;
  const start = Math.min(...runs.map((run) => Date.parse(run.startedAt)));
  const end = Math.max(...runs.map((run) => Date.parse(run.startedAt) + run.durationMs));
  const ci = runs.flatMap((run) => run.ci ?? []).reduce<RunInfo['ci']>((best, item) => (best && best.attempt >= item.attempt ? best : item), null);
  return {
    ...first,
    run: {
      ...first.run,
      startedAt: new Date(start).toISOString(),
      durationMs: end - start,
      runnerStatus: WORST_RUNNER.find((status) => runs.some((run) => run.runnerStatus === status))!,
      shard: { current: ALL_SHARDS, total },
      missingShards: Array.from({ length: total }, (_, index) => index + 1).filter((number) => !byShard.has(number)),
      ci,
    },
    globalErrors: [...new Set(shards.flatMap((file) => file.globalErrors))],
    tests: mergeTests(shards.flatMap((file) => file.tests)),
  };
}

/** The tests of a setup project run in every shard. Each counts once, with its worst result. */
function mergeTests(tests: TestRecord[]): TestRecord[] {
  const byId = new Map<string, TestRecord>();
  for (const test of tests) {
    const other = byId.get(test.id);
    if (!other || WORST_TEST.indexOf(test.status) < WORST_TEST.indexOf(other.status)) byId.set(test.id, test);
  }
  return [...byId.values()];
}

function sameFor(files: RunFile[], what: string, read: (run: RunInfo) => string): void {
  const values = [...new Set(files.map((file) => read(file.run)))];
  if (values.length > 1) throw new Error(`These files have different ${what}: ${values.join(', ')}.`);
}
