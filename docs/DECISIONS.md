# Decisions

Choices the plan leaves open, and facts in it that changed. Newest last.

## Sprint 0

**D1. The name is Triageline (T0.1).** On 2026-12-31 `triageline` was free on npm, and so was `triage-line`. A web search found no product with that name. At least five other GitHub repositories use it or a close variant, none for testing: a bootcamp Rails app, a health hack day project and three voice or phone agents. The npm name is not reserved until the first publish.

**D2. The plan was committed straight to `main`.** The repository was empty, and a pull request needs a base. The owner approved this one commit. Everything else goes through pull requests.

**D3. The newest Playwright is 1.66.1.** The plan names 1.66.0 as the newest. The lockfile has 1.66.1. The CI job for the newest version installs `latest`, so it can turn red without a change in this repository. That is the early warning the plan asks for in section 11.

**D4. Dev dependencies:** `@playwright/test`, `typescript` and `@types/node`. TypeScript stays on 5.9, the version Proofline uses with the same settings, although 7.1 is out.

**D5. Source files come with their tasks.** The layout in plan section 5.2 lists modules that later tasks build. Empty modules would look finished, so only `src/types.ts` (plan section 6, word for word) and the first function of `src/core/text.ts` exist. The folders `src/page`, `src/publish` and `src/playwright` arrive with their first file. Until T1.1, T1.3 and T1.7 the `exports` and `bin` entries in `package.json` point to files that are not built yet.

**D6. Placeholder scripts say that they are placeholders.** `demo` and `bench:tune` exit 0 because `verify` runs them, as T0.2 asks. `bench:heldout`, `bench:blind` and `smoke` exit 1, so they cannot be mistaken for a result.

**D7. Two extra files.** `CLAUDE.md` only points to `AGENTS.md`, so Claude Code loads the rules by itself. `test/architecture.test.ts` turns rule 6 and the import rules of plan section 5.2 into a check. It reads the code with the TypeScript parser, so words in strings and comments do not count.

**D8. CI installs no browser yet.** Nothing in `verify` opens one before Sprint 1. T1.3 adds the install step.

## Sprint 1

**D9. Error samples come from 1.56.0 and 1.66.1 (T1.2).** 51 failing tests, captured with `scripts/capture-samples.ts`. The texts that the parser reads are the same in both. The differences are in call logs only. The container that captured them has one Chromium build for both versions; CI uses the matching ones.

**D10. `failOnStatusCode` prints the response body before the call log.** Plan section 7.2 cuts at the call log, so the body would have been stored. The text is now also cut at a line that starts with `Response text:`. The status in `apiRequestContext.get: 500 Internal Server Error` is read as `httpStatus`, because it says the same as the three forms in the plan.

**D11. The text is masked before anything is read from it.** Plan section 7.2 masks each stored string. Masking the whole text first gives the same result, covers every field at once, and never cuts a secret in half. On top of the listed kinds, it hides logins in URLs and whole `authorization` and `cookie` header lines.

**D12. `elementFound` needs a locator.** Newer versions log `locator resolved to <html>` for `expect(page)` checks.

**D13. Limits the plan does not name:** 500 characters for locator, expected and received, 200 for steps and titles, and only the first 100,000 characters of an error are read.

**D14. The CI job for Playwright 1.56.0 runs on Ubuntu 24.04.** `ubuntu-latest` is now 26.04, and 1.56.0 has no browsers for it.

**D15. A card on the run page also names its first test.** Titles such as `Error: expect(received).toBe(expected)` say little without it, and the test list is closed at first.

**D16. A pattern is a regular expression only as `/…/` or `/…/i` (T1.7).** The plan's own example `"/api/telemetry"` also reads as `/api/` with flags. Other flag letters after the last slash, such as in `/api/us`, are an error that says so.

**D17. A config problem that could reveal something hides all values.** Plan section 7.6 says that the reporter uses the defaults after an error. For a bad `redact`, `storeValues` or `pageClues`, an unknown key or an unreadable file, the default would store what the user wanted to hide. The reporter then acts as if `storeValues` and `pageClues` were false, and says so. All good keys still apply.

**D18. `triageline report` also applies `redact`, `storeValues` and `pageClues`** to a run file that exists already, so the page follows the current config.

**D19. Typed text is also read from the line below a field (T1.8).** Plan section 7.11 collects the text after the colon. A field with a placeholder puts its text in a nested `- text:` line instead, in both supported versions, so that form is collected too.

**D20. Names that can never be similar still count in a tie.** If the page has "Order 13" and "Orders 12", and the test wants "Order 12", there is no clue. When a name contains hidden text such as `[email]`, there is none either, because two hidden texts look the same.

**D21. `bench:tune` also runs three re-run commands** (two files, a serial block, a page object) and checks that exactly their tests ran. On Windows with a Playwright version that matches files by URL (seen in 1.56.0), a path with a space does not match its re-run command. Newer versions are fine.

**D22. Playwright 1.56.0 can report wrong line numbers for ES modules.** On a busy machine it sometimes gives the line of the compiled file, because the line table arrives from another thread too late. Seen in CI and reproduced with 1.56.0 on one core (`S15a` on line 2 instead of 3), not seen with 1.66.1. It affects source links, and re-run commands that then find no test. Triageline stores no line when the text at that place cannot start a call, and the command then takes the whole file. A wrong line that happens to look right cannot be noticed. The seeds and the small test projects are CommonJS, where the problem does not occur and which both adoption repositories use too. The seeds therefore use the built package, and `npm run bench:tune` builds it first.

**D23. Nothing is read from a response body or from source code.** Plan section 7.2 reads the fields from the full text. That text can hold the body of an answer after `Response text:` and, for `toThrow()`, lines of the test's source. Both can look like an error of Playwright, and a review found wrong causes because of it. They are now removed first. The call log that `failOnStatusCode` prints after the body is kept.

**D24. What a test looked for is no evidence.** `getByText('Request failed with status code 500')` is not a 500. `netCode` and `status code 5xx` are only read from an error without a locator and without a check, or from the error that `not.toThrow()` or `resolves` quotes. `strict mode violation`, `element(s) not found` and `locator resolved to` only count where Playwright prints them, at the start of a line. In a thrown text, `status code 5xx` counts at the start of the message or after a word that says it happened, such as "failed" or "got". It does not count when "not", "expected", "waiting" or a similar word belongs to it. A network code only needs the second part. Some real failures then stay "To investigate", which is the safe side.

**D25. A flaky `test.fail()` is explained by the attempt that did not end as expected.** Plan section 7.1 takes the last attempt with errors. Here that is the one that behaved as the user said.

**D26. "No API call of the page failed".** The plan's sentence ends with "no API call failed". The fixture does not see calls of the `request` fixture or of a context that the test opens itself, so the sentence says what was looked at.

**D27. A config outside the repository is stored as `…/name.ts`.** The dots keep folder names private and also mean that there is no command to run the tests again.

**D28. Titles that hold hidden text are grouped by test id,** because two different titles can look the same after masking.

**D29. More known limits, for the README in Sprint 3.** Text that was typed can be stored when its field is gone and the page repeats it in a heading or a name, such as "Results for …". When the repository root is a short folder such as `/app`, a web path such as `/app/home` in an error text loses that part. Paths of recorded calls are not changed.

## Sprint 2

**D30. A merged run has `shard: { current: 0, total: 4 }` (T2.1).** 0 stands for all shards. The page can then say "Shard 3 of 4 is missing", and a second merge that finds the result of the first one knows that it is no shard.

**D31. The tests of a setup project count once.** They run in every shard with the same id. The merged run keeps the worst result: failed, interrupted, not run, blocked, flaky, passed, skipped. The same error outside the tests in several shards is also kept once.

**D32. `publish` refuses a single shard** with exit code 2 and points to `merge`. Its page would say "passed" for a quarter of the tests.

**D33. A known issue expires by the start of the run, not by today's date (T2.2).** A run that started on the last day stays known, also when the report is built again later. When one issue matches a whole group and an earlier one only a part, the whole group gets the first of the two, so it stays in one piece. The suffix `|<id>` is only added to a group that was split.

**D34. Nothing on the published pages depends on today's date (T2.3).** The same data gives the same pages, so publishing twice changes nothing and two publishers build the same files. "The last 7 days" therefore end at the latest run, and the page names that day.

**D35. What counts in the history.** A suite page is about the branch of the suite's latest run; its list shows all branches. Flaky shares and the pass rate use complete runs only. The time lost in 7 days also counts incomplete runs, because that time was spent. The time of a flaky test counts only the runs in which it was flaky. In the pass rate, flaky counts as passed.

**D36. "Known issue not seen" needs proof.** The entry must have existed in all 5 runs, a test it covers must have run in each of them, and none of these may be flaky, because a first attempt may still have hit the problem.

**D37. `publish` uses `init` and a filtered `fetch` instead of `clone` (T2.5).** The result is the same as in plan section 3: one commit, no file contents outside the folder. It makes the first publish and every retry the same steps. The address of the remote also goes through git's environment variables, so it is no argument of a command that Triageline starts.

**D38. Only a push that lost a race is tried again.** A protected branch or a missing permission gives the same answer 10 times, so it stops at once and shows what the server said.

**D39. Old runs of every suite are removed, with `--keep-days` of the suite that publishes.** So a suite that no longer exists disappears by itself. Publish all suites with the same value. The run that is being published is never removed.

**D40. Data of another version is skipped and kept.** One line names the file. Its pages stay too. A data file whose name does not fit its content is treated the same way, because its content decides where pages are written.

**D41. `TRIAGELINE_SUITE` also counts as a configured name for `publish`.** When there is a run file, its own name is used, unless `--suite` is given.

**D42. A secret in a sentence is hidden too.** Plan section 7.2 lists `key=value`. The two repositories that use Triageline first name their steps `Entering password: <value>`, which would have been public. So the word or the quoted text after `password:` and the other secret names is hidden, also when it is harmless ("Invalid password: must have 8 characters"). The name of a step is free text, so there everything after the secret name is hidden. Labels such as `getByLabel('Password:')` or `has-text("Password:")`, selectors such as `#password:visible`, hosts with a port and a complete network error code after the colon stay, because locators, groups and cause rules need them. Without a colon or `=` ("Entering password hunter2") nothing shows where the secret is, and short names such as "PIN" or "pass" are no secret names, because they have other meanings; `redact` covers both. In the name of a step, up to three words may stand before the colon ("Entering password for ann: hunter2").

**D43. `run.json` holds `minTests` and `reportUrl` when they are reporter options.** The commands cannot read `playwright.config.ts`, so a page could say "Passed" where the report said "Incomplete". They win over the config file, as in plan section 7.6. One shard alone is not compared with `minTests`; the merged run is. The field is optional, so `schemaVersion` stays 1.

**D44. `publish` stops when the folder has pages but no data.** Then `index.html` or a page in `suites` belongs to somebody else and would be overwritten. Pages with the footer of Triageline are its own, so an owner can delete `data` to start again. It also stops at a symbolic link in the folder. A suite page is only deleted together with the last data of its suite.

**D45. A run file is checked before its values become paths.** `publish` may run in a job with a write token and read a file from a less trusted job. A wrong suite name, time, CI run or shard number exits with code 2.

**D46. Small differences from the plan after the review of Sprint 2.** The history texts say "complete runs", because incomplete runs do not count. An earlier attempt of the same CI run is not an earlier run. `merge` refuses files of two CI runs, and counts a cut-off file as a missing shard. A password in the address of `--remote` is sent as a header, because git passes the address to its helpers as an argument.

## Sprint 3

**D47. `bench:heldout` runs four faults at a time (T3.1).** Each lane has its own shop, port and results. The addresses in the recorded calls and the faults are changed to the port of the lane. One lane gave the same result for every test and took 4.5 minutes instead of 1.5.

**D48. The blind set is connected with three changes:** `tests/fixtures.ts`, the reporter, and the path to the shop, which already is in this repository. The commit before holds the set as its author wrote it.

**D49. No rule was changed to name more failures of the blind set.** Its coverage of 25% is published as it is. Ideas for more names need their own seeds in `bench/tune` and a new blind set.

**D50. `bench:blind`, `bench:heldout` and `overhead` are not part of CI.** They measure, and the numbers in the documents name the commit they belong to. The package check is part of CI.
