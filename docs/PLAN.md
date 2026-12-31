# Triageline: end-to-end build plan

Date: 2026-12-31 · Status: ready to build, after three rounds of independent review (section 14) · Owner: Munna (github.com/munna7862)

"Triageline" is a working name. Task T0.1 checks that it is free.

---

## 0. How to use this file

**For the owner.** Create an empty folder, put this file in it, open Claude Code there, and paste:

```text
Read Triageline-End-to-End-Plan.md completely before doing anything.
Goal: build Triageline exactly as the plan describes, one sprint at a time.
Start with Sprint 0. Follow section 4 (working rules). At the end of each sprint,
run its gate, run the independent review in Appendix B, fix what it finds,
show me the results, then stop and wait for my go-ahead.
```

**For the agent.** This file is the only brief you need. Where it gives an exact name, shape or rule, use it. Where it is silent, pick the simplest option that satisfies the requirements in section 2.3 and record it in `docs/DECISIONS.md`. Section 13 lists the only things that need the owner.

---

## 1. Goal

Any Playwright repository can install one npm package, add one reporter line, and get a page that answers three questions after every run:

1. **What failed?** Failures with the same cause appear as one group, not as a long list of tests.
2. **Why, and how sure are we?** Each group is named product, environment or test code when there is evidence. Otherwise it says **To investigate**. It never guesses silently.
3. **Is it new?** The page shows whether a group is new, how often it came back, and whether it is a known issue.

There is no server, database, account or paid service. History lives in the user's own repository on GitHub Pages.

**What makes it different:** the accuracy of the cause names is measured on failures whose real cause is known, and the result is published with its counts.

### 1.1 Success measures for version 0.1

| # | Measure | Target |
|---|---|---|
| M1 | Named causes that are right, on the blind set (9.3) and on the API fault set (9.2), reported separately | at least 90% on each, with the counts shown |
| M2 | Share of those failures that get a named cause | reported, no target, so nobody is tempted to guess |
| M3 | Seeded failures grouped exactly as listed in `bench/tune/expected.json` | 100% |
| M4 | Files changed to adopt it in an existing repository | the Playwright config, the shared fixture files, `package.json` and its lockfiles, `.gitignore`, an optional Triageline config, and the workflow. No spec files |
| M5 | Runtime dependencies | 0 |

---

## 2. Scope

### 2.1 In scope for 0.1
- Playwright Test for Node.js, version 1.56 or newer, on Node 22.18 or newer, on Linux, Windows and macOS.
- Chromium is the verified browser. Firefox and WebKit runs must work without errors, but their network errors end up as "To investigate", because only Chromium's `net::ERR_` texts can decide a cause (7.3).
- Reporter, optional evidence fixture, CLI, HTML report, sharded runs, history on a GitHub Pages branch, known issues, custom rules.
- Page clues for missing elements, a re-run command for each group, and the time lost to retries (7.11 to 7.13).

### 2.2 Out of scope for 0.1
Do not build these in 0.1, even if they look easy (section 10 has the 0.2 roadmap): AI analysis, other test frameworks, Allure or JUnit input, creating GitHub or Jira issues, Slack or Teams messages, a hosted service, evidence from tests that call APIs through axios or other non-Playwright clients, linking failures to code changes, screenshots or traces inside the page, automatic quarantine.

### 2.3 Requirements

| ID | Requirement | Proved by |
|---|---|---|
| R1 | One reporter line gives a working local report with no config file | T1.7, T3.4 |
| R2 | The reporter never changes the test run's result or crashes it | T1.1 |
| R3 | Every test ends in exactly one status from section 7.1 | T1.1 |
| R4 | A run that did not finish or did not start is never shown as passed | T1.1, T1.5, T2.4 |
| R5 | Failures are grouped by section 7.4; unrelated failures are not merged | T1.5 |
| R6 | Causes follow section 7.3; no evidence means "To investigate" | T1.4 |
| R7 | Each group shows the reason and the evidence behind its cause | T1.6 |
| R8 | Failed browser API calls are recorded when the evidence fixture is used | T1.3 |
| R9 | No request or response bodies, headers, cookies or query strings are stored | T1.2, T1.3 |
| R10 | Secrets, e-mail addresses and local paths are masked in every stored text | T1.2 |
| R11 | Sharded runs merge into one run, and a missing shard is reported | T2.1 |
| R12 | Known issues match, expire, and are listed when they stop appearing | T2.2, T2.3 |
| R13 | History shows new, returning and flaky | T2.3 |
| R14 | Two suites can publish at the same time without losing a run | T2.5 |
| R15 | Publishing touches only its own folder and never force-pushes | T2.5 |
| R16 | The page works offline, on a phone, in dark mode and by keyboard | T1.6 |
| R17 | Text from tests can never run as code in the page | T1.6 |
| R18 | Works and type-checks in ESM and CommonJS projects, and on Windows | T0.3, T3.4 |
| R19 | Accuracy is measured on failures not used to write the rules | T3.1, T3.2 |
| R20 | It runs in automation-frameworks and buggy-books without spec changes | T2.6 |
| R21 | A missing element comes with a clue about the page, and the clue never changes the cause or the group | T1.8 |
| R22 | Each group has a command that re-runs all its tests. It may run a few others | T1.8 |
| R23 | The report shows the test time lost to retries | T1.8, T2.3 |

---

## 3. Facts already checked

These were run on 2026-12-31 with **Playwright 1.63.0, Node 22, Linux, Chromium**. Do not re-research them, but keep them true with tests, because Playwright releases often change error text.

**Reporter**
1. `TestResult.errors[]` holds `message` (with ANSI colours), `stack` and `location`. A thrown non-Error has `value` instead of `message`.
2. `errors[].location` points to the deepest frame in the user's own code. A failure inside a page object points to the page object file, not the spec.
3. When a test hits its timeout, `errors[0]` is only `Test timeout of 900ms exceeded.` with no location. The useful error is `errors[1]`.
4. `TestCase.id` is the same across shards, folders and machines for the same file path, title and project.
5. `FullConfig.rootDir` is the **test directory**, not the repository root.
6. `FullConfig.shard` is `{ current, total }` or `null`. A shard can hold 0 tests and still pass.
7. `npx playwright test --list` also calls `onBegin` and `onEnd`: status `passed`, tests present, no results at all.

**Test states**

| Situation | `outcome()` | `expectedStatus` | Last result |
|---|---|---|---|
| Passed / failed | `expected` / `unexpected` | `passed` | `passed` / `failed` or `timedOut` |
| Failed, then passed on retry | `flaky` | `passed` | `passed` |
| `test.skip`, `test.fixme`, or skip inside the test | `skipped` | `skipped` | `skipped`, or none if never reached |
| Later test in a failed `describe.serial`, or after a failed `beforeAll` | `skipped` | `passed` | `skipped` |
| Never started (`--max-failures`, global timeout, Ctrl+C) | `skipped` | `passed` | no results |
| Running when Ctrl+C was pressed | `skipped` | `passed` | `interrupted` |
| Running when the global timeout hit | `skipped` | `passed` | can be `skipped`, but with `workerIndex` 0 or higher; a blocked test has -1 |
| Depends on a setup project that failed | `skipped` | `passed` | no results |
| `test.fail()` that failed | `expected` | `failed` | `failed` |
| `test.fail()` that passed | `unexpected` | `failed` | `passed`, with no errors |

**Broken runs**

| Situation | `FullResult.status` | Tests | `onError` text |
|---|---|---|---|
| Import error in a spec | `failed` | 0 | `Error: Cannot find module …` |
| `webServer` did not start | `failed` | 0 | `Error: Process from config.webServer was not able to start …` |
| No matching tests | `failed` | 0 | `Error: No tests found` |
| `--max-failures` reached | `failed` | all | `Testing stopped early after 1 maximum allowed failures.` |
| Global timeout | `timedout` | all | `Timed out waiting 3s for the test suite to run` |
| Ctrl+C | `interrupted` | all | none |

If the Playwright config file itself has a syntax error, reporters are never loaded and no file is written.

An error thrown inside a reporter's `onEnd` turns exit code 0 into 1, so the reporter must catch everything itself.

**Evidence fixture**
1. Overriding the `context` fixture, listening to `response` and `requestfailed`, and calling `testInfo.attach(name, { body })` after `use()` works. The attachment reaches the reporter as `attachments[].body`, and `testInfo.status` is already `failed` at that point.
2. Because `context` is only created when a test asks for it, API-only tests do not open a browser.
3. It combines with other fixtures through `mergeTests`, including Proofline's.
4. An ESM-only package with an `exports` map works from both an ESM and a CommonJS Playwright project.
5. TypeScript projects with `module: commonjs` and no `moduleResolution` ignore `exports` and need `typesVersions`, otherwise type checking fails with TS2307. Both adoption repositories are like this.

**Page clues**
1. `page.locator('body').ariaSnapshot({ timeout: 1000 })`, called after `use()` in the `context` fixture, works after failed actions, failed `expect` calls and test timeouts. It took about 11 ms on a small page and 220 ms on a page with 3,000 rows.
2. `testInfo.errors` holds the failure at that point, with one exception: after a **test timeout** it holds only the timeout message, so the locator isn't known there yet. The page heading is still available.
3. Playwright's own `error-context` attachment is not a good source. Its layout differs between failed actions and failed `expect` calls, and with a second page open it showed the first page, not the one the test used.
4. The snapshot contains what users typed into fields. It must never be attached or stored.

**Re-run command.** Test arguments of `npx playwright test` are regular expressions, so replacing every unusual character with `.` finds the right file without any quoting. `nf/.id...x./b.c.spec.ts:4` found `nf/[id] (x)/b$c.spec.ts` line 4.

**Accuracy trial.** A prototype was run against Proofline's demo suite with Proofline's faults. Following section 9.2 exactly gives 42 planned faults (40 applicable) on 9 endpoints and 20 failures; 12 got a named cause and all 12 were right. The other 8 came from wrong data in a successful response and correctly said "To investigate". Every named case was a clear 500 or a dropped call, which is the easy case. This proves the method, not the final accuracy.

**Git publishing**
1. `git clone --depth 1 --filter=blob:none --sparse` plus `git sparse-checkout set <dir>` fetches only the needed folder and the root files. Local test repositories need a `file://` URL and `uploadpack.allowFilter=true`, because a plain path ignores both options.
2. `git ls-remote --exit-code <remote> refs/heads/<branch>` exits 2 when the branch is missing, and 128 when the remote cannot be reached. Only 2 may lead to creating the branch. Ask for `refs/heads/<branch>`: the short name also matches `foo/<branch>`.

---

## 4. Working rules

1. **One sprint at a time.** Finish the gate, run the review in Appendix B, fix the findings, report, then stop and wait for the owner.
2. **One branch and one pull request per sprint, at least one commit per task,** each with its tests. The owner merges at the gate. Use conventional commits, for example `feat(core): group failures by locator`.
3. **Test first for rules.** Every status, parsing, cause and grouping rule gets a failing test before the code.
4. **"Done" means a command proved it.** Paste the command and its last lines in `docs/STATUS.md`. Never write "done" or "verified" for something you did not run.
5. **Gates are machines, not promises.** CI must run everything in `npm run verify`. A sprint isn't finished while CI is red.
6. **Zero runtime dependencies.** Use `node:` built-ins. `@playwright/test` is a peer dependency. A new dev dependency needs a line in `docs/DECISIONS.md`.
7. **Private by default.** No telemetry. The only network use is `git` inside the `publish` command.
8. **Clean origin.** Use only this plan, the owner's public repositories named in section 5.4, and public documentation. Never add code, rules, names or data from an employer, even if the owner's machine has such a folder open.
9. **Never tune on the API fault set or the blind set.** Section 9 explains why.
10. **Works on Windows.** Use `node:path`, show forward slashes, and spawn Node or git directly. Never rely on a shell script.
11. **Do not** publish to npm, change repository settings, merge pull requests or push to `main` yourself. Those belong to the owner (section 13).

**TypeScript style.** Node 22.18+ runs `.ts` files directly, so use erasable syntax only (no `enum`, `namespace` or constructor parameter properties). Relative imports use the `.ts` extension. `tsc` builds `dist/` for publishing.

---

## 5. Architecture

### 5.1 Data flow

```text
 Playwright run
   ├─ evidence fixture (optional) ── attaches failed API calls to each failed attempt
   └─ reporter ── writes triageline-results/run.json
                     │  not sharded: also analyses it and writes report.html
                     │  sharded: `triageline merge` joins the shard files first
                     ▼
              analyse (status → parse → cause → group → known issues → verdict)
                     │
        ┌────────────┴─────────────┐
        ▼                          ▼
  triageline-results/        `triageline publish`
  report.html                <branch>:<dir>/data/runs/<suite>/<key>.json
  (one file, offline)        and the regenerated pages (history, new, flaky)
```

### 5.2 Repository layout

```text
src/types.ts                 all shared types (section 6)
src/config.ts                load and validate triageline.config.json
src/core/text.ts             strip colours, cut call logs, mask secrets, normalise
src/core/status.ts           test status (7.1)
src/core/parse.ts            error text → parsed error (7.2)
src/core/cause.ts            cause rules (7.3)
src/core/group.ts            grouping (7.4)
src/core/known.ts            known issues (7.6)
src/core/verdict.ts          run verdict (7.5)
src/core/analyse.ts          RunFile + config → AnalysedRun
src/core/merge.ts            join shard files (7.8)
src/core/history.ts          new, returning, flaky (7.7)
src/core/clue.ts             page clues (7.11)
src/core/rerun.ts            re-run commands (7.12)
src/page/*                   HTML pages as pure functions returning strings
src/publish/git.ts           publish to a branch (section 8)
src/playwright/index.ts      evidence fixture
src/playwright/reporter.ts   reporter
src/cli.ts                   report | merge | publish | check | init
test/                        unit tests with node:test, plus test/samples/
demo/                        small shop app and a passing suite
bench/tune/                  seeded failures and expected.json (9.1)
bench/heldout/               API fault set (9.2)
bench/blind/                 blind set, added in Sprint 3 (9.3)
scripts/                     smoke test, sample capture, screenshots
examples/                    GitHub Actions workflows
docs/                        PLAN.md (this file), STATUS.md, DECISIONS.md
AGENTS.md                    sections 4 and 5 in short form, plus the commands
```

Only `src/playwright/*` may import `@playwright/test`. Everything in `src/core` and `src/page` is a pure function of its input: no file access, clock or randomness. Pass the current time in.

### 5.3 Package

```jsonc
{
  "name": "triageline",                       // see T0.1
  "version": "0.0.0",
  "type": "module",
  "license": "MIT",
  "bin": { "triageline": "./dist/cli.js" },
  "exports": {
    "./playwright": { "types": "./dist/playwright/index.d.ts", "default": "./dist/playwright/index.js" },
    "./reporter":   { "types": "./dist/playwright/reporter.d.ts", "default": "./dist/playwright/reporter.js" }
  },
  "typesVersions": {                          // for CommonJS projects with the old module resolution
    "*": {
      "playwright": ["./dist/playwright/index.d.ts"],
      "reporter": ["./dist/playwright/reporter.d.ts"]
    }
  },
  "files": ["dist", "README.md", "LICENSE"],
  "engines": { "node": ">=22.18" },
  "peerDependencies": { "@playwright/test": ">=1.56.0" }
}
```

Required scripts:

| Script | Does |
|---|---|
| `test` | unit tests |
| `typecheck`, `build` | `tsc` |
| `prepare` | `npm run build`, so that installing from git also produces `dist/` |
| `demo` | the demo suite; all tests must pass |
| `bench:tune` | runs the seeds, compares with `expected.json`, exits 1 on any difference |
| `bench:heldout`, `bench:blind` | sections 9.2 and 9.3; not part of `verify` |
| `smoke` | installs the packed tarball into fresh ESM and CommonJS projects |
| `verify` | typecheck, unit tests, build, demo, `bench:tune` |

### 5.4 Code the owner already has

These public repositories belong to the owner. Copy ideas or small functions, and note the source in a comment.

| Repository and commit | Useful files |
|---|---|
| `munna7862/proofline` at `ed5af57366164ac0d0ca6060a9c42142e0a929cb` | `tsconfig*.json`; `src/util/normalize.ts` (`normalizePath`); `src/util/store.ts` (`displayPath`); `scripts/smoke-consumer.ts`; `AGENTS.md`; the report's look in `src/report/html.ts` |
| `munna7862/automation-frameworks` at `2d5b2b3bb1c5b5c94c0fbe781f0bd723ca6cd881` | `packages/playwright-utils/src/security/redact.ts` (masking); `scripts/analytics/compute-kpis.ts` (flakiness maths); `scripts/publish-gh-pages.sh` (retry timing) |
| `munna7862/buggy-books` at `2783a6c304f4d898daa227c5cc08441a7a7656ac` | adoption target only |

**Do not copy** `scripts/analytics/classify.ts` or `signature.ts`. They call every unknown error a product defect, and they group by the first error line only, so a wrong cart total and a wrong page heading become one group. Fixing those two problems is a reason this project exists.

---

## 6. Data contracts

`schemaVersion` starts at 1. A reader that meets another version skips the file and prints one line that names it.

```ts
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
```

**Run key:** `<startedAt as yyyyMMddTHHmmssZ>-<runId>-<attempt>`, or `<time>-local-<first 6 hex characters of sha1(startedAt)>` outside CI. It is the published file name. For a run without results, `startedAt` is the time of publishing.

**CI values** come from `GITHUB_RUN_ID`, `GITHUB_RUN_ATTEMPT`, `GITHUB_RUN_NUMBER`, `GITHUB_WORKFLOW`, `GITHUB_SERVER_URL`, `GITHUB_REPOSITORY`, `GITHUB_SHA`, and `GITHUB_HEAD_REF` or else `GITHUB_REF_NAME`. Outside GitHub, `ci` is null and branch and commit are read with `git`, or left null.

**Repo-relative paths:** walk up from the test file until a folder contains `.git` (a file or a folder); otherwise use the current directory. A path outside that root is stored as its base name only. Ignore an error location that isn't an existing file (errors inside `page.evaluate` report `eval at evaluate`). By default, the reporter puts `triageline-results/` in the Playwright config file's folder and reads `triageline.config.json` there. Its options `outputDir` and `configFile` change that; relative paths start at the config file's folder. The CLI looks in the current directory.

---

## 7. Behaviour

### 7.1 Test status

Apply in this order. The table in section 3 is the test data.

1. `outcome()` is `flaky` → `flaky`; `unexpected` → `failed`; `expected` → `passed`.
2. `expectedStatus` is `skipped` → `skipped`.
3. No results → `not-run`.
4. Last result is `interrupted` → `interrupted`. The same when the last result is `skipped`, the runner status is `timedout`, and that result's `workerIndex` is 0 or higher. A blocked test has -1.
5. Otherwise → `blocked`.

**When to write the run file**
- In `onBegin`, rename an old `run.json` and `report.html` to `*.previous`, so a crash cannot leave an old result behind.
- In `onEnd`, first check for a listing: status `passed`, at least one test, and no test has a result. For a listing, rename the old files back and write nothing. Otherwise write the new files and delete the `*.previous` ones.
- A shard with 0 tests is written.
- Wrap both in try/catch. On an error, print one warning line and leave the exit code alone. `printsToStdio()` returns `false`.

### 7.2 Reading an error

1. Take `message`, or `value` when there is no message. Strip ANSI codes.
2. The **primary error** is the first one that doesn't match `/^Test timeout of \d+ms exceeded/`. If all match, take the first.
3. Read the fields below from the **full** text, because the locator is sometimes only in the call log.
4. Then clean the text for storage:
   - Cut everything from the first line that matches `/^(Call log|Call Log|=+ logs =+):?/`. For `toBeOK()`, keep only the lines that start with `→` or `←`. Playwright prints **request headers, response headers and the response body** there.
   - Drop lines that match `/^\s+at /`.
   - Cut to 2000 characters.
5. **Mask every stored string,** not only `text`: headline, locator, expected, received, other errors, steps, test titles, call paths and global errors.
   - Remove query strings from URLs.
   - In JSON parse errors, replace the quoted text before `is not valid JSON` with `(content hidden)`, because it is part of a response body.
   - Mask bearer tokens, JWTs, `key=value` secrets, secret-looking JSON fields, e-mail addresses, and the user's own `redact` patterns.
   - Remove the repository root from paths, and replace the home folder with `~`.
6. With `storeValues: false`, `expected` and `received` are null and `text` is the headline only. If the headline was found by its `expect(` line, that line is used, never the custom message. This is needed because `toEqual` prints values as a diff, and strict-mode errors print page HTML.

Never store `TestError.snippet` or `stack`: they contain the user's source code and local paths.

| Field | How |
|---|---|
| `headline` | the first line that contains `expect(`; otherwise the first non-empty line. A custom `expect(x, 'message')` puts the message on line 1 |
| `matcher` | `/expect\((?:locator\|page\|received\|response)\)\.(?:not\.)?(\w+)/` |
| `action` | `/^\w*Error: (?:locator\|page\|frame\|apiRequestContext)\.(\w+):/` |
| `locator` | `/^Locator:\s+(.+)$/m`, then `/strict mode violation: (.+?) resolved to/`, then `/waiting for ((?:getBy\|locator\|frameLocator)\S.*?)(?: to be .*)?$/m` |
| `expected`, `received` | `/^Expected[^:\n]*:\s*(.+)$/m` and `/^Received[^:\n]*:\s*(.+)$/m` |
| `netCode` | `/net::(ERR_\w+)/` or `/\b(ECONNREFUSED\|ECONNRESET\|ENOTFOUND\|ETIMEDOUT\|EAI_AGAIN)\b/` |
| `netTarget` | origin of the first URL in the text; otherwise the first `host:port` |
| `elementFound` | the full text contains `locator resolved to` |
| `signals` | `strict-mode` when the full text contains `strict mode violation`; `not-found` when it contains `element(s) not found` |
| `httpStatus` | the first that applies: for `toBe`, `toEqual` or `toStrictEqual`, received is 500, 502, 503 or 504 and expected is 200, 201, 202 or 204, both without quotes; for `toBeOK`, a `← 5xx` line; `/status code (5\d\d)/`. Otherwise null |

(In the table, `\|` means a plain `|`.)

Appendix A has real messages. T1.2 captures the same set from Playwright 1.56.0 and from the newest version (1.66.0 on 10 December 2026) into `test/samples/<version>/`, and the parser must pass on both.

### 7.3 Cause rules

The first rule that matches wins.

**Decisive call** means the last entry in `calls`, after removing `ignoreEndpoints` matches, that either has status 500 or higher, or has no response and a failure text that starts with `net::ERR_` but isn't `net::ERR_ABORTED` (a request the page cancelled itself). Calls with a 4xx status are shown on the page but never decide a cause, because many tests expect them.

| # | Rule id | When | Cause |
|---|---|---|---|
| 1 | the user's rule id | a custom rule matches (7.6) | as configured |
| 2 | `passed-unexpectedly` | failed, last result `passed`, no errors | unknown |
| 3 | `browser-missing` | text matches `/Executable doesn't exist at/` | environment |
| 4 | `app-unreachable` | there is no matcher, and `netCode` is one of the connection codes below | environment |
| 5 | `strict-mode` | `signals` contains `strict-mode` | test-code |
| 6 | `api-no-response` | decisive call without a response | environment |
| 7 | `api-gateway` | decisive call with 502, 503 or 504 | environment |
| 8 | `api-5xx` | decisive call with any other status of 500 or higher | product |
| 9 | `status-5xx` | `httpStatus` is set | environment for 502, 503, 504; otherwise product |
| 10 | `undefined-name` | headline starts with `ReferenceError:` | test-code |
| 11 | `script-error` | headline starts with `TypeError:`, `SyntaxError:` or `RangeError:` | unknown, `lean: 'test-code'` |
| 12 | `visual` | text mentions `toHaveScreenshot`, `toMatchSnapshot` or `snapshot doesn't exist` | unknown |
| 13 | `element-not-ready` | there is an action and a locator, and `elementFound` is true | unknown |
| 14 | `element-missing` | there is a locator, `elementFound` is false, and either an action or the `not-found` signal | unknown, `lean: 'test-code'` |
| 15 | `value-mismatch` | there is a matcher | unknown |
| 16 | `unrecognised` | nothing else matched | unknown |

- Connection codes for rule 4: `ERR_CONNECTION_REFUSED`, `ERR_CONNECTION_RESET`, `ERR_CONNECTION_TIMED_OUT`, `ERR_NAME_NOT_RESOLVED`, `ERR_INTERNET_DISCONNECTED`, `ERR_ADDRESS_UNREACHABLE`, and the five Node codes in 7.2.
- `test-data` is never produced by a built-in rule in 0.1. Wrong test data and wrong product data look the same from a test, so only a custom rule can name it.
- `script-error` stays unknown on purpose. `response.json()` on an HTML error page gives a `SyntaxError`, a field missing from an API answer gives a `TypeError`, and `fetch` to a dead server gives `TypeError: fetch failed`. None of these is a mistake in the test.
- `element-missing` stays unknown on purpose. A renamed button and a button that the product lost look the same. The page says "To investigate, possibly test code".
- **Known limits,** also listed in the README: a failure that the test itself mocks (`page.route` with `abort()` or a 500) is named like a real one, and an unrelated failing call can get the blame. `ignoreEndpoints` helps with both.
- **Never add a fallback that names a cause.** A test must check that random text gives `unknown`.

Each rule has a fixed `reason` and `nextStep` text in `cause.ts`. Examples:

| Rule | Reason | Next step |
|---|---|---|
| `api-5xx` | `GET /api/cart answered 500 during the test.` | `Check the service behind GET /api/cart first.` |
| `element-not-ready` | `getByRole('button', { name: 'Go' }) was found, but the click did not finish. It may be disabled, hidden, covered, or waiting for something.` (with the real action name) | `Look at the page state at that moment.` |
| `element-missing` | `getByRole('button', { name: 'Pay now' }) never appeared, and no API call failed.` | `Open the page and check whether the element was renamed or is missing.` |
| `value-mismatch` | `The page showed "$0" but the test expected "$20", and no API call failed.` | `Check the data first, then the code that shows it.` |

Say "and no API call failed" only when `calls` is an empty list. When `calls` is null, say `API calls were not recorded for this test.` The fixture therefore attaches an empty list on a failed attempt with no failed calls.

### 7.4 Grouping

`file` below is the error location's file, or the test's file when there is no location. `place` is `TestRecord.title` when `file` is the test's own file, and otherwise the line number of the error location, so a shared page object still joins its tests.

| Rule | Key |
|---|---|
| custom rule | `rule\|<rule id>\|<METHOD path of the decisive call, or the locator, or the normalised headline>` |
| `app-unreachable` | `net\|<netCode>\|<netTarget>` |
| `browser-missing` | `browser` |
| `api-*` | `api\|<METHOD path>\|<status or failure>` |
| `strict-mode`, `element-missing`, `element-not-ready` | `loc\|<rule>\|<matcher or action>\|<locator>\|<file>` |
| `value-mismatch` with a locator | `val\|<matcher>\|<locator>\|<file>\|<place>` |
| `passed-unexpectedly` | `pass\|<test id>` |
| everything else | `msg\|<rule>\|<normalised headline>\|<file>\|<place>` |

- Digits inside quoted strings in a locator become `#`, so `'Order 123'` and `'Order 124'` match. `nth(1)` stays as it is.
- The normalised headline replaces URLs, UUIDs, long hex strings and numbers with placeholders.
- Two wrong values are only joined when they fail at the same place, because the same locator (for example a page heading) can be wrong for different reasons.
- When in doubt, split. Two groups for one cause cost a second look; one group for two causes hides a problem.
- Failed tests form groups. Flaky tests are listed separately with their own `diagnosis`, and are not part of a group.
- Order: groups without a known issue first, then by number of tests, then by title.
- Group title: the decisive call (`GET /api/cart answered 500`), or matcher and locator, or the headline.

### 7.5 Run verdict

Check in this order:

1. **`incomplete`** when any of these is true: runner status is `timedout`, `interrupted` or `missing`; there is a global error; a shard is missing; any test is `not-run` or `interrupted`; the total is below `minTests`; or the runner status is `failed` with no failed test, no flaky test and no global error.
2. **`needs-attention`** when a failed test is in a group without a known issue, or when the runner status is `failed` and there are only flaky tests (`--fail-on-flaky-tests`).
3. **`known-only`** when there are failures and all of them are known.
4. **`passed`** otherwise. Flaky tests do not change the verdict, but the count is always shown next to it.

`verdictReasons` lists every reason in plain words, for example `Shard 3 of 4 is missing` or `15 tests did not run`. An incomplete run still shows its groups.

`blocked` tests don't make a run incomplete, because the failure that blocked them is already shown. When a setup project fails, the tests that depend on it are `not-run`, so the run is `incomplete`. That is intended.

### 7.6 Configuration

Everything is optional. File: `triageline.config.json`. Section 6 says where the reporter and the CLI look for it.

```jsonc
{
  "suite": "nightly-ui",             // default "default"
  "minTests": 0,
  "storeValues": true,
  "pageClues": true,
  "ignoreEndpoints": ["/api/telemetry"],
  "redact": ["/ACCT-\\d+/"],
  "reportUrl": "https://example.github.io/report/{runNumber}/",   // {runId}, {runNumber}, {attempt}, {suite}
  "rules": [
    { "id": "maintenance", "match": { "error": "down for maintenance" },
      "cause": "environment", "reason": "The app showed its maintenance page." }
  ],
  "knownIssues": [
    { "id": "KI-1", "title": "Cart total ignores vouchers", "url": "https://github.com/o/r/issues/12",
      "match": { "file": "cart.spec.ts", "error": "toHaveText" }, "expires": "2027-03-31" }
  ]
}
```

- `match` accepts `error`, `endpoint`, `file` and `title`. At least one is required, and all that are given must match.
- A pattern is a case-insensitive substring. Written as `/…/flags` it is a regular expression. The longest allowed pattern is 300 characters.
- `error` is matched against the cleaned text, `endpoint` against `METHOD path` of the decisive call, and `ignoreEndpoints` against `METHOD origin+path`.
- In a rule, `reason` and `nextStep` are optional. Defaults: `Matched your rule <id>.` and `See your rule <id>.`
- Known issues are matched per test. A group is known only when every test in it matches the **same** issue. Otherwise the group is split into the known and the other tests, and the known part's key gets `|<issue id>` at the end. `baseId` stays the same.
- `expires` is required. From the day after that date, in UTC, the entry stops applying and is listed in the report.
- `title` is matched against `TestRecord.title`.
- With `pageClues: false` or `storeValues: false`, the reporter drops the page clue before writing.
- Reporter options: `suite`, `outputDir`, `configFile`, `reportUrl`, `minTests`, `storeValues` and `pageClues`, for example `['triageline/reporter', { suite: 'ui' }]`.
- Priority: reporter options and CLI flags, then `TRIAGELINE_SUITE` (suite name only), then the config file, then defaults.
- Playwright itself adds `configDir` and keys that start with `_` to the reporter options. Ignore those.
- All other unknown keys, bad patterns and wrong types are errors that name the key. The CLI exits 2. The reporter prints the error, uses the defaults and carries on.

### 7.7 History

Computed when the pages are built, from the published runs of the **same suite and branch**. `incomplete` runs are left out of the comparisons but stay in the list.

- **Group:** compare `baseId`. `New` when it is in none of the previous 30 runs. Otherwise `Seen in N of the last M runs, first on <date>`. With fewer than 3 earlier runs, show `Not enough history yet (N of 3 runs)` instead of `New`.
- **Flaky tests:** share of the last 30 runs in which the test was flaky, counting only runs where it ran. List tests with at least 3 runs, in the order from 7.13.
- **Known issue not seen:** no matching test in the last 5 complete runs, although the tests it covers ran. "Covers" means the `file` and `title` parts of the match. If the issue has neither, skip this check. Use the `knownIssues` list of the suite's latest run.

### 7.8 Merging shards

`triageline merge <folder…>` finds every `run.json` below the given folders.

- All files must have the same suite, commit and shard total. Otherwise exit 2 and name the difference.
- Two or more files without shard information are an error (exit 2): they are separate runs, for example an API job and a UI job, and need separate suites.
- No file at all is also exit 2.
- If two files are for the same shard, the one with the newer `startedAt` wins. This happens when only failed shards are re-run.
- `missingShards` lists the shard numbers without a file.
- `startedAt` is the earliest value, `durationMs` runs until the latest end, and `runnerStatus` is the worst (`interrupted`, then `timedout`, `failed`, `passed`). `ci.attempt` is the highest. `workingDir` and `configArg` come from the first shard.
- The result goes to `triageline-results/run.json` and `report.html`, or to `--out`.

### 7.9 CLI

| Command | Does | Exit code |
|---|---|---|
| `report [--input run.json] [--out dir]` | builds `report.html` again, for example after a config change | 0, or 2 on bad input |
| `merge <folder…> [--out dir]` | section 7.8 | 0, or 2 |
| `publish [--suite <name>] [--input run.json] [--branch gh-pages] [--dir triage] [--remote <url>] [--keep-days 90] [--dry-run]` | section 8 | 0, 1 when it could not push, 2 on bad input |
| `check [--input run.json]` | prints the verdict | 0 for `passed` and `known-only`, 1 for the other two, 2 without a file |
| `init` | prints the setup steps; writes nothing | 0 |

Every command except `init` also accepts `--config <file>`. `--suite` replaces the suite name stored in the run, and is required when there is no run file and no configured name.

In GitHub Actions, the reporter and `merge` also add a short Markdown summary to `GITHUB_STEP_SUMMARY`: verdict, counts, and up to 10 groups. A sharded reporter doesn't, because `merge` does.

The reporter prints one line, for example: `[triageline] 7 failed tests in 3 groups (2 named, 1 to investigate). Report: triageline-results/report.html`.

### 7.10 Pages

One set of functions builds every page, so the local and the published pages look the same.

| Page | Shows |
|---|---|
| Run (`report.html` and `runs/<suite>/<key>.html`) | verdict and reasons; counts; groups; flaky tests; blocked, not-run and interrupted tests; expired known issues; global errors |
| Suite (`suites/<suite>.html`) | the last runs with verdict and counts, a pass-rate line, flaky tests, time lost to retries, known issues not seen |
| Home (`index.html`) | one row per suite: latest verdict, counts, time, link. Groups that appear in the latest run of more than one suite are listed first |

**A group shows:** title, cause (or "To investigate", plus "possibly test code" when it leans), reason, page clue, next step, history text, known-issue link, the re-run command, and then its tests in a closed `<details>`: title, project, link to the source line on GitHub, error, expected and received, steps, API calls, and a link to the CI run and `reportUrl`. A "Copy as Markdown" button copies the group for an issue, including the re-run command. A second button copies only that command.

**Rules**
- Each page is one file without external requests. It works from `file://`.
- All data goes through one `escapeHtml` function. Links are allowed only for `https:`, `http:` and relative paths.
- A `Content-Security-Policy` meta tag: `default-src 'none'; style-src 'sha256-…'; script-src 'sha256-…'; img-src data:; base-uri 'none'; form-action 'none'`, with the real hashes of the page's one style and one script block. Don't use `style=` or `on…=` attributes; the policy blocks them.
- The page is readable and complete without JavaScript. The script only adds the filter and the copy button.
- Colour is never the only signal; every status also has a word.
- Light and dark follow the system. Text contrast is at least 4.5:1. Nothing scrolls sideways at 360 px.
- With 0 failures it says so plainly and still shows flaky, blocked and not-run counts.
- If one endpoint decides more than half of the failed tests and at least 5 of them, add: `If GET /api/x always fails, add it to ignoreEndpoints.`

### 7.11 Page clues

A missing element is the most common failure that ends as "To investigate". A clue makes the next step obvious. It is a hint only: it **never changes the cause, the lean, the rule or the group**, and it doesn't count in the accuracy numbers.

**Collecting, in the evidence fixture, only on a failed attempt**
1. Find the locator in `testInfo.errors` with the parser from 7.2.
2. Take `ariaSnapshot()` of `body` for each page that is still open, at most 5 pages and 1 second each. Ignore errors.
3. Compute the clue in memory and add it to the evidence attachment. Never attach, log or store the snapshot.

**Reading the snapshot.** Each line is `- role "name" [attributes]: text`. A line with special characters is wrapped in single quotes, with `''` for a quote. Names use backslash escapes.

**What was wanted.** Use the **last step** of the locator, ignoring `.first()`, `.last()`, `.nth()` and `.filter()` after it. It must be `getByRole(role, { name: '…' })`, `getByText('…')`, `getByLabel('…')` or `getByPlaceholder('…')`. An earlier step is only a container and never gives a clue: in `getByRole('row', { name: 'Order 12' }).getByRole('button')` the button is missing, not the row. Test ids, CSS locators and names given as a regular expression have no `near`, but still get the path and heading.

**Finding `near`.** Candidates are elements with the same role, or any element when no role was asked for. Only the quoted name counts, never the text after the colon, because that can be typed text. So `getByText` gets a clue only when an element has such a name.

**Typed text.** Collect the text after the colon of every `textbox`, `searchbox`, `spinbutton` and `combobox`, and drop any name or heading that contains one of these texts. A label with an input inside it has the typed value in its name.

Kinds:
- `present`: the same name, ignoring case and outer spaces.
- `similar`: compare lower-case text with punctuation removed. The edit similarity is `1 - distance / longer length`. If it is at least 0.8, use it. Otherwise the two names must share a whole word of 3 or more letters, and the score is the higher of the edit similarity and the shared-word share (`2 × shared ÷ all words`). It must be **above** 0.5.
- Never similar: names that differ only in digits, or where one has a word and the other its opposite: accept/reject, approve/reject, add/delete, add/remove, edit/delete, enable/disable, show/hide, open/close, in/out, next/previous, save/cancel.
- Score all candidates first. If another name is less than 0.1 behind the best one, even when it is itself at or below 0.5, there is no `near`. This doesn't apply to `present`, which always wins.

| Pair | Result |
|---|---|
| Pay now / Pay today | similar (0.56) |
| Log in / Login | similar (0.83) |
| Submit order / Cancel order | none (exactly 0.5) |
| Save / Same | none (no shared word) |

**Heading and path:** the first level 1 heading, otherwise the first heading. `path` is null when the address isn't `http:` or `https:`. Names and headings are masked like all text and cut to 80 characters.

**Shown only for** `element-missing` groups, taken from the first test that has a clue:

| Clue | Text |
|---|---|
| `similar` | `The page has a button named "Pay today". Was "Pay now" renamed?` |
| `present` | `A button named "Pay now" was on the page when the test ended. It may have appeared too late, or the locator looks in the wrong place.` |
| only heading or path | `The test was on "Sign in" (/login).` |

Leave out the missing part of the last text, and show nothing when both are missing. With several open pages, start with `One of the open pages has …`. After a test timeout, only the last row is possible, because the locator isn't known yet.

Known limit, also for the README: text typed into an editable heading can be stored.

### 7.12 Re-run command

Built from the published data, so it also works for old runs:

```text
npx playwright test [-c <configArg>] [--project="<name>" …] <file:line> …
```

- Use `TestRecord.file` and `line`, not the error location. Without a line, use the file alone.
- Files are relative to `workingDir`, with forward slashes. Remove leading `../` parts. Every character outside `A-Z a-z 0-9 / _ - :` becomes `.`, so no file needs quoting in Bash, PowerShell or cmd.
- The pattern isn't anchored, so `tests/a.spec.ts` also matches `mytests/a.spec.ts`. With several projects, every listed test runs in every listed project. Both are accepted.
- Put `configArg` in double quotes when it contains a space. If it has a character outside letters, digits, spaces and `/ \ _ - . :`, show no command.
- Add `--project` for each project in the group. If a project name has characters other than letters, digits, spaces, `_`, `-` and `.`, or if the name is empty, leave out all `--project` options.
- Remove duplicates. With more than 20 places, list the files without line numbers.
- When `workingDir` isn't the root, show `Run in <workingDir>:` above it.
- A line with several generated tests re-runs all of them. That is fine.
- A group without a file, such as a global error, has no command.

### 7.13 Time lost to retries

- `retryMs` of a flaky test: the duration of its failed attempts. Of a failed test: the duration of every attempt after the first. Otherwise 0.
- **Run page:** `Retries used 3 min 20 s of test time: 2 min on flaky tests, 1 min 20 s on failed tests.` Leave it out when it is 0.
- **Suite page:** the total for the last 7 days and the number of runs, and the time per flaky test in the last 30 runs. Sort flaky tests by this time, and use the flaky share for ties.
- Always say **test time**. With several workers, the run itself gets less than that longer.

---

## 8. Publishing

```text
<branch>/
├── .nojekyll                         only when Triageline creates the branch
└── <dir>/
    ├── index.html
    ├── suites/<suite>.html
    ├── runs/<suite>/<key>.html
    └── data/runs/<suite>/<key>.json  AnalysedRun; the only source of truth
```

Every page can be rebuilt from `data/`. That is what makes two publishers safe.

**Steps**
1. Read and analyse `run.json`. If the file is missing, publish an `incomplete` run with `runnerStatus: 'missing'`, no tests, and the reason `No results were produced`. This covers a job that died before the reporter could write.
2. Run `git ls-remote` as in section 3. Exit 0: clone the branch shallow and sparse, as in section 3. Exit 2: start an empty branch. Any other exit code: stop with exit 1.
3. Write the run's JSON file, delete runs older than `--keep-days`, and rebuild every page from `data/`.
4. Commit and push without force. Set `user.name` and `user.email` for this command only, because CI has none. If nothing changed, that is a success.
5. If the push is rejected, fetch the new tip, reset the temporary clone to it, and go back to step 3. Try up to 10 times, waiting a little longer each time with some randomness.
6. Delete the temporary folder, also after an error.

**Safety**
- `--dir` must be a relative path without `..`, and not empty. The suite name must match its pattern.
- Only `<dir>/` may be staged, plus `.nojekyll` on a new branch. Check this before the commit.
- Never delete a file outside `<dir>/data/runs`, `<dir>/runs` and `<dir>/suites`.
- The remote defaults to `git remote get-url origin`. When `GITHUB_TOKEN` is set and the remote is `https://github.com/…`, pass the login through git's `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_<n>` and `GIT_CONFIG_VALUE_<n>` environment variables. Key: `http.https://github.com/.extraheader`. Value: `AUTHORIZATION: basic <base64 of x-access-token:TOKEN>`. If `GIT_CONFIG_COUNT` is already set, add to it. Never put a token in an argument, a URL or the output.
- Print once: `Pages of a public repository are public. Error texts and API paths will be visible.`

**Workflow for one job** (`examples/github-actions.yml`)

```yaml
name: nightly
on:
  schedule: [{ cron: '0 2 * * *' }]
  workflow_dispatch:
permissions: { contents: read }
jobs:
  test:
    runs-on: ubuntu-latest
    permissions: { contents: write }      # to push the pages branch
    steps:
      - uses: actions/checkout@<sha>      # pin current releases by commit SHA
      - uses: actions/setup-node@<sha>
        with: { node-version: 22, cache: npm }
      - run: npm ci
      - run: npx playwright install --with-deps chromium
      - run: npx playwright test
      - name: Publish triage page
        if: always() && github.ref == 'refs/heads/main'
        run: npx --no-install triageline publish --suite nightly
        env: { GITHUB_TOKEN: '${{ github.token }}' }
```

`--no-install` matters: if `npm ci` failed, plain `npx` would download a package and run it with a write token.

**Workflow for shards** (`examples/github-actions-sharded.yml`): each shard uploads `triageline-results/` as `triageline-<n>` with `if: always()`. One later job, also `if: always()`, installs the project, downloads `triageline-*` into `shards/`, runs `npx --no-install triageline merge shards`, and then `publish`. The `publish` step has its own `if: always()`, so when every shard died and `merge` found nothing, `publish` still records the missing run. The folder isn't hidden, so the upload needs no extra option.

Pull requests from forks have no write token, so the examples publish only from `main`.

---

## 9. Measuring accuracy

**Named** means the cause isn't `unknown`. `lean` never counts.

- **Precision** = named and right ÷ named
- **Coverage** = named ÷ all failures

Always print the counts next to the percentage, plus a table of real cause against named cause.

### 9.1 Tuning set: `bench/tune`

A small shop app and one Playwright run with `retries: 1`, where each test breaks on purpose. `expected.json` lists, for every test title, `truth`, the expected `rule` and `cause`, the expected status, and a `group` label. The classifier must never read this file or any marker in the tests. For a test without a failure (the blocked one), `rule` and `cause` are null.

| Seed | What breaks | Truth | Expected rule |
|---|---|---|---|
| S01 | the cart API answers 500; two tests in two files | product | `api-5xx`, **one group** |
| S02 | an API test expects 200 and gets 500 | product | `status-5xx` |
| S03 | same, with `toBeOK()` | product | `status-5xx` |
| S04 | the page itself answers 500 | product | `api-5xx` |
| S05 | the cart API answers 503 | environment | `api-gateway` |
| S06 | the cart call is dropped | environment | `api-no-response` |
| S07 | `page.goto` to a closed port | environment | `app-unreachable` |
| S08 | a wrong locator in a page object; two tests in two files | test-code | `element-missing`, unknown, **one group** |
| S09 | a locator matches two buttons | test-code | `strict-mode` |
| S10 | the test uses a variable that doesn't exist | test-code | `undefined-name` |
| S11 | the API returns a wrong total with 200 | product | `value-mismatch`; S11, S12 and S16 are in one file, use the same locator, and stay **three groups** |
| S12 | the test expects an old price | test-data | `value-mismatch` |
| S13 | a harmless 404 call, plus a wrong locator | test-code | `element-missing`, **not** an API cause |
| S14 | a request cancelled with `AbortController`, plus a wrong locator | test-code | `element-missing`, **not** an API cause. The evidence must contain the `net::ERR_ABORTED` call. Navigating away does not create one |
| S15 | two different headings are wrong, same locator, same file | product | `value-mismatch`, **two groups** |
| S16 | a mismatch with a custom message | product | `value-mismatch`, with the locator found |
| S17 | a `test.fail()` that passes | test-code | `passed-unexpectedly` |
| S18 | expects a wrong plain value once, passes on retry | test-code | status `flaky`, diagnosis `value-mismatch`, no group |
| S19 | a serial block: the first test expects a wrong plain value, the second can't run | test-code | first `value-mismatch`, second is `blocked` |
| S20 | the test hits its timeout while waiting for a button | test-code | `element-missing`, location found |
| S21 | `throw 'plain string'` | test-code | `unrecognised` |
| S22 | a click on a disabled button | product | `element-not-ready` |
| S23 | a click on a button behind an overlay | product | `element-not-ready` |
| S24 | an API test calls `response.json()` on an HTML 500 page | product | `script-error`, unknown |
| S25 | an API answer lacks a field and the test reads inside it | product | `script-error`, unknown |
| S26 | the test calls `fetch` on a closed port | environment | `script-error`, unknown |
| S27 | the page has "Pay today", the test clicks "Pay now" | test-code | `element-missing`, clue `similar` |
| S28 | the test wants "Pay now" but is on the sign-in page | test-code | `element-missing`, clue with heading only |
| S29 | the button exists, but the locator looks inside another element | test-code | `element-missing`, clue `present` |

`expected.json` also lists the clue for S27 to S29. S27 to S29 arrive with T1.8, and the first 26 with T1.5.

### 9.2 API fault set: `bench/heldout`

This is a different app, written before Triageline existed: Proofline's demo shop and its suite, with Proofline's own faults. It checks that evidence is captured, ranked and named correctly in an app the rules were not written for.

The script does this:
1. Clone `munna7862/proofline` at the commit in section 5.4 into a temporary folder. Run `npm ci`, `npm run build` and `npx playwright install chromium` there.
2. Install Triageline's packed tarball there with `npm install --no-save`. There must be only one copy of `@playwright/test`, or Playwright refuses to run.
3. Add a file to the clone's `demo` folder that merges both fixtures with `mergeTests`, and point the `proofline-pw/playwright` import of the 16 demo specs to it. Replace the reporter `proofline-pw/reporter` in the demo config with Triageline's.
4. Run the suite twice from `demo/` with `--retries=0` and `PROOFLINE_MODE=record`, with a different `PROOFLINE_DIR` each time. Read `<PROOFLINE_DIR>/raw/network/*.json` from both.
5. Plan the faults with the clone's own code in `src/proof/plan.ts`: `planMutants(stableBaseline([run1, run2]), { operators: [all five], maxMutants: 200 })`. `stableBaseline` removes the tests that differ between the runs; one demo test is flaky on purpose. Drop the faults marked `notApplicable`.
6. For each fault, run its tests from `demo/` as `file:line` arguments with `--retries=0`, `PROOFLINE_MODE=mutant` and `PROOFLINE_MUTANT=<the fault as JSON>`.
7. Score every failed test.

| Proofline fault | Truth |
|---|---|
| `http-500` | product |
| `network-fail` | environment |
| `empty-json`, `shift-numbers`, `blank-strings` | product. The honest answer is usually `unknown`, which lowers coverage but not precision |

Expect about 42 faults (40 applicable), 19 or 20 failures and 12 named. A very different result means the harness is wrong, so check that first.

**State this limit wherever the number appears:** named cases in this set are only 500s and dropped calls, and it was tried once with a prototype before the build. It is a check of the machinery, not proof of general accuracy.

### 9.3 Blind set: `bench/blind`

This is the real accuracy test. In Sprint 3, a **new agent that has not seen the rules** writes 24 failing tests with their true causes, using the text in Appendix C. It gets the demo app and the meaning of the four causes, but not this plan, the Triageline package or the tuning set.

- Its tests and `truth.json` are committed **before** the first scoring run, so the order is visible in git.
- The scorer prints precision, coverage and the table for this set on its own.
- Before scoring, a second new agent checks each truth label against its test, without seeing Triageline's answers. Fix or drop wrong labels, and commit that before scoring.

### 9.4 Rules for both sets

- Run them for the first time only after `bench:tune` passes.
- Never change a rule because of one of their cases. If an answer is wrong, write a **new** seed for the general problem in `bench/tune`, fix it there, and record the change in `docs/DECISIONS.md`.
- After such a fix, the blind set is no longer blind. Have a new one written with Appendix C, and publish that result. Keep the first result in `docs/ACCURACY.md` too.
- Publish the real result, also when it is lower than hoped.

---

## 10. Sprints

Each task lists what must be true before it is ticked. Tests named here are the minimum.

### Sprint 0: Setup

- [ ] **T0.1 Name.** Run `npm view triageline`. A 404 means it is free. Also search GitHub and the web for a testing product with that name. If it is taken, offer the owner three free names. The owner's go-ahead for Sprint 0 counts as a yes to "Triageline" if it is free. *Accept:* the name is free, or the owner chose another. Use it everywhere, including the attachment, folder and variable names.
- [ ] **T0.2 Repository.** Create the layout in 5.2, `LICENSE` (MIT), `AGENTS.md`, `docs/PLAN.md` (this file), `docs/STATUS.md`, `docs/DECISIONS.md`, the tsconfig files and the scripts. The repository is public, so the adoption repositories' CI can install from it. *Accept:* `npm run verify` passes with one real unit test, and with `demo` and `bench:tune` as clearly named placeholders that Sprint 1 replaces.
- [ ] **T0.3 CI.** `verify` on Linux with the newest Playwright, `verify` on Linux with 1.56.0, and `verify` on Windows. Third-party actions pinned by SHA. *Accept:* all jobs are green on a pull request, and a deliberately failing test makes them red (then remove it).

**Gate 0:** CI is green on the pull request. The owner has made the CI jobs required for `main`.

### Sprint 1: Core

Result: a local report that groups and explains one run.

- [ ] **T1.1 Reporter and run file** (7.1, 6). *Accept:* tests for every row of both tables in section 3; `--list` writes nothing and keeps the previous result; a shard with 0 tests writes a file; a reporter that throws inside still leaves Playwright's exit code unchanged; paths are repo-relative with forward slashes.
- [ ] **T1.2 Reading errors** (7.2). Write `scripts/capture-samples.ts`, which runs a fixed set of failing tests and saves the raw errors. Run it with 1.56.0 and the newest version, and commit both sets. *Accept:* every sample gives the expected fields; masking tests cover a bearer token, a JWT, `password=`, a JSON secret, an e-mail address, a query string, a JSON parse error, a home folder path, and the headers and body that `toBeOK` prints, **in every stored field**, not only `text`; with `storeValues: false`, a `toEqual` diff and strict-mode HTML leave nothing behind, and every sample still gives the same rule.
- [ ] **T1.3 Evidence fixture** (3, 6). Record `fetch` and `xhr` calls with status 400 or higher or no response, and `document` responses with status 500 or higher. Keep the last 50 and count the rest. Attach only on a failed attempt. *Accept:* an integration test for a 500, a dropped call, a 404 and no failed calls; an API-only test opens no browser; a passing test has no attachment; the stored JSON has no query, header or body; an error inside the listeners never fails a test.
- [ ] **T1.4 Causes** (7.3, rules 2 to 16). *Accept:* one test per rule, order tests for each neighbouring pair that can both match, and a test that unknown text stays `unknown`.
- [ ] **T1.5 Grouping, verdict and seeds** (7.4, 7.5, 9.1). Build the demo app and all 26 seeds. *Accept:* verdict tests for every condition in 7.5; `bench:tune` matches `expected.json` exactly for status, rule, cause and grouping; precision on the tuning set is 100%; the script prints coverage.
- [ ] **T1.6 Run page** (7.10, without history and known issues, which come in Sprint 2). *Accept:* every group shows its reason, next step and evidence, and says when API calls were not recorded; Playwright tests open the generated file from disk and check: a test title of `<img src=x onerror=alert(1)>` shows as text; no request leaves the page; no sideways scroll at 360 px; all groups can be opened by keyboard; content is complete with JavaScript off; the CSP has no `unsafe-inline`. Save light, dark and phone screenshots, and look at them.
- [ ] **T1.7 Config, custom rules, `report`, `check`, `init`** (7.6 without known issues, 7.9). *Accept:* a custom rule wins over every built-in rule; a run without a config file works; each config error names its key; exit codes match the table.
- [ ] **T1.8 Page clues, re-run command and retry time** (7.11 to 7.13). The fields in section 6 exist from T1.1 on; this task fills `page` and uses all three on the run page. *Accept:*
  - Clues: S27 to S29 match `expected.json`; unit tests for the four pairs in 7.11, opposite and numbered names, a tie, a container step, a label with an input inside it, a quoted name, a regular expression, a test id, two open pages, a closed page and a test timeout; removing all clues leaves every cause and group unchanged; a value typed into a field appears nowhere in `triageline-results/` or in the attachment; `pageClues: false` and `storeValues: false` leave no clue.
  - Re-run: a test **runs** the command of three seed groups and checks that all tests of the group ran and that every extra test is explained by the rules in 7.12. Include a file with brackets, spaces and `$` in its path, a file outside `workingDir`, a test declared in a helper, two projects, and a config path with a space.
  - Retry time: tests for a flaky, a failed, a passed and a not-retried test.

**Gate 1:** `npm run verify` passes on all CI jobs. Show the owner the report for the tuning set.

### Sprint 2: Nightly view

Result: history on GitHub Pages, used by two real repositories.

- [ ] **T2.1 Merge** (7.8). *Accept:* tests for 4 shards, a missing shard, an empty shard, a re-run shard, mixed commits, two files without shard information, and no files; a real 2-shard Playwright run merged gives the same groups as the unsharded run.
- [ ] **T2.2 Known issues** (7.6). *Accept:* tests for each match field, expiry on the exact day, a group that is only partly known, and an invalid entry.
- [ ] **T2.3 History, suite page and home page** (7.7, 7.10). *Accept:* tests with 0, 2, 3 and 31 earlier runs; incomplete runs are left out of comparisons; another branch doesn't count; marking a returning group as known doesn't make it `New`; the flaky share is right for a test that ran in only some runs; the retry time for 7 days and for 30 runs is right; a known issue that stopped appearing is listed, and one whose tests didn't run is not.
- [ ] **T2.4 Missing results.** *Accept:* `publish` without a `run.json` adds an `incomplete` run, and the home page shows it; the sharded example does the same when no shard uploaded anything.
- [ ] **T2.5 Publish** (8). Test against local bare repositories, without a network. *Accept:* first publish creates the branch, also when two publishers do it at once; a branch with other content keeps every other file unchanged; it works without a git identity and with `GIT_CONFIG_COUNT` already set; publishing the same run twice succeeds; suite B's publish keeps suite A's known issues and links; **two publishers started together both appear in the result, repeated 20 times**; an unreachable remote never creates a branch; `--dir ../x` is refused; old runs are removed; the token never appears in the output or in process arguments, neither plain nor in base64.
- [ ] **T2.6 Adopt it in two repositories.** Open one pull request in each. Install from git, pinned to a commit: `npm i -D github:<owner>/triageline#<sha>`. The `prepare` script builds it.

  **`automation-frameworks`** (Playwright 1.66.0, Node 24, one root lockfile)
  - Reporter: `playwright-e2e/src/config/playwright.config.ts`. Set `outputDir: path.resolve(__dirname, '../../triageline-results')` and, if a Triageline config file is used, `configFile: path.resolve(__dirname, '../../triageline.config.json')`, like the other reporters there. Use absolute paths: `playwright-e2e/playwright.config.ts` only re-exports this file, so the config folder depends on how Playwright is started.
  - Fixture: `src/core/base/base.fixture.ts`, `src/api/api.fixture.ts` and `src/core/base/security.fixture.ts` each extend `@playwright/test` directly and use `mergeTests`. Add the evidence fixture to `base.fixture.ts` and `security.fixture.ts`. Leave `api.fixture.ts` alone, because it doesn't use a browser context.
  - Workflow `_reusable-e2e.yml`: upload the results in `test-host` and `test-docker`. In `deploy-report`, after the history is published, merge and publish with `working-directory: playwright-e2e`. This workflow also runs Selenium and WebdriverIO, so every new step needs `if: always() && inputs.framework == 'playwright'`. One nightly run calls this workflow for three Playwright suites, so keep them apart: set `TRIAGELINE_SUITE` to `inputs.allure-namespace` on the test steps, name the artifacts `triageline-<namespace>-<shard>`, and download only the ones of this namespace. After `merge`, upload the merged `report.html`. Publish only when `github.ref` is `refs/heads/main`.
  - Publish to `gh-pages`, folder `triage`, next to the existing portal.

  **`buggy-books`** (Node 20 in CI, Playwright 1.63.0)
  - Reporter: `playwright-e2e/src/config/playwright.config.ts`, with the same two absolute paths, for the same reason. Fixture: `playwright-e2e/src/core/base/base.fixture.ts`, combined with `mergeTests`, which that file doesn't use yet.
  - Update the root lockfile only. npm uses it for every workspace; `playwright-e2e/package-lock.json` is an unused leftover.
  - Set Node 22 in every job that runs Playwright or Triageline: `ci.yml`, `playwright-ci.yml`, `playwright-docker.yml`, `playwright-on-demand.yml` and `quarantine-audit.yml`. Nothing else changes, except in `playwright-ci.yml`.
  - In `playwright-ci.yml`, upload results from `api-tests` and `ui-tests`. These are **two separate runs, not shards**, so don't merge them.
  - In `deploy-report`, publish twice **after** the step "Deploy to GitHub Pages": suites `api` and `ui`. That step replaces the whole branch with a copy it took earlier (`keep_files: false`), so anything pushed before it is lost. The next deployments keep the folder, because they copy the current branch first.

  **Both:** add `triageline-results/` to `.gitignore`. Specs that import `test` straight from `@playwright/test` still report, only without API evidence. Leave them.

  *Accept before merging:* no spec file changed; type checking passes; CI is green on both pull requests; a temporary branch with a broken locator and a stopped API shows both groups correctly in the uploaded `report.html`; the reports still work for the other frameworks.

**Gate 2:** the owner merges the two adoption pull requests, one real run from `main` appears on each page, and the owner has opened both. All Sprint 1 checks still pass.

These two suites rarely fail: automation-frameworks recorded 10,786 Playwright results between 15 and 31 December 2026 with no failure. A page that only says "passed" is the correct result there, so judge the grouping with the seeds and the temporary branch.

### Sprint 3: Proof and release

Result: a published accuracy number and version 0.1.0 on npm.

- [ ] **T3.1 API fault score** (9.2). *Accept:* `npm run bench:heldout` runs from a clean checkout and writes its section of `docs/ACCURACY.md` with counts, the table, the date, the commit and the limit from 9.2.
- [ ] **T3.2 Blind score** (9.3). *Accept:* the blind set was committed before it was scored; `npm run bench:blind` writes its own section of `docs/ACCURACY.md`; both sets meet M1. If one doesn't, stop and show the owner the wrong cases.
- [ ] **T3.3 README and examples.** Quick start of at most 5 steps, screenshot, what each cause means, what is stored and what is public (including page headings and element names from clues), config reference, known limits, and the accuracy result. *Accept:* a reviewer follows only the README in a new Playwright project and gets a report.
- [ ] **T3.4 Package check.** `npm run smoke` packs the tarball and installs it in fresh ESM and CommonJS projects with Playwright 1.56.0 and the newest version, on Linux and Windows. In the CommonJS project, also run `tsc --noEmit` with `module: commonjs` and no `moduleResolution`. *Accept:* the exact group count and causes are checked, not only the exit code; the tarball contains only `dist`, `README.md`, `LICENSE` and `package.json`.
- [ ] **T3.5 Overhead.** Measure 100 short tests with and without the reporter and fixture. *Accept:* the number is in the README. If it adds more than 50 ms for each test, find out why first.
- [ ] **T3.6 Release preparation.** Changelog, version 0.1.0, and `npm publish --dry-run`. *Accept:* the owner has the exact commands to publish. After publishing, switch the two repositories to the npm version.

**Gate 3:** M1 to M5 are checked one by one in `docs/STATUS.md`, each with its command and output.

### Roadmap for version 0.2

Don't start this before version 0.1 is on npm, has run for two weeks in both adoption repositories, and the owner says go. Plan it as its own sprint then, with the same rules and gates. The order is by value.

**F1. Pull request comment.** `triageline comment` writes one comment, for example `2 new failures, 3 already failing on main, 1 fixed`, and updates it on later runs.
- Compare `baseId` with the latest complete run of the same suite on `main`, read from the pages branch.
- Find the comment again through a hidden marker that contains the suite name. The owner's `scripts/analytics/pr-comment.ts` in automation-frameworks has a similar comment to learn from.
- It needs `pull-requests: write`. Pull requests from forks don't have that, so write to the job summary there.
- This is the first feature that calls the GitHub API. Record it in `docs/DECISIONS.md`, and update rule 7 in section 4.
- *Done when:* a second push updates the same comment, two suites have two comments, a missing baseline is said plainly, and test titles can't inject Markdown or mentions.

**F2. What changed.** For a new group, list the commits since its tests last passed that touched the test file or the file of the error location.
- Use `git log <last passing sha>..<sha> -- <files>`. Without enough git history, say so instead of showing nothing.
- Word it as `Changed since the last pass`, never as the cause. App changes in another repository are not visible, so say that too.
- *Done when:* tests with a local repository cover a matching commit, no match, a shallow clone and a rebased branch.

**F3. Output for coding agents.** `triageline explain <group id> [--json]` prints one group with its reason, evidence, clue, source locations and re-run command.
- Test and page text is marked as untrusted data, because a page could contain instructions for an agent.
- It adds no AI and makes no network calls.
- *Done when:* a new agent gets only this output for three test-code seeds, fixes them, and the re-run command passes without a weaker assertion.

**F4. Proofline link.** Next to a passing test, show that it also passes while an API it uses is broken.
- Read Proofline's `.proofline/report/proof-summary.json` (`schemaVersion` 1, faults with their `survivors`) and match tests by file and title.
- Show nothing when the file is missing, has another version, or is older than 30 days.
- *Done when:* Proofline's demo shows the right tests, and a project without Proofline looks the same as before.

### Later, only when someone asks
More evidence (axios, console errors), Firefox and WebKit network texts, creating GitHub issues, and a TestPulse import.

### Not planned, and why
- **AI that guesses the cause:** it would weaken the main promise, a measured accuracy.
- **Hosted dashboard, accounts and teams:** TestPulse already does this.
- **Slack, Teams, Jira and other test frameworks:** a lot of upkeep before anyone has asked.

---

## 11. Risks

| Risk | What the plan does |
|---|---|
| Playwright changes its error text | samples from two versions, CI on the oldest and newest version, and unknown text stays "To investigate" |
| A background call that always fails gets the blame | `ignoreEndpoints`, the hint in 7.10, and only 5xx or no response can decide |
| Private data appears on a public page | nothing sensitive is recorded (R9, R10), `storeValues: false`, a printed notice, and a README section |
| Accuracy looks better than it is | a blind set written by someone who hasn't seen the rules, counts shown, and limits always stated |
| Similar tools exist (for example playwright-smart-reporter and Allure 3) | stay small; lead with measured accuracy and honest "To investigate" |
| The `gh-pages` branch grows | 90-day limit and small JSON files. Git history still grows, so the README says how to squash the branch |
| A page clue points the wrong way or shows a person's name | it is worded as a question, never decides anything, is masked, and can be switched off with `pageClues: false`. The README says that headings and button names are stored |
| Scope creep | section 2.2 |

---

## 12. When something doesn't work

- **A fact in section 3 is no longer true:** write a small reproduction, record it in `docs/DECISIONS.md`, adjust the smallest part, and tell the owner at the gate.
- **Two parts of this plan disagree:** sections 6 and 7 win over examples and summaries. Record it.
- **A target can't be met:** stop and show the numbers. Never weaken a test, a seed or a target to make it pass.
- **Three failed attempts at the same problem:** stop and explain what was tried.

---

## 13. What only the owner does

| When | What |
|---|---|
| Before Sprint 0 | check that the employment contract allows a personal open-source project |
| T0.1 | confirm the name |
| T0.2 | create the public GitHub repository and give push access |
| Gate 0 | make the CI jobs required on `main` |
| Every sprint | review and merge pull requests, and say "go" for the next sprint |
| Gate 2 | merge the two adoption pull requests, and enable Pages from the `gh-pages` branch where it is off |
| T3.6 | run `npm publish`, and create the GitHub release |

---

## 14. Review record

Version 1 was reviewed on 2026-12-31 by a separate agent that had only this file and the owner's public repositories. It built sections 7.1 to 7.4, ran all seeds on real Playwright, ran the publishing steps with two and three publishers, and ran section 9.2. It reported 4 blockers, 14 major and 10 minor points. Version 2 changes the plan for all of them. The biggest changes:

- the data contracts now carry everything the pages need
- wrong values are no longer grouped by locator alone
- script errors and unusable buttons no longer get a false explanation
- masking covers every stored field
- the adoption steps match how the two repositories really work
- a blind accuracy set was added, because the first one could hardly fail

The same agent then re-tested version 2. All 26 seeds gave the listed result with default settings. It found 11 smaller gaps, mainly hidden values changing two rules, file paths and suite names in the two repositories, and a blind set that could have seen the rules. This file contains the fixes for those too; they were checked by reading, not by a third full test run.

**Added after the review:** page clues, the re-run command, the retry time and the 0.2 roadmap. The same agent built them from the text, ran 31 clue tests and executed 8 re-run commands on real Playwright. It found 3 major and 3 minor points: typed text could leak into a clue, a clue could describe a container instead of the missing element, and some re-run commands found no tests. All are fixed in this file. Its verdict was that a new agent can finish the project from this file alone. The retry time was not run.

**Not tested yet:** Playwright 1.56.0 and 1.66.0 error texts (T1.2), Windows (T0.3), installing from git and npm (T2.6, T3.4), Firefox and WebKit, and real GitHub Pages behaviour (Gate 2).

---

## Appendix A. Real error texts (Playwright 1.63.0, colours removed)

**A1. Matcher with a locator**
```text
Error: expect(locator).toHaveText(expected) failed

Locator:  getByTestId('total')
Expected: "$20"
Received: "$0"
Timeout:  700ms

Call log:
  - Expect "toHaveText" getByTestId('total') with timeout 700ms
  - waiting for getByTestId('total')
```

**A2. Element never appeared**
```text
Error: expect(locator).toBeVisible() failed

Locator: getByRole('link', { name: 'Gone' })
Expected: visible
Timeout: 500ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByRole('link', { name: 'Gone' }) with timeout 500ms
```

**A3. Action timeout: the locator is only in the call log**
```text
TimeoutError: locator.click: Timeout 800ms exceeded.
Call log:
  - waiting for getByRole('button', { name: 'Pay now' })
```

**A4. Test timeout: the second error is the useful one**
```text
errors[0]: Test timeout of 900ms exceeded.
errors[1]: Error: locator.click: Test timeout of 900ms exceeded.
Call log:
  - waiting for getByText('never')
```

**A5. Strict mode**
```text
Error: locator.click: Error: strict mode violation: getByRole('button', { name: 'Buy' }) resolved to 2 elements:
    1) <button>Buy</button> aka getByRole('button', { name: 'Buy' }).first()
    2) <button>Buy</button> aka getByRole('button', { name: 'Buy' }).nth(1)
```

**A6. App or API not reachable**
```text
Error: page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:4999/
```
```text
Error: apiRequestContext.get: connect ECONNREFUSED 127.0.0.1:4998
Call log:
  - → GET http://localhost:4998/a
    - user-agent: Playwright/1.63.0 (x64; ubuntu 24.04) node/22.24
```

**A7. `toBeOK()`: headers and the response body are in the text and must be removed**
```text
Error: expect(response).toBeOK() failed


Call log:
→ GET http://localhost:4555/api/cart?f=500
  user-agent: Playwright/1.63.0 (x64; ubuntu 24.04) node/22.24
  accept: */*
← 500 Internal Server Error
  content-type: application/json

Response text:
{"error":"boom","token":"abc"}
```

**A8. Plain value**
```text
Error: expect(received).toBe(expected) // Object.is equality

Expected: 200
Received: 500
```

**A9. Custom message: line 1 is the user's text**
```text
Error: cart total shows

expect(locator).toHaveText(expected) failed

Locator:  getByTestId('total')
Expected: "$9"
Received: "$20"
```

**A10. The element was found, but could not be clicked**
```text
TimeoutError: locator.click: Timeout 500ms exceeded.
Call log:
  - waiting for getByRole('button', { name: 'Go' })
    - locator resolved to <button disabled>Go</button>
  - attempting click action
    2 × waiting for element to be visible, enabled and stable
      - element is not enabled
```

**A11. Values printed as a diff**
```text
Error: expect(received).toEqual(expected) // deep equality

- Expected  - 1
+ Received  + 1

  Object {
    "a": 1,
-   "card": "4222",
+   "card": "4111",
  }
```

**A12. Others**
```text
TypeError: Cannot read properties of undefined (reading 'foo')
```
```text
Error: expect(page).toHaveURL(expected) failed

Expected pattern: /done/
Received string:  "http://localhost:4555/"
```
```text
TimeoutError: page.waitForResponse: Timeout 400ms exceeded while waiting for event "response"
=========================== logs ===========================
waiting for response "**/never"
```
```text
Error: A snapshot doesn't exist at /home/u/tests/x.spec.ts-snapshots/a-linux.png, writing actual.
```

---

## Appendix B. Independent review at the end of each sprint

Start a **new agent that has not seen the work** and give it this text. The builder must not review its own work.

```text
You are reviewing Sprint <N> of the project in this folder. You did not write it.
Read docs/PLAN.md, then the diff since the last sprint tag. Do not trust docs/STATUS.md:
run the commands yourself.

1. Run `npm ci` and `npm run verify` from a clean checkout. Report the real output.
2. For every task in Sprint <N>, find the test that proves each "Accept" point.
   Name the file and test. Report any point without one.
3. Break the code on purpose in three places that matter for this sprint, one at a time.
   Check that a test fails each time, then undo the change.
4. Try five inputs the builder may not have thought of.
5. Check section 4, rules 6 to 10.

Answer with a list: severity (blocker, major, minor), file and line, how to reproduce, suggested fix.
If something is fine, do not list it. End with one line: PASS or FAIL.
```

The sprint passes when there are no blockers or majors left. Fix them, then ask the same reviewer to check only the fixes. Tag the commit `sprint-<N>`.

---

## Appendix C. Writing the blind set (Sprint 3)

Create a folder **outside the repository** with:
- a copy of `demo/`, without anything from Triageline
- a `package.json` with only `@playwright/test`, installed together with Chromium
- a Playwright config with only the `list` reporter
- `tests/fixtures.ts` with one line: `export { test, expect } from '@playwright/test';`

Don't put a Triageline package there: its `dist/` contains the rules. After the tests are committed to `bench/blind`, change only `fixtures.ts` and the reporter.

Start a **new agent** in that folder with this text:

```text
Write 24 failing Playwright tests for the small shop app in this folder, plus truth.json.
Each test must fail for one real cause that you choose:
- product: the app or its API behaves wrongly, including a 500 answer
- environment: something the app needs is unreachable or down: a closed port,
  a dropped connection, or a 502, 503 or 504 answer
- test-code: the test or page object is wrong, and the app is fine
- test-data: the app and the test are fine, but the data the test expects is out of date
Write at least 4 of each. Think of failures that happen in real projects, and make them varied:
UI and API tests, different matchers, timeouts, page objects, several tests with one cause.
You may break the app through its server, through page.route, or in the test itself.
truth.json maps each full test title to { "cause": "...", "why": "one sentence" }.
Work only in this folder. Put the tests in the tests folder and import test and expect
from ./fixtures there. Run the suite and make sure that all 24 fail
for the reason you wrote down. Do not look for or ask about how the tests will be analysed.
```
