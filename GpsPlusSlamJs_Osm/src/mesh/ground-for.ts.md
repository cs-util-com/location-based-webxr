# `src/mesh/ground-for.ts`

## Purpose

The one question the builders of what a bridge can carry ask for a height:
what does this feature stand on? The terrain, unless a bridge carries it
([`bridge-decks.ts`](bridge-decks.ts.md)).

## Public API

- `HeightAt` - `(position: LatLng) => number`, metres.
- `GroundHeights` - `{ groundHeightM?, heightFor?, surfaceFor?, wallsFor? }`. `groundHeightM` is the
  terrain (absent: flat at 0). `heightFor(feature)` is the height for a feature
  something carries, or `undefined` where it lies on the terrain.
  `surfaceFor(feature)` gives the triangles of a bridge's surface that belong to
  one of its ways ([`bridge-surfaces.ts`](bridge-surfaces.ts.md)).
  `wallsFor(feature)` gives the walls under a way on land that a bridge's end
  raises ([`bridge-ramps.ts`](bridge-ramps.ts.md)), `undefined` for all others.
- `DeckCorner` - a corner of those: ENU metres and a height.
- `groundFor(feature, heights)` - `heightFor`'s answer, else `groundHeightM`,
  else `undefined`.

## Invariants & assumptions

- A builder that draws something on the ground calls `groundFor`, never
  `groundHeightM` alone, or its things stay on the water under a bridge.
- Buildings and trees do not ask: they carry their own height or stand on land.

## Examples

```ts
const height = groundFor(feature, options);
const up = height?.(position) ?? 0;
```

## Tests

Through its callers in `bridge-decks.test.ts`.
