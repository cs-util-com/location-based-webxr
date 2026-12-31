# skeleton-words.ts

## Purpose

The words of the page: what each point is called and for, and what the settings of an arm or a leg ask.

## Public API

- `nameOf(name)`, `spokenNameOf(name)` (with the hand where only a colour shows it), `panelOf(selected, skeleton, effects) -> Panel | null`.

- `OTHER_STANCE`: said at a copy whose drawing is not bent.
- `beingSaved(name)`: said to whoever tries what has to wait for a new cut.

## Invariants & assumptions

- A setting is asked only where it changes something on this figure, and not before that is known.
- An arm that swings a little although nobody said that it swings (the guess is unsure of it, or something is in its hand) has neither answer chosen, and the question says so. A tap on "is held still" then holds it.
- What a hand holds is asked at the hand, at the points of the thing and at the whole arm. At a point there are no more than two questions: on a phone a third one covers the figure. The arm has all of them.
- The points of a held thing have short names, since the widest name decides how large the figure is. Their colour says which hand it is.

## Tests

`skeleton-words.test.ts`.
