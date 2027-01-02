# text-key.ts

## Purpose

A short key for a long text, for a map or a storage that must not hold the
text itself: the narration row's timing names (`narration-section.ts`) and
the walks kept on the phone (`walk-keep.ts`, by the tour's `tour.json`).

## Public API

- `textKey(text) -> string` - the length and a 32-bit FNV-1a hash in hex,
  `"12:1a2b3c4d"`. Any string; never throws.

## Invariants & assumptions

- The same text always has the same key, also in another page life: the
  value is stored.
- Two texts of the same length share a key once in about 4 billion. Fine for
  a file's name or a walk's progress, never for a check of bytes.

## Example

```ts
textKey('{"version":3}');
```

## Tests

`text-key.test.ts`.
