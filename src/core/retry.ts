import type { TestRecord, TestStatus } from '../types.ts';

/**
 * Test time lost to retries (7.13). A flaky test lost its failed attempts;
 * a failed test lost every attempt after the first.
 */
export function retryTime(status: TestStatus, attempts: { durationMs: number; asExpected: boolean }[]): number {
  const lost =
    status === 'flaky' ? attempts.filter((attempt) => !attempt.asExpected) : status === 'failed' ? attempts.slice(1) : [];
  return lost.reduce((sum, attempt) => sum + attempt.durationMs, 0);
}

/** Test time lost to retries in one run (7.13). Null when there was none. */
export function retryLosses(tests: Pick<TestRecord, 'status' | 'retryMs'>[]): { total: number; flaky: number; failed: number } | null {
  const sum = (status: TestStatus) => tests.reduce((ms, test) => ms + (test.status === status ? test.retryMs : 0), 0);
  const flaky = sum('flaky');
  const failed = sum('failed');
  return flaky + failed === 0 ? null : { total: flaky + failed, flaky, failed };
}
