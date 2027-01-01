# Accuracy

How often is a named cause right? Two sets answer that, and Triageline's rules are never changed because of one of their cases.

- **Precision**: named and right, out of all that got a name. The target is at least 90% on each set.
- **Coverage**: how many failures got a name. There is no target, so nobody is tempted to guess. The others say "To investigate".

The sections below are written by `npm run bench:blind` and `npm run bench:heldout`.

<!-- heldout:start -->
## API fault set

The demo shop of [Proofline](https://github.com/munna7862/proofline), which existed before Triageline. Proofline broke its API in 40 ways, and 20 tests failed.

| Precision | Coverage |
|---|---|
| **100.0%** (12 of 12 named causes are right) | 60.0% (12 of 20 failures got a name) |

Real cause, and the cause that was named:

| Really | product | environment | test-code | test-data | no name |
|---|---|---|---|---|---|
| product | 6 | 0 | 0 | 0 | 8 |
| environment | 0 | 6 | 0 | 0 | 0 |

**Limits.** The named causes in this set are only 500 answers and dropped calls, and it was tried once with a prototype before Triageline was built. It checks that the parts work together. It does not prove general accuracy.

Measured on 2027-01-01 with commit `483e76fd5b` and Playwright 1.63.0.
<!-- heldout:end -->

<!-- blind:start -->
## Blind set

24 failing tests for the demo shop in this repository. Their author, an AI agent, had not seen Triageline, its rules or the tests used to develop them. A second agent checked every cause before the first scoring.

| Precision | Coverage |
|---|---|
| **100.0%** (6 of 6 named causes are right) | 25.0% (6 of 24 failures got a name) |

Real cause, and the cause that was named:

| Really | product | environment | test-code | test-data | no name |
|---|---|---|---|---|---|
| product | 1 | 0 | 0 | 0 | 6 |
| environment | 0 | 4 | 0 | 0 | 2 |
| test-code | 0 | 0 | 1 | 0 | 5 |
| test-data | 0 | 0 | 0 | 0 | 5 |

**Limits.** The set is small: one more or one less right answer changes the precision by 17 points. The faults were made on purpose in a small app, so real suites can give other results.

Measured on 2027-01-01 with commit `286d99ef4a` and Playwright 1.66.1.
<!-- blind:end -->
