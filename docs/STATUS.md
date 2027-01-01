# Status

What was done, and the command that proved it. Newest sprint last.

| Sprint | State |
|---|---|
| 0 Setup | done and merged (`aeb9477`). Open for the owner: make the three `verify` checks required on `main` |
| 1 Core | done and merged (`338f7f5`) |
| 2 Nightly view | done and merged (`d6b0b67`), and used on `main` in both adoption repositories |
| 3 Proof and release | done, waiting for the owner to merge and publish |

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

## Sprint 2

| Task | Proof |
|---|---|
| T2.1 Merge | `test/merge.test.ts`, also with two real shards |
| T2.2 Known issues | `test/known.test.ts`, `test/config.test.ts` |
| T2.3 History and pages | `test/history.test.ts`, `test/site.test.ts` in a browser |
| T2.4 Missing results | `test/publish.test.ts`: no run file, and the commands of the sharded example |
| T2.5 Publish | `test/publish.test.ts` against real local repositories: 20 rounds of two publishers at once, other files on the branch, the token in no argument |
| T2.6 Adoption | [automation-frameworks, pull request 195](https://github.com/munna7862/automation-frameworks/pull/195) and [buggy-books, pull request 122](https://github.com/munna7862/buggy-books/pull/122) |

```text
$ npm run verify
# tests 380
# pass 380
# fail 0
  9 passed (1.6s)
Precision: 100.0% (10 of 10 named causes are right)
Coverage:  29.4% (10 of 34 failures got a name)
Everything is as listed in expected.json. The commands of 3 groups ran exactly their tests.
```

### Proof in the two repositories

Two faults were added on a temporary branch of each repository: a button with a wrong name in a page object, and an API that is stopped during the run. The workflows of the repositories ran on GitHub and published to a temporary branch with the token of the job.

| Repository | Run | Groups of the two faults |
|---|---|---|
| automation-frameworks, 2 shards merged | [53124252988](https://github.com/munna7862/automation-frameworks/actions/runs/53124252988) | Environment: `connect ECONNREFUSED ::1:4000` and `GET /socket.io got no answer`. To investigate, possibly test code: `Proceed to Payment`, with the hint that the page has "Proceed to Checkout" |
| buggy-books, suites `api` and `ui` | [53124255676](https://github.com/munna7862/buggy-books/actions/runs/53124255676) | Environment: `GET /api/test/config got no answer`. To investigate, possibly test code: the same button with the same hint |

No group mixed the two faults, and no password was in the published files. In automation-frameworks the stopped API is two groups, because one test failed in its own request and the other in the page. Publishing to the real pages can only be seen after the pull requests are merged.

### Review

An independent agent reviewed `338f7f5..998b5bc` in its own clone: **FAIL**, with 5 major and 11 minor findings. All are fixed.

| Finding | Fix |
|---|---|
| Major: quoted passwords and more in step names reached the public page | D42, `test/text.test.ts`, `test/reporter.test.ts` |
| Major: `minTests` and `reportUrl` of the reporter did not count in the commands, so a page said "Passed" for an incomplete run | D43, `test/reporter.test.ts`, `test/publish.test.ts` |
| Major: a known issue was "not seen" although its test failed under another one | `test/history.test.ts` |
| Major: a crafted `run.json` made `publish` write outside its folder | D45, `test/publish.test.ts` |
| Major: pages of somebody else in the folder were overwritten | D44, `test/publish.test.ts` |
| 11 minor | D46 and tests |

The same agent checked each round of fixes:

| Commit | Result | Findings |
|---|---|---|
| `0468fd8` | FAIL | 2 major: labels inside a selector were cut, so two causes became one group; objects with a login in step names. 4 minor |
| `ebed1b3` | FAIL | 1 major: the same cut for XPath `contains(…)`. 2 lists of minor points |
| `397db57` | **PASS** | 7 minor: 3 fixed after it with tests, which no agent reviewed again, and 4 are limits |

Known limits of hiding secrets: more than three words between the name and the colon of a step, `/password:x` right after a slash, `(/login) password: a/b` in an error text, and an object with three levels. In a pattern such as `/^Password:Show$/` the text after the label is hidden.

### CI

| Commit | linux, newest Playwright | linux, 1.56.0 | windows |
|---|---|---|---|
| `0468fd8` | [pass](https://github.com/munna7862/TriageLine/actions/runs/53125793071) | pass | pass |
| `ebed1b3` | [pass](https://github.com/munna7862/TriageLine/actions/runs/53126489673) | pass | pass |
| `c719560` | [pass](https://github.com/munna7862/TriageLine/actions/runs/53127237465) | pass | pass |

Both adoption pull requests use `c719560`. The checks of the last commit are on [pull request 3](https://github.com/munna7862/TriageLine/pull/3/checks).

## Sprint 3

### The real pages (rest of Sprint 2)

After the merge, the first run on `main` in both repositories published its pages. Read from the `gh-pages` branches on 2027-01-01:

| Repository | Suites | Tests | Run |
|---|---|---|---|
| automation-frameworks | Playwright, 4 shards merged | 245 passed, 1 skipped | [53129207567](https://github.com/munna7862/automation-frameworks/actions/runs/53129207567) |
| buggy-books | api, ui | 55 passed each | [53129855463](https://github.com/munna7862/buggy-books/actions/runs/53129855463) |

In automation-frameworks another workflow deployed to the same branch after that and left the folder `triage` alone. No password, token value or e-mail address is in the files.

### T3.1 API fault score

From a clean clone of `483e76f`, `npm ci`, then:

```text
$ npm run bench:heldout
42 faults, 40 of them applicable, from 36 tests
Precision: 100.0% (12 of 12 named causes are right)
Coverage:  60.0% (12 of 20 failures got a name)
```

These are the numbers that plan section 9.2 expects. **Limit:** the named causes in this set are only 500 answers and dropped calls, and it was tried once with a prototype before the build. It checks the machinery and does not prove general accuracy.

### T3.2 Blind score

1. An agent without knowledge of Triageline wrote 24 failing tests in a folder that held only the shop and Playwright, with the text of Appendix C.
2. A second new agent checked every label: 21 agreed, 2 wrong, 1 unclear. The author, not the builder, repaired those 3 tests: two faults had been made inside the test, and one expected order could not exist. The second agent then agreed with all 24.
3. The set was committed unscored (`d245f09`), then connected (`7f0c486`).
4. The first start of the scorer had no browser, because a failed download had removed it. Nearly every test then failed with "browser missing", so that output is no score and was not kept. The scorer now refuses such a run (`286d99e`). No rule and no test was changed: `git diff d6b0b67 286d99e -- src` is empty.

```text
$ npm run bench:tune
Everything is as listed in expected.json. The commands of 3 groups ran exactly their tests.
$ npm run bench:blind
Precision: 100.0% (6 of 6 named causes are right)
Coverage:  25.0% (6 of 24 failures got a name)
```

Git shows the order of the commits, but it cannot prove that nobody scored the set before, or what the author had seen. That rests on this record. For a next set, push it before the scorer is connected.

Three pairs of tests in this set share one cause but show different errors. Each of these tests is a group of its own.

### T3.3 README

A new agent got only the README and the packed package, and no source code. It had a working report after the 5 steps, at the first try. It also used own fixtures, a config with a rule, a known issue, `redact` and `ignoreEndpoints`, every command, and the command that squashes the pages branch. It found 17 gaps, 3 of them major: what `redact` and `storeValues` do to rules, that old files are not cleaned, and where the suite name comes from. They are now in the README. `triageline <command> --help` and `triageline help` failed and now work. Not changed: when `redact` hides the part that differs, the report shows two equal values.

### T3.4 Package check

```text
$ npm run smoke
triageline-0.1.0.tgz: 67 files
ok  module, Playwright 1.56.0
ok  commonjs, Playwright 1.56.0
ok  module, Playwright latest (1.66.1)
ok  commonjs, Playwright latest (1.66.1)
Every project found exactly the 4 expected groups. 13 s
```

CI runs it on Linux and Windows.

### T3.5 Overhead

```text
$ npm run overhead
100 tests, 5 runs each way, 2 workers
A test takes 73 ms without Triageline. It adds 3.0 ms (median), 3.9 ms (mean).
The whole run takes 5.2 s without Triageline. It adds 0.40 s.
```

The reviewer measured 1.0 ms (median) and 1.5 ms (mean) on the same machine, so the README says less than 5 ms.

### T3.6 Release

`npm publish --dry-run`: `triageline@0.1.0`, 67 files, 67.7 kB. For the owner, in a new clone of `main`:

```bash
git clone https://github.com/munna7862/TriageLine.git triageline-release && cd triageline-release
npm ci
npm login
npm publish
git tag v0.1.0 && git push origin v0.1.0
```

Then a GitHub release for the tag `v0.1.0` with the text of `CHANGELOG.md`. After that, both adoption repositories switch from the commit to `^0.1.0`.

### Targets

| | Target | Result | Command |
|---|---|---|---|
| M1 | at least 90% of the named causes right, on each set | blind set 6 of 6, API fault set 12 of 12 (only 500s and dropped calls, see the limit in T3.1) | `npm run bench:blind`, `npm run bench:heldout` |
| M2 | share that got a name, no target | blind set 6 of 24, API fault set 12 of 20 | the same |
| M3 | seeds grouped exactly as listed | all 35 | `npm run bench:tune` |
| M4 | no spec files changed for the adoption | met. automation-frameworks: 8 files, buggy-books: 11, each with two or three lines in the README of the suite. buggy-books also moved four more workflows from Node 20 to 22, because Triageline needs Node 22.18 | `git show --stat 4ac3261` and `git show --stat 54f6c22` there |
| M5 | 0 runtime dependencies | 0 | `npm ls --omit=dev` |

### Review

An independent agent reviewed `7731324` in its own clone: **FAIL**, with 3 major and 6 minor findings. It agreed with all 24 labels of the blind set, and no rule in `src/` had changed. All nine are fixed.

| Finding | Fix |
|---|---|
| Major: without a git identity, the squash command in the README deleted the whole pages branch | each step runs only after the one before it. Tried without an identity (nothing changes) and in a normal and a single-branch clone (1 commit, same files) |
| Major: with a browser that does not start, `bench:blind` published 100% | the browser is started first, every launch error is refused, and the checks have tests (`bench/checks.ts`) |
| Major: the README showed 12 of 12 without its limit | the limit is in the README and in this file |
| Minor: a wrong label in `truth.json`, and ports that must be closed, were not checked | both stop the run |
| Minor: `bench:heldout` scored any number of faults | it stops when the faults or failures are more than 15% from the planned 40 and 20. A missed target is still written, because plan 9.4 wants the real result published |
| Minor: no tests for the sections of `docs/ACCURACY.md` and the example in the README | `test/accuracy.test.ts`, `test/config.test.ts` |
| Minor: git is weak proof that the set came before the score | said in T3.2 |
| Minor: `triageline check --help` failed | fixed |

After the fixes both scores are the same as before, so `docs/ACCURACY.md` keeps the first measurement.

The second look, at `86e42b5`: **PASS**, with no findings. The reviewer repeated the squash command in five situations, the four runs that must be refused, and the new sentences in the README. Not checked: the squash command in Git Bash on Windows.

### CI

| Commit | verify: linux newest, linux 1.56.0, windows | package: linux, windows |
|---|---|---|
| `7731324` | [pass](https://github.com/munna7862/TriageLine/actions/runs/53131192094) | pass |
| `86e42b5` | [pass](https://github.com/munna7862/TriageLine/actions/runs/53132768653) | pass |

The checks of the last commit are on [pull request 4](https://github.com/munna7862/TriageLine/pull/4/checks).
