# Changelog

## 0.1.0

First release.

- Reporter: puts failed Playwright tests in groups, names a cause only with evidence, and writes one offline report.
- Evidence fixture: records failed API calls of the page, without bodies, headers, cookies or query strings.
- Hints for missing elements, a command that runs a group again, and the test time lost to retries.
- `triageline merge` for shards, and `triageline publish` for a history on GitHub Pages: new and returning failures, flaky tests and incomplete runs.
- Your own rules, known issues with a last day, and patterns for text to hide.
- Measured accuracy, in [docs/ACCURACY.md](docs/ACCURACY.md).
