Real Playwright error texts, one folder per version (docs/PLAN.md 7.2).

- `capture/` has the failing tests. `node scripts/capture-samples.ts 1.56.0 latest` runs them and saves `<version>/samples.json`.
- `expected.ts` lists what the parser and the cause rules must read from each sample, in every version.

The files are raw on purpose. The words `body-secret`, `header-secret` and `query-secret` stand for data that must never be stored.
