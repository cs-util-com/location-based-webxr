# skeleton-words.ts

## Purpose

The words of the page: what each point is called and for, and what the settings of an arm or a leg ask.

## Public API

- `nameOf(name)`, `panelOf(selected, skeleton, effects) -> Panel | null`.

## Invariants & assumptions

- A setting is asked only where it changes something on this figure, and not before that is known.

## Tests

`skeleton-words.test.ts`.
