# every-screen.js

## Purpose

One visit, looked at on several screens. A layout check needs the page in a
certain state, and reaching it (a tour opened, AR entered, a code measured)
takes far longer than the check. So a spec reaches the state once and turns
the page to each size, as a phone does that is turned on its side.

## Public API

- `onEveryScreen(page, screens, check)`: for each of `screens` (`{ width,
height }`, more fields allowed) sets the page's size, waits two frames and
  runs `check(screen)` as a step named by the size. A failed check ends the
  test; the step tells the size.

## Invariants & assumptions

- `check` leaves the page as it found it, or the next size starts from what
  it left.
- What a page decides only once, when it opens, is not seen by a resize:
  such a check opens the page at each size.

## Tests

The specs that import it.
