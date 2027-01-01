# Triageline

Forty Playwright tests failed last night. Is that forty problems or one?

Triageline puts failed tests with the same problem in one group and says what most likely broke: the product, the environment, the test code or the test data. It only names a cause when there is evidence. Otherwise it says **To investigate**. Everything runs inside your own test run: no server, no account, no AI.

![A report: two tests failed because GET /api/cart answered 500](https://raw.githubusercontent.com/munna7862/TriageLine/main/docs/images/report.png)

## Quick start

Needs Node 22.18 and `@playwright/test` 1.56, or newer.

1. Install it.

   ```bash
   npm install --save-dev triageline
   ```

2. Add the reporter in `playwright.config.ts`.

   ```ts
   reporter: [['list'], ['triageline/reporter', { suite: 'ui' }]],
   ```

3. Use the evidence fixture, so that failed API calls can explain a failure. In your tests, import `test` from Triageline:

   ```ts
   import { expect, test } from 'triageline/playwright';
   ```

   If you have your own fixtures, change only the file that exports them:

   ```ts
   import { mergeTests, test as base } from '@playwright/test';
   import { test as triagelineTest } from 'triageline/playwright';

   const yourTest = base.extend({ /* your fixtures, as before */ });
   export const test = mergeTests(yourTest, triagelineTest);
   export { expect } from '@playwright/test';
   ```

4. Add `triageline-results/` to `.gitignore`.

5. Run your tests, and open `triageline-results/report.html` next to your Playwright config.

Each group shows the reason, what to check next, the evidence and a command that runs its tests again. If a button is missing, it can also say what the page had instead: `The page has a button named "Pay today". Was "Pay now" renamed?`

## What the causes mean

| Label | Named when |
|---|---|
| **Product** | an API call of the page answered 500 or another server error, or the error text of the test's own call says so, as with `toBeOK()` |
| **Environment** | a call got 502, 503, 504 or no answer, the app could not be reached, or the browser is not installed |
| **Test code** | a locator matches several elements, or the test uses a name that does not exist |
| **Test data** | only one of your own rules says so, because wrong data and a wrong product look the same from a test |
| **To investigate** | there is not enough evidence. "Possibly test code" is a hint and no named cause |

**A failed call can be unrelated.** If your analytics answer 500 while a test fails for another reason, they get the blame. List such calls under `ignoreEndpoints`.

The report also counts tests that are **blocked** (an earlier failure in the same serial block or hook stopped them), **did not run** (never started) or **interrupted** (still running when the run stopped).

## How often is it right?

| | Named causes that are right | Failures that got a name |
|---|---|---|
| Blind set: 24 failures by an author who did not know the rules | **6 of 6** | 6 of 24 (25%) |
| API fault set: the API of another app, broken on purpose | **12 of 12** | 12 of 20 (60%) |

So most failures in the blind set stay "To investigate". Both sets are small and use small demo apps, so your suite can give other results. The API fault set only holds 500 answers and dropped calls among its named causes, and it was tried once with a prototype before Triageline was built. It shows that the parts work together, not how accurate Triageline is in general. [docs/ACCURACY.md](https://github.com/munna7862/TriageLine/blob/main/docs/ACCURACY.md) has the tables and the limits.

## History on GitHub Pages

`triageline publish` adds a run to pages on a branch of your repository. They show which failures are new (after 3 complete runs), which tests are often flaky and how much test time retries cost. Add a step after your tests:

```yaml
- if: always() && github.ref == 'refs/heads/main'
  run: npx --no-install triageline publish --suite ui
  env: { GITHUB_TOKEN: '${{ github.token }}' }
```

The job needs `permissions: { contents: write }`. Under Settings > Pages, choose "Deploy from a branch" and `gh-pages` once. The pages are then at `https://<owner>.github.io/<repository>/triage/`. If a job died before it wrote a result, the run is published as incomplete.

- With shards, put the `triageline-results` of each shard in its own folder, such as `shards/1` and `shards/2`, and run `npx triageline merge shards` first. The merged run is written to `triageline-results`. If a shard is missing, it is published as incomplete. [examples](https://github.com/munna7862/TriageLine/tree/main/examples) has complete workflows with and without shards.
- Only the folder `triage` is changed. A branch that `publish` creates also gets an empty file `.nojekyll`. Nothing is ever force-pushed.
- Runs older than 90 days are removed, for all suites. Change this with `--keep-days`, and use the same value for every suite.
- Git keeps the history of the branch. If it gets too big, squash it while nothing is publishing. In Bash (on Windows: Git Bash):

  ```bash
  git fetch origin +gh-pages:refs/remotes/origin/gh-pages &&
    squashed=$(git commit-tree 'origin/gh-pages^{tree}' -m 'Squash the pages') &&
    git push --force-with-lease=gh-pages:origin/gh-pages origin "$squashed:refs/heads/gh-pages"
  ```

## What is stored, and who can see it

**The pages of a public repository are public.** They and the files in `triageline-results` contain:

- titles, files and lines of tests, error texts, locators, step names, and expected and received values
- method, address without query, and status of failed API calls
- for a missing element: the path and heading of the page, and the name of a similar element
- branch, commit, and the CI run

Request and response bodies, headers, cookies, query strings, screenshots and source code are not stored. Passwords, tokens, e-mail addresses and local paths are hidden where Triageline recognises them. It cannot recognise everything: `PIN: 1234`, a password without a colon before it, or a person's name in a heading. To hide more:

- `redact`: your own patterns
- `storeValues: false`: no expected and received values, and nothing else that can contain them
- `pageClues: false`: nothing about the page

Set these before the first run. A later change does not clean a `run.json` or pages that are already published: run the tests again, and delete the old files from the branch and its history. Hidden text is gone for everybody, so `rules` and `knownIssues` cannot match it either, and two values can look the same in the report.

Triageline sends no data anywhere. Only `publish` uses the network, to push to your repository.

## Configuration

Everything is optional. Put `triageline.config.json` next to your Playwright config:

```json
{
  "suite": "nightly-ui",
  "minTests": 20,
  "ignoreEndpoints": ["/api/telemetry"],
  "redact": ["/ACCT-\\d+/"],
  "reportUrl": "https://example.github.io/report/{runNumber}/",
  "rules": [
    {
      "id": "maintenance",
      "match": { "error": "down for maintenance" },
      "cause": "environment",
      "reason": "The app showed its maintenance page."
    }
  ],
  "knownIssues": [
    {
      "id": "KI-1",
      "title": "Cart total ignores vouchers",
      "url": "https://github.com/your/repo/issues/12",
      "match": { "file": "cart.spec.ts", "error": "toHaveText" },
      "expires": "2027-03-31"
    }
  ]
}
```

| Key | Meaning | Default |
|---|---|---|
| `suite` | name of the suite: letters, digits, `.`, `-` and `_` | `default` |
| `minTests` | a run with fewer tests is incomplete, never passed. Stay below the real number. It also applies when you run one file | `0` |
| `storeValues` | `false` leaves out expected and received values | `true` |
| `pageClues` | `false` stores nothing about the page | `true` |
| `ignoreEndpoints` | calls that never explain a failure | none |
| `redact` | more text to hide | none |
| `reportUrl` | link to your Playwright report, with `{runId}`, `{runNumber}`, `{attempt}` or `{suite}`. There is no link when a value is missing, such as `{runNumber}` outside CI | none |
| `rules` | your own causes, checked before the built-in ones: `product`, `environment`, `test-code`, `test-data` or `unknown` | none |
| `knownIssues` | failures you already know. After the day in `expires` they count as new again | none |

- A pattern is a part of the text, in upper or lower case. Between slashes it is a regular expression.
- `match` takes `error`, `endpoint`, `file` and `title`. At least one is needed, and all that are given must match.
- A rule needs `id`, `match` and `cause`. `reason` and `nextStep` are optional. A known issue needs `id`, `title`, `match` and `expires`. `url` is optional.
- `suite`, `minTests`, `storeValues`, `pageClues` and `reportUrl` also work as reporter options, and so do `outputDir` and `configFile`. Reporter options win over the file.
- The name of the suite comes from the reporter option, then from the variable `TRIAGELINE_SUITE`, then from the file. `publish --suite` files the run under the name you give, so use the same one.

## Commands

| Command | What it does |
|---|---|
| `triageline report` | builds the report again, for example after a change in the config |
| `triageline merge <folder...>` | makes one run of several shards |
| `triageline publish` | adds the run to the pages. `--dry-run` only shows what would change |
| `triageline check` | exit code 0 when everything passed or only known issues failed, 1 when the run needs attention or is incomplete, 2 when the run or the config cannot be read |
| `triageline init` | prints the setup steps |

Start them with `npx`. `npx triageline --help` lists all options.

## Known limits

- A fault that the test makes itself, such as `page.route` with a 500, is named like a real one.
- Only calls of pages from the `page` and `context` fixtures are recorded. Not recorded: pages of a `browser.newContext()` in your test, `page.request`, the `request` fixture, and clients such as axios. Their error text can still decide.
- Checked with Chromium on Linux and Windows. In Firefox and WebKit, network errors end up as "To investigate".
- Two tests that fail for one reason but with different errors are two groups.
- Text typed into an editable heading, or repeated by the page ("Results for …"), can be stored.
- Playwright 1.56.0 sometimes reports wrong line numbers in ES module projects. The command to run a group again can then run a whole file.

The reporter never changes the result of your test run. The fixture and the reporter add less than 5 ms to a short test (measured with `npm run overhead`: 100 tests, 5 runs each way).

## Development

```bash
npm ci
npx playwright install chromium
npm run verify
```

`npm run smoke` checks the packed package in new projects, and `npm run bench:blind` and `npm run bench:heldout` measure the accuracy again. The plan is in [docs/PLAN.md](https://github.com/munna7862/TriageLine/blob/main/docs/PLAN.md), and what was done in [docs/STATUS.md](https://github.com/munna7862/TriageLine/blob/main/docs/STATUS.md).

MIT licensed.
