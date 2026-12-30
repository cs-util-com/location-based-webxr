# `mesh/water-kinds.ts`

## Purpose

Says what kind of water a mapped area is: how long its waves are, how much foam
lies at its banks, and whether it flows.

## Public API

Public of the package: `WATER_WAVES` (`sea` 1, `river` 0.45, `pond` 0.16). The
rest is inside `mesh/`:

- `WATER_KINDS` - the kinds by rank, each `{ waves, surf, flows }`. Rank 0 is no
  water. Where two areas overlap the higher rank is drawn. `SEA_RANK`, `POND_RANK`.
- `waterLines(features, frame)` - rivers (1 m/s), streams (0.6 m/s) and canals (0)
  mapped as lines on the surface, in the direction of the flow.
- `waterRankOf(tags, rings, lines)` - the rank of one area.

No error modes: unknown tags are plain water.

## Invariants & assumptions

- **Waves by width**, twice the area over the shore's length (for a round pond its
  radius): under 18 m `pond`, under 160 m `river`, else `sea`. In three steps only,
  because a river is mapped in pieces and the waves break off between two pieces
  with different values. For the same reason what flows never has more than the
  waves of a river.
- **Movement by tags, then by lines.** `water` or `waterway` says river, canal or
  still water. An area that says no more than `natural=water` flows when a river or
  stream runs through it, and is a canal when only a canal does. A line is asked every
  5 m, not at its nodes: a straight one has none between two banks. One on an island does
  not count, nor one that ends on the shore: the points asked lie between the nodes.
- **Foam by kind:** the sea 1, a river 0.65, a large lake 0.6, a lake or harbour 0.4,
  a stream 0.25, ponds and canals 0.12. A canal has its low value at any width: its
  walls stand upright.
- Lagoons, bays and harbours of 160 m and more are sea.

## Example

```ts
const lines = waterLines(features, frame);
const { waves, surf } = WATER_KINDS[waterRankOf(tags, rings, lines)]!;
```

## Tests

`water-kinds.test.ts` - waves by width, canals, the order of the foam, a wide
river, areas without a word on their kind, a line without a node inside, an island, which lines are read.
