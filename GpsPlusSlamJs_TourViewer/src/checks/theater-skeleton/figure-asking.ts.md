# figure-asking.ts

## Purpose

Fetches the figure that is asked for, so that a slow one never replaces the one chosen after it.

## Public API

- `createFigureAsking({ asked, tell, show, failed }) -> { ask(choice), askFirst(choices), begin(saved, other) }`. None rejects: what goes wrong with the figure asked for last is told to `failed` in words.

## Invariants & assumptions

- What a figure says of its steps (`tell`) is passed on only while it is the one asked for last.
- An earlier figure that is ready later is not shown. What became of it goes to its own `late`, where it has one: `found` or `failed`.
- A choice whose `load` gives `null` came to nothing, which the person knows: `failed` gets no words.
- A choice with its own `failed` is told there instead, while it is the one asked for last.
- `askFirst` shows the first one that can be opened.
- `begin` opens the first saved figure. The other one follows when there is none, when the list cannot be read, or when the saved one fails. It does nothing more once a person has chosen.

## Tests

`figure-asking.test.ts`.
