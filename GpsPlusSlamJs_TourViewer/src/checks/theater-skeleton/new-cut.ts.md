# new-cut.ts

## Purpose

Cuts the picture on the canvas again while a person moves the sliders, and holds the last cut that worked.

## Public API

- `createNewCuts(id, { file, cut }, { cutter, dispatch }) -> NewCuts`: `good()`, `change(choice)`, `settled()`, `close()`. None throws or rejects: a refused cut is told to the store in words.

## Invariants & assumptions

- Nothing is saved here.
- It cuts 220 ms after the last move, since a finger moves a slider in many small steps. `settled()` does not wait for that: it begins at once with what is waiting, and gives the last good cut.
- The picture goes to the worker once, which keeps it. So each picture has a `cutter` of its own, which `close()` ends.
- Settings that cannot be cut leave the last good cut as it is.

## Tests

`mending-desk.test.ts`.
