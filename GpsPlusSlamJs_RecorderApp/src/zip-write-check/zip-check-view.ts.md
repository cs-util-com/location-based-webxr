# `zip-check-view.ts`

## Purpose

What `zip-write-check.html` shows for a state: words, colour, progress and at most two buttons. Pure.

## Public API

- `viewOf(state, wantedMb)`: the `ZipCheckView` (`tone`, `roundLine`, `headline`, `lines`, `progress`, `primary`, `secondary`). Buttons carry a `ZipCheckAction`.
- `requestedMb(search)`: `?mb=` as a whole number from 1 to 2000, else 200.
- `reportText(state, { browser, build })`: the text of "Copy result".

## Invariants

- No button while something runs.
- After the last round the colour stands for all rounds: one bad round makes it red.
- The summary names how many rounds were cut in part 3, and says so when none was.

## Tests

`zip-check-page.test.ts`.
