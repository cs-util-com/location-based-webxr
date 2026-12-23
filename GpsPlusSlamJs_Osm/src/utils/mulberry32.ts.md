# `mulberry32.ts`

## Purpose

The one seeded generator of `GpsPlusSlamJs_Osm`. The framework depends on this
package, so this package cannot import the framework's
`utils/mulberry32.ts` and keeps a copy of it.

## Public API

- `mulberry32(seed: number): () => number`: a new generator. The seed is read
  as an unsigned 32-bit integer. Never throws.

## Invariants & assumptions

- **The same code as the framework's.** A change belongs in both files;
  `tests/repo-config/mulberry32-copies.test.js` compares them.
- **The sequence is a contract.** The places that `allocate/` finds follow from
  it, so another sequence moves every place of every app.
- No other file of this package may carry a copy;
  `tests/repo-config/duplicate-helpers.test.js` enforces that.

## Examples

```ts
import { mulberry32 } from "../utils/mulberry32.js";

const next = mulberry32(1);
next(); // 0.6270739405881613
```

## Tests

- `tests/repo-config/mulberry32-copies.test.js`: both copies are the same code.
- `allocate/draws.test.ts`: the first numbers of rows, pinned.
