# Triageline

Groups Playwright test failures by cause, names the cause only when there is evidence, and shows what is new since the last runs. No server, database or account.

**Status:** under construction and not on npm yet. The full plan is in [docs/PLAN.md](docs/PLAN.md), and progress is in [docs/STATUS.md](docs/STATUS.md).

## What it does today

After a Playwright run, `triageline-results/report.html` shows the failed tests in groups with one likely cause each. A group says why, what to check next, and how to run its tests again. Without evidence it says "To investigate" and never guesses.

To see it, run `npm run bench:tune` and open `bench/tune/triageline-results/report.html`: 33 tests that fail on purpose.

`node src/cli.ts init` prints the setup steps for a project.

## Development

Needs Node 22.18 or newer.

```bash
npm ci
npx playwright install chromium
npm run verify
```

MIT licensed.
