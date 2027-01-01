# Triageline

Groups Playwright test failures by cause, names the cause only when there is evidence, and shows what is new since the last runs. No server, database or account.

**Status:** under construction and not on npm yet. The full plan is in [docs/PLAN.md](docs/PLAN.md), and progress is in [docs/STATUS.md](docs/STATUS.md).

## What it does today

After a Playwright run, `triageline-results/report.html` shows the failed tests in groups with one likely cause each. A group says why, what to check next, and how to run its tests again. Without evidence it says "To investigate" and never guesses.

Passwords, tokens, e-mail addresses and similar values are hidden. What Triageline cannot recognise, such as `PIN: 1234` or a password without a colon, can be hidden with patterns under `redact` in `triageline.config.json`: `{ "redact": ["/PIN: \\d+/"] }`.

`triageline publish` adds the run to pages on a branch such as `gh-pages`: one page for each run and suite, and a home page. They show whether a failure is new, which tests are often flaky and how much test time retries cost. `triageline merge` makes one run of several shards. Runs older than 90 days are removed, for all suites; change this with `--keep-days`, and use the same value for every suite. Workflows to copy are in [examples](examples).

To see a report, run `npm run bench:tune` and open `bench/tune/triageline-results/report.html`: 35 tests that fail on purpose.

`node src/cli.ts init` prints the setup steps for a project.

## Development

Needs Node 22.18 or newer.

```bash
npm ci
npx playwright install chromium
npm run verify
```

MIT licensed.
