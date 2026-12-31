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
