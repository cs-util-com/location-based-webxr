# rest-motion.ts

## Purpose

How a figure moves in a rest that lasts longer than it was recorded. Stretched over all of it, a step of half a second would become slow motion.

## Public API

- `stretched(s, nowS, wasS) -> { takeS, still }` - what is seen `s` seconds into a rest that lasts `nowS` and was recorded with `wasS`.
- `restAt(pauses, t, marks?) -> { takeS, still } | null` - the same for a second `t` of the recording, as `clip-time.ts` counts it; `null` outside of every rest. `marks` are seconds at which exactly that second has to be seen.
- `takeS` is the second of the recording whose movement is seen, `still` from 0 to 1 how much the figure stands about instead (`idle-motion.ts`).
- None throws.

## Invariants & assumptions

- Up to twice its length a rest is stretched evenly. In a longer one the figure moves at half its speed at the least, comes to rest within at most 1 s, stands in the middle, and moves on to where the recording goes on.
- **Only what is seen changes, not the time.** Every second of the scene still has exactly one second of the recording (`clip-time.ts`), and pins and joints are kept by that.
- **The pins of a take are its marks**: a figure is exactly where it was put at the moment of a pin, and stands between two of them. So a rest that is made longer moves nothing outside of it.
- It never goes back, and begins and ends as recorded.
- The values are those of the prototype in `public/prototypes/theater-pauses/`.

## Example

```ts
restAt([{ fromS: 3, toS: 4, lengthS: 12 }], 3.5); // { takeS: 3.5, still: 1 }
```

## Tests

- `rest-motion.test.ts` - examples, marks, the same as the prototype for any rest, no jump and no way back.
- `actor-path.test.ts` - the same as it is seen, with pins and with a take that goes on from the middle of such a rest.
