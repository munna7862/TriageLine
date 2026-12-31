import type { RunInfo, TestStatus } from '../types.ts';

export interface StatusInput {
  /** TestCase.outcome() */
  outcome: 'skipped' | 'expected' | 'unexpected' | 'flaky';
  expectedStatus: string;
  /** The last TestResult, or null when the test has none. */
  last: { status: string; workerIndex: number } | null;
}

/** One status for every test (7.1). The order of the rules matters. */
export function testStatus({ outcome, expectedStatus, last }: StatusInput, runnerStatus: RunInfo['runnerStatus']): TestStatus {
  if (outcome === 'flaky') return 'flaky';
  if (outcome === 'unexpected') return 'failed';
  if (outcome === 'expected') return 'passed';
  if (expectedStatus === 'skipped') return 'skipped';
  if (!last) return 'not-run';
  if (last.status === 'interrupted') return 'interrupted';
  // A test that was running at the global timeout can end as skipped. It had a worker; a blocked test has -1.
  if (last.status === 'skipped' && runnerStatus === 'timedout' && last.workerIndex >= 0) return 'interrupted';
  return 'blocked';
}
