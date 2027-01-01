# AGENTS.md: Triageline

Read this before every task. The full brief is [docs/PLAN.md](docs/PLAN.md). Where the two differ, the plan wins.

Triageline is one npm package for Playwright Test. After a run it groups failures by cause, names the cause only when there is evidence, and shows what is new. No server, database or account.

## Commands

| Task | Command |
|---|---|
| Chromium for the browser tests, once | `npx playwright install chromium` |
| Everything that must pass before a commit | `npm run verify` |
| Unit tests | `npm test` |
| Types | `npm run typecheck` |
| Build `dist/` | `npm run build` |
| Demo suite: a shop where everything passes | `npm run demo` |
| Seeded failures against `bench/tune/expected.json` | `npm run bench:tune` |
| API fault set and blind set; they write `docs/ACCURACY.md` | `npm run bench:heldout`, `npm run bench:blind` |
| Packed tarball in fresh projects | `npm run smoke` |
| Time that Triageline adds | `npm run overhead` |

## Working rules (plan section 4)

1. One sprint at a time. Finish its gate, run the independent review in Appendix B, fix the findings, report, then stop and wait for the owner.
2. One branch and one pull request per sprint, at least one commit per task with its tests, conventional commit messages. The owner merges.
3. Test first for every status, parsing, cause and grouping rule.
4. "Done" means a command proved it. Put the command and its last lines in `docs/STATUS.md`.
5. CI runs everything in `npm run verify`. A sprint is not finished while CI is red.
6. Zero runtime dependencies. `@playwright/test` is a peer dependency. A new dev dependency needs a line in `docs/DECISIONS.md`.
7. Private by default. No telemetry. The only network use is `git` inside `publish`.
8. Clean origin: only the plan, the owner's public repositories named in plan section 5.4, and public documentation. Nothing from an employer.
9. Never tune a rule on the API fault set or the blind set. Write a new seed in `bench/tune` instead.
10. Works on Windows: `node:path`, forward slashes in output, spawn Node or git directly, no shell scripts.
11. Never publish to npm, change repository settings, merge pull requests or push to `main`.

**Never add a fallback that names a cause.** No evidence means "To investigate". Never weaken a test, a seed or a target to make it pass.

## Architecture (plan section 5)

```text
evidence fixture (optional) ─ attaches failed API calls to each failed attempt
reporter ─ writes triageline-results/run.json (and report.html when not sharded)
  → analyse: status → parse → cause → group → known issues → verdict
  → report.html, or `triageline publish` to the pages branch
```

```text
src/types.ts        shared types (plan section 6)
src/config.ts       load and validate triageline.config.json and the reporter options
src/environment.ts  CI variables, git and paths
src/results.ts      files in triageline-results/
src/core/*          rules: text, privacy, status, retry, parse, match, cause, group, known, verdict, analyse, merge, history, clue, rerun
src/page/*          HTML pages as functions that return strings
src/publish/*       site.ts rebuilds the pages from data/runs, git.ts pushes them (plan section 8)
src/playwright/*    evidence fixture and reporter
src/cli.ts          report | merge | publish | check | init
test/               unit tests with node:test, and test/samples/
demo/               small shop app and a passing suite
bench/              run.ts, score.ts and accuracy.ts; tune (seeds), heldout (API fault set), blind (blind set)
scripts/            package check, overhead, sample capture
```

- Only `src/playwright/*` imports `@playwright/test`.
- `src/core` and `src/page` are pure functions of their input: no file access, clock or randomness. Pass the current time in.
- `test/architecture.test.ts` checks both, and the zero-dependency rule.

## TypeScript style

- Node runs the `.ts` files directly, so use erasable syntax only: no `enum`, `namespace` or constructor parameter properties.
- Relative imports use the `.ts` extension. `tsc` rewrites them for `dist/`.
