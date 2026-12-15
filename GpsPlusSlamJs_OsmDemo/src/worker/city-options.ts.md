# `worker/city-options.ts`

## Purpose

The `buildCity` options of one full pass of the worker, from that pass's
build choices. It lives outside `demo-worker.ts` because that file cannot be
imported by a test (it registers its message listener at import time), and
what the demo asks of the library is worth pinning.

## Public API

- `demoCityOptions({ window, scheme, groundTint, inventedRoofs, markings }) -> CityOptions`:
  - `window` passed as is (the fetched tiles cut to the drawn ground, or the
    plate clip; the worker picks it);
  - `furniture: ["lamp", "bollard"]` (the POI layer draws benches and bins);
  - `roads: { markings }`;
  - `groundTint` as given (false while AR runs);
  - `parcels: false`, always (below);
  - `builtUpGround`: true for the painted scheme alone (below);
  - `lookBuildOf(scheme)`: `colours`, and with the time-of-day blend `looks`;
  - `inventedRoofs` as given.
- No error modes of its own: an unknown scheme is refused by the worker
  before it gets here, and `buildCity` validates the rest.

## Invariants & assumptions

- **No field parcels.** The library cuts farmland into toned parcels and
  tones meadows by default; the deployed demo keeps its plain class tint
  until the painted look ships whole, with the parcels and its own default
  (`../ground-mode.ts.md`). Turning them on here is that step's change.
- **Town ground in the painted scheme only.** Its neutral is a meadow green,
  so unmapped ground between close buildings is painted as homes; every other
  scheme's neutral is a grey and its raster stays as it was.
- Pure: the same choices give equal options, so the worker's build key
  (`mesh-planner.ts`) still describes what is built.

## Examples

```ts
const city = buildCity(
  features,
  ground,
  demoCityOptions({
    window,
    scheme: "today",
    groundTint: true,
    inventedRoofs: true,
    markings: true,
  }),
);
```

## Tests

`city-options.test.ts`: no parcels in any look, a field and a meadow built
with these options painting only plain class bytes, town ground asked for by
the painted scheme alone, and the pass's other
choices carried through.
