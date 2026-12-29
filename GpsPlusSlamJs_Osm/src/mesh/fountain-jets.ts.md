# `mesh/fountain-jets.ts`

## Purpose

Where a jet of water rises and how high, for every fountain that holds water.
Positions only; `visualization/fountain-spray` of the app framework draws them.

## Public API

- `fountainJets(features, { frame, groundHeightM }): FountainJet[]` - `x`, `y`
  (ENU metres), `baseM` (the water it rises from), `heightM` (over that), `shown`:
  `always`, `with-models` (it stands on the model of a point, so it goes when that is not
  drawn) or `without-models` (a basin's, only where the point's model in it is not drawn).
  Never throws; a fountain without a usable shape has no jet.

## Invariants & assumptions

- **An area** gets one jet over its centroid, from the level of the basin's
  water. None when the centroid lies outside the area or in a hole: such a
  basin runs round something.
- **A point** gets a small jet on top of the model `poi-models.ts` stands there,
  with that model's stable scale.
- **A point inside an area** takes the area's jet over: one fountain, one jet. The
  basin's own is there too, for a page that hides the models: the basin is still drawn.
- The height is 0.6 m and 0.45 of the radius, 5 m at most. The map's `height`
  of a fountain is not read: it is the statue's as often as the jet's.
- Splash pads and anything below ground have none.

## Example

```ts
fountainJets(features, { frame, groundHeightM: () => 0 });
```

## Tests

`fountain-jets.test.ts` - the middle and the level, the height's limits, the
model's top, one jet at a time for an area with a point, a horseshoe, what is no fountain.
