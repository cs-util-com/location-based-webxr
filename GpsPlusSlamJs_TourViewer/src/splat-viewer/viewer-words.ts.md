# viewer-words.ts

## Purpose

What the page calls a stretch of a saved splat, and every sentence it says when
something is wrong with a file or a browser. For a person who knows nothing of splats.

## Public API

- `lookOf(stretch, canShow) -> Look` - `good`, `weak`, `poor`, or for one that
  cannot be shown `missing` (not in the file) or `refused` (in the file, but it
  could not be opened here). A stretch nobody judged is `weak`, so that it
  never passes for good.
- `TROUBLES[kind] -> { title, text, action }` - what stops the page,
  with what its button does (`choose` a file, `reload`, show it `again`), or
  null.
- `TROUBLE_OF_FILE`, `TROUBLE_OF_STRETCH` - the reader's refusals as these.

## Invariants & assumptions

- No sentence names a splat, a PLY, a decibel or WebGL.

## Example

```ts
TROUBLES[TROUBLE_OF_FILE["cut-off"]].title; // "This file is damaged"
```

## Tests

`viewer-words.test.ts`.
