# Status

What was done, and the command that proved it. Newest sprint last.

| Sprint | State |
|---|---|
| 0 Setup | built and reviewed; Gate 0 waits for the owner (make the three CI jobs required, merge) |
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

### T0.3 CI

Read from the job logs on [pull request 1](https://github.com/munna7862/TriageLine/pull/1):

| Commit | newest Playwright (1.66.1), Linux | Playwright 1.56.0, Linux | Windows (1.66.1) |
|---|---|---|---|
| `11bcdc8` [run](https://github.com/munna7862/TriageLine/actions/runs/53009032118) | green | green | green |
| `e9280f1`, one test fails on purpose, [run](https://github.com/munna7862/TriageLine/actions/runs/53009200666) | red | red | red |
| `69d0c3d`, that test removed, [run](https://github.com/munna7862/TriageLine/actions/runs/53009312751) | green | green | green |

### Review

An independent agent reviewed `11bcdc8` with the text in plan Appendix B: **PASS**, no blockers, no majors, 6 minors. All six are fixed:

1. The purity check could be bypassed, for example with `new Date` or an impure relative import. It now parses the code, and a test runs it on 24 bad examples.
2. The same check failed on harmless words in strings. It has a test with such text now.
3. D1 counted too few repositories with the same name.
4. This file had no T0.3 entry yet.
5. `stripAnsi` left a part of colour codes that use colons. Fixed, with a test.
6. D5 said that folders exist which do not.

```text
$ npm run verify
# tests 6
# pass 6
# fail 0
exit 0
```
