/** Compares an analysed run with what is really wrong, for all three sets (docs/PLAN.md section 9). */
import { clueText } from '../src/core/clue.ts';
import type { AnalysedRun, Cause, TestRecord, TestStatus } from '../src/types.ts';

export interface Expected {
  /** What is really wrong. */
  truth: Cause;
  status: TestStatus;
  rule: string | null;
  cause: Cause | null;
  /** Tests with the same label must be one group; null means in no group. */
  group: string | null;
  /** Statuses or failure texts that the stored calls must have, in this order. */
  evidence?: string[];
  locator?: string;
  locationFile?: string;
  /** The sentence about the page. */
  clue?: string;
}

/** Every difference in plain words. Empty when the run is exactly as expected. */
export function compare(run: AnalysedRun, expected: Record<string, Expected>): string[] {
  const differences: string[] = [];
  const check = (title: string, what: string, actual: unknown, wanted: unknown) => {
    if (JSON.stringify(actual) !== JSON.stringify(wanted)) differences.push(`${title}: ${what} is ${JSON.stringify(actual)}, expected ${JSON.stringify(wanted)}`);
  };
  const groupOf = new Map(run.groups.flatMap((group) => group.testIds.map((id) => [id, group.id] as const)));
  const byTitle = new Map(run.tests.map((test) => [test.title, test]));
  if (byTitle.size !== run.tests.length) differences.push('Two tests have the same title');
  for (const title of byTitle.keys()) if (!expected[title]) differences.push(`${title}: not listed in expected.json`);

  const labelOf = new Map<string, string>();
  const idOf = new Map<string, string>();
  for (const [title, want] of Object.entries(expected)) {
    const test = byTitle.get(title);
    if (!test) {
      differences.push(`${title}: did not run`);
      continue;
    }
    check(title, 'status', test.status, want.status);
    check(title, 'rule', test.diagnosis?.rule ?? null, want.rule);
    check(title, 'cause', test.diagnosis?.cause ?? null, want.cause);
    if (want.evidence) check(title, 'evidence', test.failure?.calls?.map((call) => call.failure ?? String(call.status)) ?? null, want.evidence);
    if (want.locator) check(title, 'locator', test.failure?.error?.locator ?? null, want.locator);
    if (want.locationFile) check(title, 'location', test.failure?.error?.location?.file ?? null, want.locationFile);
    if (want.clue) check(title, 'clue', clueText([test]), want.clue);

    const id = groupOf.get(test.id) ?? null;
    if (id === null || want.group === null) {
      check(title, 'group', id, want.group);
      continue;
    }
    if ((labelOf.get(id) ?? want.group) !== want.group) differences.push(`${title}: is in one group with "${labelOf.get(id)}", expected "${want.group}"`);
    if ((idOf.get(want.group) ?? id) !== id) differences.push(`${title}: is not in one group with the other tests of "${want.group}"`);
    labelOf.set(id, want.group);
    idOf.set(want.group, id);
  }
  return differences;
}

export interface Score {
  failures: number;
  named: number;
  right: number;
  /** Named, but wrong. */
  wrong: { title: string; truth: Cause; cause: Cause }[];
  /** truth → cause → number of tests */
  table: Map<Cause, Map<Cause, number>>;
}

/** Named means that the cause is not `unknown`. `lean` never counts. */
export function score(tests: TestRecord[], truthOf: (test: TestRecord) => Cause): Score {
  const result: Score = { failures: 0, named: 0, right: 0, wrong: [], table: new Map() };
  for (const test of tests) {
    if (!test.diagnosis) continue;
    const { cause } = test.diagnosis;
    const truth = truthOf(test);
    result.failures += 1;
    const row = result.table.get(truth) ?? new Map<Cause, number>();
    row.set(cause, (row.get(cause) ?? 0) + 1);
    result.table.set(truth, row);
    if (cause === 'unknown') continue;
    result.named += 1;
    if (cause === truth) result.right += 1;
    else result.wrong.push({ title: test.title, truth, cause });
  }
  return result;
}

export const percent = (part: number, whole: number) => (whole === 0 ? 'no cases' : `${((100 * part) / whole).toFixed(1)}%`);
export const CAUSES: Cause[] = ['product', 'environment', 'test-code', 'test-data', 'unknown'];

export function formatScore({ failures, named, right, wrong, table }: Score): string {
  const row = (cells: (string | number)[]) => cells.map((cell, index) => String(cell).padEnd(index === 0 ? 14 : 13)).join('').trimEnd();
  return [
    `Precision: ${percent(right, named)} (${right} of ${named} named causes are right)`,
    `Coverage:  ${percent(named, failures)} (${named} of ${failures} failures got a name)`,
    '',
    row(['really ↓', ...CAUSES.map((cause) => (cause === 'unknown' ? '(no name)' : cause))]),
    ...CAUSES.filter((truth) => table.has(truth)).map((truth) => row([truth, ...CAUSES.map((cause) => table.get(truth)!.get(cause) ?? 0)])),
    ...wrong.map((test) => `WRONG ${test.title}: named ${test.cause}, really ${test.truth}`),
  ].join('\n');
}
