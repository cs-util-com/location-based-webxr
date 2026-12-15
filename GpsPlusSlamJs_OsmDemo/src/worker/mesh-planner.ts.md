# `src/worker/mesh-planner.ts`

## Purpose

Answers one question per scoring pass: **does this pass have to rebuild the
city, or may it send only the region slabs?** (W6, finding R3-3.)

## Public API

- `meshBuildKey(inputs: MeshInputs): string` - the build's identity; the worker
  stamps it on every full mesh (`TransferableMesh.buildKey`).
- `needsFullBuild(inputs, drawnKey: string | undefined): boolean` - pure:
  `true` whenever the page does not already draw a mesh with this key
  (`drawnKey` is the key the page sent back, `undefined` when it draws none).
- `meshBuildChoices({ colourScheme, groundTint?, inventedRoofs?, markings? })`
  - one request's build choices with omitted fields filled as before they
    existed (`groundTint`, `inventedRoofs` and `markings` default to `true`).
- `MeshInputs` - `position`, `loadedTileCount`, `terrainStamp`, `choices`
  (the named build switches: `colourScheme`, and each later switch).

## Invariants & assumptions

- **The PAGE's drawn key decides, not the last build.** A reply can be
  dropped (the page aborts a superseded call; the worker drops the reply of
  an aborted request). Remembering what was BUILT then answered the next
  same-key pass with slabs only, so a colour switch waiting for its mesh
  stayed on "Applying..." with the old colours drawn. With the drawn key a
  dropped build is simply built again.
- **The choices are a named map, sorted into the key**, so a new switch joins
  the key without a change here and listing order is irrelevant.
- **These inputs are exactly what the geometry is a function of.**
  - `position`, because the mesh is built in an ENU frame anchored there, so
    every vertex moves when the user does;
  - `loadedTileCount`, because the feature set only grows by loading another
    fetch tile;
  - `terrainStamp`, because every builder samples heights from the held field.
    It is the stamp of that field (`HeldTerrain.gridStamp`), not of the DEM
    store, whose heights can be newer than the grid the builders read.
- **A widening ring changes none of them, and neither does a category change.**
  The first is the item: three passes per click used to mean three full builds
  of a 2.8 km city. The second is a bonus the input-keyed design gives for free —
  switching category rebuilt everything for a recolouring the main thread does
  anyway.
- **A count for the tiles and a stamp for the terrain, not the things
  themselves.** Both are "has this been replaced?" questions; deep-comparing
  megabytes of features and a 55 000-post field every pass would cost more than
  the rebuild it avoids. Tiles are only ever added, so a count is faithful rather
  than a proxy; the terrain is replaced wholesale, so a monotonic stamp is.
- **The bias is towards rebuilding.** Anything the planner cannot prove unchanged
  counts as changed. A needless rebuild costs milliseconds; a skipped one leaves
  the city drawn for the previous position under the current position's cells.
- **Only the DRAWN build counts.** Returning to a previous position
  rebuilds, deliberately: a history of every position visited would be a leak,
  and one extra rebuild is cheaper than the bookkeeping.

## Examples

```ts
const inputs = {
  position: snapshot.position,
  loadedTileCount: pipeline.loadedTileCount(),
  terrainStamp: heldTerrain.gridStamp,
  choices: { colourScheme: scheme },
};
return needsFullBuild(inputs, request.drawnBuildKey)
  ? {
      kind: "full",
      mesh: { buildKey: meshBuildKey(inputs), ...buildMesh(/* ... */) },
    }
  : { kind: "regions", regions: buildRegionSlabs(regions, options) };
```

## Tests

`mesh-planner.test.ts`. One test per input the geometry depends on, because the
decision can be wrong in two directions with very different costs: too eager
gives back the whole saving, too rare draws the previous position's city. The
category-change test is the one that documents the unlooked-for win, and the
"rebuilds again after returning" test pins the deliberate choice to compare with the
drawn build only. "rebuilds after a full build whose reply the page never drew"
pins the dropped-reply case.

**"The fixed-frame rebuild saving, as a number" is a MEASUREMENT that happens to be a
regression guard.** The claim — a step no longer re-extrudes the city — shipped
as an assertion because nobody could time it: the e2e stubs the network, so its
fixture city is small and a full build there is cheap. But the saving is a
**rate**, not a duration, and the rate is what this module decides, so it
measures deterministically with no clock:

- 600 m walked in 30 steps of 20 m — 7 full builds instead of 31 (77 % fewer)
- 1 km walked in 20 m steps — 10 instead of 51 (80 % fewer)
- 1 km walked in 50 m steps — 10 instead of 21 (52 % fewer)

The counterfactual counts **positions, not steps**: N steps is N + 1 standing
positions, and a verbatim-position key rebuilt at every one of them. That `+ 1`
is asserted rather than assumed — the walk's own length is a test (`walks the
distance every figure quoted from it claims`), because these numbers are quoted
outside this module and an off-by-one in the loop bound made all three of them
wrong by a step without anything failing (raised in review on #269).

**Rebuilds are bounded by the DISTANCE travelled — about one per 110 m — not by
the NUMBER of position changes.** Against the 2 881 ms full build recorded from a
real run in `demo-worker.ts`, a 1 km walk avoids ~115 s of worker time. The
paired counterweight asserts the walked positions really are distinct, so the
measurement cannot pass for a planner that stopped consulting position at all.

The reply SHAPE this feeds (`MeshUpdate`, a discriminated `full` | `regions`) is
covered on the main-thread side by `refresh-cycle.test.ts` — that a
regions-only pass merges into the held mesh rather than blanking the buildings.

## The colour scheme

`MeshInputs.colourScheme` is part of the key: the city's colours are baked into
its buffers, so a switch is a full rebuild and the passes after it are not.
Tested in `mesh-planner.test.ts`.

## Invented roofs

`inventedRoofs` is a build choice and so part of the key: switching it rebuilds
the city, and an omitted request field keys the same as `true` (the library's
default). Tested by "keys the invented roofs, which an omitted request field
builds" in `mesh-planner.test.ts`.

## The neighbour ring

`MeshInputs.ringVersion` (absent with `ring=off`) joins the key as
`ring=<version>`, so a ring cell that arrives or is released rebuilds the
city; without a ring the key does not name one. Tested in
`mesh-planner.test.ts` ("keys the neighbour ring only when there is one").
