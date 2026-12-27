# try-out-device.ts

## Purpose

What the page takes from the browser, in one object that a test replaces.

## Public API

- `tryOutDevice() -> TryOutDevice`: `saved()`, `performer(id)`, `paintFace(id, canvas)`, `stage`, `sensor`. The first three reject when the browser keeps no characters or a picture cannot be read.

## Invariants & assumptions

- It reads the library (`list`, `files`) and never saves, renames or removes. Opening the store creates its empty folder where there is none yet.
- The built-in characters are painted once.
- A face is painted from the box that `src/theater/library-sheet.ts` finds.

## Tests

`playwright-tests/character-try-out.spec.js`.
