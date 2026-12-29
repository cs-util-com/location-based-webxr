# `mesh/forest-feature-index.ts`

## Purpose

Picks, for one forest tile, the features that can change it, so a consumer
that holds a whole loaded city hands `buildForestTile` tens of features per
tile instead of every feature it has. The boxes are computed once per
feature set; a pick is one box test per feature.

## Public API

- `createForestFeatureIndex(features) → ForestFeatureIndex`: keeps each
  feature with the box of every finite position it carries (a node's
  position, a way's geometry, a relation's member positions and
  geometries). A feature without one is dropped.
- `ForestFeatureIndex.size`: the features held.
- `ForestFeatureIndex.near(key) → OsmFeature[]`: the features whose box
  touches `forestTileReachBounds(key)` (the tile's box grown by
  `FOREST_EXCLUSION_REACH_M`), in input order. RangeError for a malformed
  key.
- `forestTileReachBounds(key)` (in `forest-tiles.ts`) gives that grown box.

- `treeless()`: the parks and cemeteries without trees (`treeless-areas.ts`), worked out
  on the first call and kept.
- `treelessNear(key)`: those of them whose box touches the tile's grown box, each with the
  fetch cells its box overlaps: a tree in any of them can still make it an area with trees.

## Invariants & assumptions

- **A pick never changes a tile**: everything the generator can use for a
  tile has a position inside the grown box or a box that crosses it, so a
  tile built from `near(key)` has the bytes of one built from the whole set.
- The index keeps the features it was given: a consumer whose feature set
  changes builds a new index (the OsmDemo worker does so per loaded tile
  count).
- Longitudes are not wrapped, as in generation: features across the
  antimeridian are not picked for an edge tile.

## Examples

```ts
const index = createForestFeatureIndex(merged.values());
const result = buildForestTile(key, {
  features: index.near(key),
  heightAt,
  loadedCells,
  window,
});
```

## Tests

- `forest-feature-index.property.test.ts`: random woods, orchards, rows,
  roads, buildings, mapped trees and wood relations around a tile; every
  tile within 450 m built from the pick equals the tile built from the
  whole set; a far feature is left out and a feature without positions is
  not held.
