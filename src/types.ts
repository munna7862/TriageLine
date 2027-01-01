/** Shared types. Copied from docs/PLAN.md section 6, which explains each rule. */

export type TestStatus =
  | 'passed' | 'failed' | 'flaky' | 'skipped' | 'blocked' | 'not-run' | 'interrupted';

export type Cause = 'product' | 'environment' | 'test-code' | 'test-data' | 'unknown';

/** One failed API call seen by the evidence fixture. Path is normalised; no query, headers or body. */
export interface FailedCall {
  method: string;
  origin: string;
  path: string;              // /api/orders/:id
  status: number | null;     // null when there was no response
  failure: string | null;    // net::ERR_FAILED
}

/** Content of the attachment named "triageline-evidence" (application/json). */
export interface Evidence { schemaVersion: 1; calls: FailedCall[]; dropped: number; page: PageClue | null }

/** What the page looked like at the end of a failed attempt (7.11). Never the snapshot itself. */
export interface PageClue {
  path: string | null;       // normalised, no query; null when several pages were open
  heading: string | null;    // null when several pages were open
  near: { kind: 'present' | 'similar'; role: string; name: string } | null;
}

export interface Location { file: string; line: number }   // file is repo-relative, forward slashes

/** The attempt that decides the test: the last attempt that has errors. */
export interface FailedAttempt {
  retry: number;
  status: string;            // failed | timedOut | interrupted | passed (for a test.fail() that passed)
  error: ParsedError | null; // null only for a test.fail() that passed
  otherErrors: string[];     // headlines of further errors in the same attempt
  steps: string[];           // titles of test.step only, last 10, masked
  calls: FailedCall[] | null; // null = the evidence fixture was not used; [] = used, nothing failed
  callsDropped: number;
  page: PageClue | null;     // null = no fixture, clues switched off, or no open page
}

export interface ParsedError {
  text: string;              // cleaned and masked, at most 2000 characters
  headline: string;          // at most 200 characters
  location: Location | null;
  locator: string | null;
  matcher: string | null;    // toHaveText
  action: string | null;     // click, goto
  expected: string | null;
  received: string | null;
  netCode: string | null;    // ERR_CONNECTION_REFUSED, ECONNREFUSED
  netTarget: string | null;  // origin or host:port
  httpStatus: number | null; // the 5xx a check received (7.2); kept when values are hidden
  elementFound: boolean;     // the locator matched something at least once
  signals: ('strict-mode' | 'not-found')[];   // read from the full text; kept when values are hidden
}

export interface Diagnosis {
  cause: Cause;
  lean: Cause | null;        // a hint for unknown causes, never counted as named
  rule: string;              // id from section 7.3
  reason: string;            // one plain sentence
  nextStep: string;          // one plain sentence
}

export interface TestRecord {
  id: string;                // TestCase.id
  title: string;             // describe titles and test title joined with " › "
  project: string;
  file: string;              // the spec file (location of the suite of type 'file'), repo-relative
  line: number | null;       // null when the test is declared in another file, such as a helper
  status: TestStatus;
  durationMs: number;        // all attempts
  attempts: number;
  retryMs: number;           // test time lost to retries (7.13)
  failure: FailedAttempt | null;   // set for failed and flaky
  diagnosis: Diagnosis | null;     // set by analyse() for failed and flaky; null in run.json
}

export interface RunInfo {
  suite: string;             // [A-Za-z0-9._-]{1,60}
  startedAt: string;         // ISO, UTC
  durationMs: number;
  playwrightVersion: string | null;   // null when no results were produced
  runnerStatus: 'passed' | 'failed' | 'timedout' | 'interrupted' | 'missing';
  /** current is 0 in a merged run: all shards. */
  shard: { current: number; total: number } | null;
  missingShards: number[];
  ci: { runId: string; attempt: number; runNumber: number; workflow: string; url: string } | null;
  branch: string | null;
  sha: string | null;
  repository: string | null; // owner/name, used for source links
  workingDir: string;        // folder Playwright was started in, repo-relative; '' for the root
  configArg: string | null;  // config path relative to workingDir; null for playwright.config.* in workingDir
}

/** triageline-results/run.json */
export interface RunFile {
  schemaVersion: 1;
  tool: string;              // package version
  run: RunInfo;
  globalErrors: string[];    // masked
  /** Reporter options that decide about the result. The commands cannot read playwright.config.ts. */
  options?: { minTests?: number; reportUrl?: string };
  tests: TestRecord[];
}

export interface FailureGroup {
  id: string;                // first 10 hex characters of sha1(key)
  baseId: string;            // the same without the known-issue suffix; history compares this
  key: string;
  title: string;
  diagnosis: Diagnosis;      // of the group's first test
  knownIssue: { id: string; title: string; url: string | null } | null;
  testIds: string[];
}

export type Verdict = 'passed' | 'known-only' | 'needs-attention' | 'incomplete';

/** What is published. It is frozen: later rule changes never rewrite old runs. */
export interface AnalysedRun {
  schemaVersion: 1;
  tool: string;
  run: RunInfo;
  verdict: Verdict;
  verdictReasons: string[];
  counts: Record<TestStatus, number> & { total: number };
  groups: FailureGroup[];
  globalErrors: string[];
  tests: TestRecord[];       // failure is null except for failed and flaky tests
  expiredKnownIssues: string[];
  knownIssues: { id: string; title: string; url: string | null; file: string | null; testTitle: string | null; expires: string }[];
                             // all active ones, so another suite can rebuild this suite's pages
  reportUrl: string | null;  // placeholders already filled in
}
