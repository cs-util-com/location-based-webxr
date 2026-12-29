# `zip-check-slice.ts`

## Purpose

The Redux state of `zip-write-check.html` and its rules: which step comes next, which write counts as a round, when to close the browser, and when a larger file is offered.

## Public API

- `createZipCheckStore()`, `zipCheckActions`, `initialZipCheckState`, and the types `ZipCheckState`, `Round`, `WritePart`.
- `selectStep(state)`: `make`, `add`, `check` or `result`.
- `selectWaitForSwap(state)`: whether this round is to be cut in part 3 (rounds 2, 4 and 5, when part 3 takes at least 3 s).
- `selectLargerMb(state)`: a size to offer, or null.
- `isOver(state)`, `seconds(ms)`, `ROUNDS` (5), `DEFAULT_MB` (200), `MAX_MB` (2000).

## Invariants

- A round counts only when its write began and was noted neither as finished nor as failed.
- After `new-whole` the added entry belongs to the expected file; after `broken` or `gone` the file is forgotten and made anew. The rounds stay.
- `busy` and `message` are never restored: a page that opens runs nothing.
- The state is plain data. The file handle is kept by the session.
- 5 s for a write and 3 s for its last part are estimates of what a hand can hit (open the overview, swipe). A larger file is offered below them, sized for 1.6 times that. A part 3 under 0.3 s is taken for a rename, which no size makes longer.

## Tests

`zip-check-slice.test.ts`.
