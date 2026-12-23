# Ground heights that are still missed: follow-up

**Status:** filed, not acted on. Read in the code, not seen on the page.

Heights that come late or not at all are used or asked for again
([`terrain-cycle.ts`](../src/terrain-cycle.ts.md)). Three cases are left:

- **Only the fast source (AWS) answers, and later than 8 s.** Its request ends
  at `FALLBACK_DEM_TIMEOUT_MS`, and `racingProvider` keeps no late answer of
  the fast source. With Mapterhorn away as well the ground stays flat, and each
  further try ends the same way.
- **Some near tiles fail and others come.** The gap takes the mean of the
  rest. It is asked for at the next load, but no further try starts for it:
  `meanFilledPosts` counts the whole store, also far from the user, so it
  cannot say that this window lacks heights. A count per window could.
- **Only the globe's heights at the rim fail.** The far ground then stays
  without the blend, which can show a step beside the globe, until the next
  load.
