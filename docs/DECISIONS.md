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

**D8. CI installs no browser yet.** Nothing in `verify` opens one before Sprint 1. T1.1 adds the install step.
