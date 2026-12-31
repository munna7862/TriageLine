# Status

What was done, and the command that proved it. Newest sprint last.

| Sprint | State |
|---|---|
| 0 Setup | in progress |
| 1 Core | not started |
| 2 Nightly view | not started |
| 3 Proof and release | not started |

## Sprint 0

### T0.1 Name

```text
$ curl -s -o /dev/null -w '%{http_code}' https://registry.npmjs.org/triageline
404
```

Free on npm. GitHub and web search: no testing product with this name (decision D1). The owner had seen this result when giving the go-ahead for Sprint 0.

### T0.2 Repository

```text
$ npm run verify
# tests 4
# pass 4
# fail 0
PLACEHOLDER demo: nothing was checked. Task T1.5 in docs/PLAN.md builds this.
PLACEHOLDER bench:tune: nothing was checked. Task T1.5 in docs/PLAN.md builds this.
exit 0
```

Linux, Node 22.24.0. Run with Playwright 1.66.1 and 1.56.0, with the same result. The architecture tests were also checked the other way round: a file import, a clock and a Playwright import in `src/core`, and a runtime dependency, each made a test fail.
