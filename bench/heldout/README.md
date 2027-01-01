API fault set (docs/PLAN.md 9.2): `npm run bench:heldout` breaks the API of Proofline's demo shop with Proofline's own faults, scores every failed test and writes its section of `docs/ACCURACY.md`. It needs the network and about 90 seconds.

Expect 42 faults (40 applicable), about 20 failures and 12 named. If a result is very different, look for a mistake in the script first.

Never change a cause rule because of a case in this set.
