GitHub Actions workflows to copy. They publish to the branch `gh-pages`, folder `triage`.

- [`github-actions.yml`](github-actions.yml): one job.
- [`github-actions-sharded.yml`](github-actions-sharded.yml): four shards, merged into one report.

Both publish only from `main`, because pull requests from forks have no write token.
