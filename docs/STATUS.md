# Status

What was done, and the command that proved it. Newest sprint last.

| Sprint | State |
|---|---|
| 0 Setup | done and merged (`aeb9477`). Open for the owner: make the three `verify` checks required on `main` |
| 1 Core | built and reviewed; waits for the owner to merge |
| 2 Nightly view | not started |
| 3 Proof and release | not started |

## Sprint 0

### T0.1 Name

```text
$ curl -s -o /dev/null -w '%{http_code}' https://registry.npmjs.org/triageline
404
```

Free on npm. GitHub and web search: no testing product with this name (decision D1). The owner had seen this result when giving the go-ahead for Sprint 0.

### T0.2 Repository

```text
$ npm run verify
# tests 4
# pass 4
# fail 0
PLACEHOLDER demo: nothing was checked. Task T1.5 in docs/PLAN.md builds this.
PLACEHOLDER bench:tune: nothing was checked. Task T1.5 in docs/PLAN.md builds this.
exit 0
```

Linux, Node 22.24.0. Run with Playwright 1.66.1 and 1.56.0, with the same result. The architecture tests were also checked the other way round: a file import, a clock and a Playwright import in `src/core`, and a runtime dependency, each made a test fail.

### T0.3 CI

Read from the job logs on [pull request 1](https://github.com/munna7862/TriageLine/pull/1):

| Commit | newest Playwright (1.66.1), Linux | Playwright 1.56.0, Linux | Windows (1.66.1) |
|---|---|---|---|
| `11bcdc8` [run](https://github.com/munna7862/TriageLine/actions/runs/53009032118) | green | green | green |
| `e9280f1`, one test fails on purpose, [run](https://github.com/munna7862/TriageLine/actions/runs/53009200666) | red | red | red |
| `69d0c3d`, that test removed, [run](https://github.com/munna7862/TriageLine/actions/runs/53009312751) | green | green | green |

### Review

An independent agent reviewed `11bcdc8` with the text in plan Appendix B: **PASS**, no blockers, no majors, 6 minors. All six are fixed:

1. The purity check could be bypassed, for example with `new Date` or an impure relative import. It now parses the code, and a test runs it on 24 bad examples.
2. The same check failed on harmless words in strings. It has a test with such text now.
3. D1 counted too few repositories with the same name.
4. This file had no T0.3 entry yet.
5. `stripAnsi` left a part of colour codes that use colons. Fixed, with a test.
6. D5 said that folders exist which do not.

```text
$ npm run verify
# tests 6
# pass 6
# fail 0
exit 0
```

The review checked the fixes in `38a6d53`: **PASS**. The owner had the pull request merged on request.

## Sprint 1

Each task has its own commit. All commands ran on Linux, Node 22.24.0, Playwright 1.66.1. CI adds the other systems, see below.

| Task | Proof |
|---|---|
| T1.1 Reporter | `test/reporter.test.ts` runs small projects with the real runner: every row of both tables in plan section 3, `--list`, a crash, an empty shard, a reporter that fails. `test/status.test.ts` |
| T1.2 Reading errors | `test/parse.test.ts`, `test/text.test.ts`: 51 real errors from each of 1.56.0 and 1.66.1 |
| T1.3 Evidence | `test/evidence.test.ts`: real browser, all listed cases |
| T1.4 Causes | `test/cause.test.ts`: every rule, 19 order pairs, 500 random texts stay unknown |
| T1.5 Groups, verdict, seeds | `test/analyse.test.ts`, `test/score.test.ts`, `npm run demo`, `npm run bench:tune` |
| T1.6 Run page | `test/page.test.ts`: opened from disk in a browser. Screenshots in light, dark and at 360 px were looked at |
| T1.7 Config and CLI | `test/config.test.ts`, `test/rules.test.ts`, `test/cli.test.ts` |
| T1.8 Clues, re-run, retries | `test/clue.test.ts`, `test/rerun.test.ts`, `test/evidence.test.ts`, seeds S27 to S29 |

```text
$ npm run verify
# tests 268
# pass 268
# fail 0
  9 passed (1.5s)
tune: 35 tests, 31 groups, 26 s
Precision: 100.0% (10 of 10 named causes are right)
Coverage:  29.4% (10 of 34 failures got a name)
Everything is as listed in expected.json. The commands of 3 groups ran exactly their tests.
```

The rules were written while looking at these seeds, so 100% says that they work as designed. It is not a measure of accuracy. That comes in Sprint 3 with the two sets nobody has seen.

### Review

An independent agent reviewed `aeb9477..0874597` in a fresh clone: **FAIL**, with 1 blocker, 6 major and 9 minor findings.

| Finding | Fix |
|---|---|
| Blocker: a response body was read like an error of Playwright and named wrong causes | D23, seed S30, `test/parse.test.ts` |
| Major: secrets in JSON that Playwright prints as a string | `test/text.test.ts` |
| Major: source code stored for `not.toThrow()` | D23, `test/parse.test.ts` |
| Major: `redact` not applied to the origin of calls | `test/reporter.test.ts` |
| Major: a cause named from a text that the test looked for | D24, seed S31, `test/cause.test.ts` |
| Major: `report` with `storeValues: false` left values in global errors | `test/rules.test.ts` |
| Major: no test proved the masking of steps, other errors and call paths | `test/reporter.test.ts` |
| 9 minor | 8 fixed (D25 to D28 and tests), and typed text without its field is a known limit (D29) |

16 of these changes were undone one at a time in a copy, and a test failed every time.

The same agent checked the fixes at `0bfa3af`: **FAIL**, with 2 major and 4 minor findings. All 16 earlier ones were fixed or documented, except two remainders that are in this list.

| Finding | Fix |
|---|---|
| Major, caused by a fix: a label such as `Password:` was read as a secret and broke the locator | `test/parse.test.ts`, `test/text.test.ts` |
| Major: `Expected status code 500 but got 200` in a thrown error counted as a 500 | D24, `test/parse.test.ts` |
| Minor: folder names in `configArg` when started outside the repository, lost lines for non-Latin test names, spec files read once per test, secrets in lists and in logins with `/` or `@` | `test/reporter.test.ts`, `test/text.test.ts` |

The third look, at `105abab`: **PASS**, no blocker, no major, 3 minor. All three are fixed: a slow pattern on lines of 50,000 characters and more, more wordings of an expected status code (D24), and a test that spec files are read once. These last fixes have tests, but no agent reviewed them again.

### CI

| Commit | linux, newest Playwright | linux, 1.56.0 | windows |
|---|---|---|---|
| `0bfa3af` | [pass](https://github.com/munna7862/TriageLine/actions/runs/53017980184) | pass | pass |
| `105abab` | pass | pass | pass |

The checks of the last commit are on [pull request 2](https://github.com/munna7862/TriageLine/pull/2/checks).
