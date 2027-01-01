/** Says whether a run can be scored at all. A score of a broken run would look like a real one. */
import type { Cause, TestRecord } from '../src/types.ts';
import { CAUSES } from './score.ts';

export type Truth = Record<string, { cause: Cause; why: string }>;

/** What is wrong with a run of the blind set, in plain words. Empty when it fits truth.json. */
export function blindProblems(tests: TestRecord[], truth: Truth, globalErrors: string[]): string[] {
  const problems = globalErrors.map((error) => `Error outside the tests: ${error}`);
  for (const [title, { cause }] of Object.entries(truth)) {
    // `unknown` is an answer of Triageline, never what is really wrong.
    if (!CAUSES.includes(cause) || cause === 'unknown') problems.push(`${title}: "${cause}" is no cause`);
    const own = tests.filter((test) => test.title === title);
    if (own.length > 1) problems.push(`${title}: ran ${own.length} times`);
    if (!own.some((test) => test.diagnosis)) problems.push(`${title}: did not fail`);
  }
  for (const test of tests) {
    if (!Object.hasOwn(truth, test.title)) problems.push(`${test.title}: is not in truth.json`);
    if (test.failure?.error?.text.includes('browserType.launch')) problems.push(`${test.title}: the browser did not start`);
  }
  return problems;
}

/** Plan section 9.2: about 40 faults and 20 failures. Something else means that the script is wrong. */
export function heldoutProblems({ applicable, failures }: { applicable: number; failures: number }): string[] {
  const check = (what: string, actual: number, expected: number) =>
    (Math.abs(actual - expected) > expected * 0.15 ? [`${actual} ${what}, expected about ${expected}`] : []);
  return [...check('applicable faults', applicable, 40), ...check('failures', failures, 20)];
}
