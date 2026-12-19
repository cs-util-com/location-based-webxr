# two-phones-check.ts

## Purpose

Draws `two-phones-check.html` from its store, one step at a time, and hands the person's presses to `phone-pair.ts`.

## Public API

- `startTwoPhonesCheck(doc, deps?)` - wires the page. `deps` replaces the phone's parts in a test.

## Invariants & assumptions

- What to do in the connect step depends on who shows first and on how far the pairing is (`CONNECT_TODO`).
- The code is the visitor page's link code (`link-qr.ts`) at the screen's full width. It has a border of two squares, the page's padding adds two more: scanners want four.
- Counting and locking need an open link. Their buttons are off without one, and the step says why.
- What the page is and what its file holds stands on the first and the last step only: in between, the code must fit on the screen.
- `Start over` begins a new round; what was measured before stays in the file.

## Tests

- `two-phones-check.test.ts`: the page in jsdom, with the link replaced.
- `playwright-tests/two-phones-check.spec.js`: two pages over a real link.
