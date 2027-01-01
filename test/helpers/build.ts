import { NO_MASK_OPTIONS } from '../../src/core/text.ts';
import { parseError } from '../../src/core/parse.ts';
import type { FailedAttempt, FailedCall, Location, RunFile, RunInfo, TestRecord } from '../../src/types.ts';

export const call = (status: number | null, path = '/api/cart', failure = status === null ? 'net::ERR_FAILED' : null): FailedCall =>
  ({ method: 'GET', origin: 'http://localhost', path, status, failure });

/** A failed attempt with a real error text. */
export function attempt(message: string | null, options: Partial<FailedAttempt> & { location?: Location } = {}): FailedAttempt {
  const { location = null, ...rest } = options;
  return {
    retry: 0, status: message === null ? 'passed' : 'failed', error: message === null ? null : parseError({ message }, location, NO_MASK_OPTIONS),
    otherErrors: [], steps: [], calls: [], callsDropped: 0, page: null, ...rest,
  };
}

let nextId = 1;
export function record(options: Partial<TestRecord> = {}): TestRecord {
  const id = `t${nextId++}`;
  return {
    id, title: id, project: '', file: 'tests/a.spec.ts', line: 1, status: options.failure ? 'failed' : 'passed',
    durationMs: 100, attempts: 1, retryMs: 0, failure: null, diagnosis: null, ...options,
  };
}

export function runFile(tests: TestRecord[] = [], run: Partial<RunInfo> = {}, globalErrors: string[] = []): RunFile {
  return {
    schemaVersion: 1, tool: '0', globalErrors, tests,
    run: {
      suite: 'default', startedAt: '2027-01-01T00:00:00.000Z', durationMs: 1, playwrightVersion: '1.66.1', runnerStatus: tests.some((test) => test.status === 'failed') ? 'failed' : 'passed',
      shard: null, missingShards: [], ci: null, branch: null, sha: null, repository: null, workingDir: '', configArg: null, ...run,
    },
  };
}

/** Texts in the form Playwright prints them. */
export const TEXT = {
  mismatch: (locator = "getByTestId('total')", expected = '"$20"', received = '"$0"', matcher = 'toHaveText') =>
    `Error: expect(locator).${matcher}(expected) failed\n\nLocator:  ${locator}\nExpected: ${expected}\nReceived: ${received}\nTimeout:  500ms\n\nCall log:\n  - waiting for ${locator}\n    6 × locator resolved to <p>$0</p>`,
  notFound: (locator = "getByRole('link', { name: 'Gone' })") =>
    `Error: expect(locator).toBeVisible() failed\n\nLocator: ${locator}\nExpected: visible\nTimeout: 500ms\nError: element(s) not found\n\nCall log:\n  - waiting for ${locator}`,
  missing: (locator = "getByRole('button', { name: 'Pay now' })", action = 'click') =>
    `TimeoutError: locator.${action}: Timeout 500ms exceeded.\nCall log:\n  - waiting for ${locator}\n`,
  notReady: (locator = "getByRole('button', { name: 'Go' })") =>
    `TimeoutError: locator.click: Timeout 500ms exceeded.\nCall log:\n  - waiting for ${locator}\n    - locator resolved to <button disabled>Go</button>\n`,
  strict: (locator = "getByRole('button', { name: 'Buy' })") =>
    `Error: locator.click: Error: strict mode violation: ${locator} resolved to 2 elements:\n    1) <button>Buy</button>\n`,
  strictExpect: (locator = "getByRole('button', { name: 'Buy' })") =>
    `Error: expect(locator).toHaveText(expected) failed\n\nLocator: ${locator}\nExpected: "Buy"\nError: strict mode violation: ${locator} resolved to 2 elements:\n`,
  value: (expected = '1', received = '2') => `Error: expect(received).toBe(expected) // Object.is equality\n\nExpected: ${expected}\nReceived: ${received}`,
  refused: (address = 'http://localhost:4999/') => `Error: page.goto: net::ERR_CONNECTION_REFUSED at ${address}`,
  noBrowser: "Error: browserType.launch: Executable doesn't exist at /x/chrome",
};
