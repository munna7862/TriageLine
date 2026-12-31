import assert from 'node:assert/strict';
import { test } from 'node:test';
import { retryTime } from '../src/core/retry.ts';
import { testStatus, type StatusInput } from '../src/core/status.ts';
import type { RunInfo, TestStatus } from '../src/types.ts';

const last = (status: string, workerIndex = 0) => ({ status, workerIndex });

/** The rows of the first table in plan section 3. */
const ROWS: [string, StatusInput, RunInfo['runnerStatus'], TestStatus][] = [
  ['passed', { outcome: 'expected', expectedStatus: 'passed', last: last('passed') }, 'passed', 'passed'],
  ['failed', { outcome: 'unexpected', expectedStatus: 'passed', last: last('failed') }, 'failed', 'failed'],
  ['timed out', { outcome: 'unexpected', expectedStatus: 'passed', last: last('timedOut') }, 'failed', 'failed'],
  ['failed, then passed', { outcome: 'flaky', expectedStatus: 'passed', last: last('passed') }, 'passed', 'flaky'],
  ['test.skip', { outcome: 'skipped', expectedStatus: 'skipped', last: last('skipped') }, 'passed', 'skipped'],
  ['test.skip, never reached', { outcome: 'skipped', expectedStatus: 'skipped', last: null }, 'failed', 'skipped'],
  ['later test in a failed serial block', { outcome: 'skipped', expectedStatus: 'passed', last: last('skipped', -1) }, 'failed', 'blocked'],
  ['never started', { outcome: 'skipped', expectedStatus: 'passed', last: null }, 'failed', 'not-run'],
  ['running at Ctrl+C', { outcome: 'skipped', expectedStatus: 'passed', last: last('interrupted') }, 'interrupted', 'interrupted'],
  ['running at the global timeout', { outcome: 'skipped', expectedStatus: 'passed', last: last('skipped', 0) }, 'timedout', 'interrupted'],
  ['blocked in a run with a global timeout', { outcome: 'skipped', expectedStatus: 'passed', last: last('skipped', -1) }, 'timedout', 'blocked'],
  ['test.fail() that failed', { outcome: 'expected', expectedStatus: 'failed', last: last('failed') }, 'passed', 'passed'],
  ['test.fail() that passed', { outcome: 'unexpected', expectedStatus: 'failed', last: last('passed') }, 'failed', 'failed'],
];
for (const [name, input, runner, expected] of ROWS) {
  test(`status: ${name} is ${expected}`, () => assert.equal(testStatus(input, runner), expected));
}

test('retry time: a flaky test lost its failed attempts', () => {
  assert.equal(retryTime('flaky', [{ durationMs: 30, asExpected: false }, { durationMs: 40, asExpected: false }, { durationMs: 5, asExpected: true }]), 70);
});
test('retry time: a failed test lost every attempt after the first', () => {
  assert.equal(retryTime('failed', [30, 40, 50].map((durationMs) => ({ durationMs, asExpected: false }))), 90);
});
test('retry time: 0 for a passed test and for a failed test without retries', () => {
  assert.equal(retryTime('passed', [{ durationMs: 30, asExpected: true }]), 0);
  assert.equal(retryTime('failed', [{ durationMs: 30, asExpected: false }]), 0);
});
