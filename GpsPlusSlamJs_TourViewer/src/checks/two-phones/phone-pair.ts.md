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
- The phone that scans first stops its camera once it shows its own code: its addresses are in that code.
- A scan goes on when the person looks at another step: the link can still open. The link opening, a failure or a new try ends it.
- The role is the one chosen when `begin` was called.
- The other phone's count is joined without a press; a busy phone joins as soon as it is free, moving the page to step 4 so the running count and Stop button are shown (a lock that just ended stays in step 5's list and in the file). It counts no longer than the longest time the page offers.
- A look after the unlock that the person stopped is not kept. One that a lost link ended is.
- A failed link ends a count and the look after an unlock. The count keeps its numbers and reports `The link was lost.` as an error. Stop keeps the numbers and reports `Ended early.`.
- If an open link fails while idle, the status reports the loss unless it still shows a finished count. The flag `countDone` beside the text says so, never the words. The round records the failure either way.
- The lock's length comes from the clock on the wall, which goes on while the phone sleeps.
- The screen is kept on until the link fails or ends, so only the power button locks it.

## Tests

- `phone-pair.test.ts`: two of them paired in one process, over a link that is replaced.
- `playwright-tests/two-phones-check.spec.js`: two pages over a real link.
