Blind set (docs/PLAN.md 9.3): 24 failing tests for the demo shop, written by an agent that had not seen Triageline or its rules. `truth.json` holds the real causes, which a second agent checked. `npm run bench:blind` scores the set and writes its section of `docs/ACCURACY.md`.

The first commit of this folder holds the set as it was written. After that only `tests/fixtures.ts`, the reporter and the path to the shop were changed, to connect Triageline.

Never change a cause rule because of a case in this set. Ports 4327 and 4328 must be closed.
