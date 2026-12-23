# `city-arrival.ts`

## Purpose

Says when the city's first part is drawn and when the whole city is, for what
must not wait for the neighbour ring (the land around the city) and what must
(the orbit, the woods governor's fresh start). `main.ts` owns one instance.

## Public API

- `createCityArrival({ waitsForRing, firstPart, cityDrawn }) -> CityArrival`
  - `partDrawn()`: call it for every drawn part. Tells `cityDrawn` when the
    city is whole, then `firstPart` at the very first part.
  - `ringSettled()`: call it when every cell of the ring is drawn or failed.
    Tells `cityDrawn` and returns true the first time, false after it.

No function throws; the callbacks' own errors pass through.

## Invariants & assumptions

- `firstPart` runs at most once, and never without a drawn part.
- Without a ring every part is the whole city.
- Its flags are the page's load marks, read by nothing else, so they stay in
  the closure and not in the store.

## Examples

```ts
const cityArrival = createCityArrival({
  waitsForRing: ringOn,
  firstPart: () => farLand?.cityStands(),
  cityDrawn,
});
cityArrival.partDrawn();
```

## Tests

- `city-arrival.test.ts`: the first part told once and before the ring; the
  whole city at the settled ring and at later parts; a ring that settles
  first; no ring.
- That the page asks for the land while the ring still loads:
  `playwright-tests/scene-frame.spec.js`, "the land around the city".
