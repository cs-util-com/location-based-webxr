# phone-pair.ts

## Purpose

Leads one phone through the check: makes the link from codes the person carries across, measures over it and writes every outcome to the store. The page only shows the store and calls these actions.

## Public API

- `createPhonePair(deps) -> PhonePair` - `prepare`, `begin`, `scanAnswer`, `use(text)`, `count(ms)`, `lock(ms)`, `probe`, `stop`. None of them throws; what went wrong is in the status and in the file.
- `probeAddress(round)` - the address to ask for: the other phone's, else the hotspot's likely one.
- `isLinked(round)` - the link works now.

## Invariants & assumptions

- The camera is asked for before the link is made, also by the phone that shows first: without that permission a browser gives a page only one of its addresses, or hides it.
- `begin` ends the older link. News of an older link still reaches its own round.
- A wrong code does not end the scan; its words are shown once while it stays in the picture.
- The other phone's count is joined without a press, unless this phone is busy.
- A failed link ends a count and the look after an unlock at once.
- The lock's length comes from the clock on the wall, which goes on while the phone sleeps.
- The screen is kept on while a link exists, so only the power button locks it.

## Tests

- `phone-pair.test.ts`: two of them paired in one process, over a link that is replaced.
- `playwright-tests/two-phones-check.spec.js`: two pages over a real link.
