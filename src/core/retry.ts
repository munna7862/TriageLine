import type { TestStatus } from '../types.ts';

/**
 * Test time lost to retries (7.13). A flaky test lost its failed attempts;
 * a failed test lost every attempt after the first.
 */
export function retryTime(status: TestStatus, attempts: { durationMs: number; asExpected: boolean }[]): number {
  const lost =
    status === 'flaky' ? attempts.filter((attempt) => !attempt.asExpected) : status === 'failed' ? attempts.slice(1) : [];
  return lost.reduce((sum, attempt) => sum + attempt.durationMs, 0);
}
