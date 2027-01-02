# `worker/city-options.ts`

## Purpose

The `buildCity` options of one full pass of the worker, from that pass's
build choices. It lives outside `demo-worker.ts` because that file cannot be
imported by a test (it registers its message listener at import time), and
what the demo asks of the library is worth pinning.

## Public API

- `demoCityOptions({ window, scheme, groundTint, inventedRoofs, markings, water?, detail?, tagSoftening?, nightStreets? }) -> CityOptions`:
  - `window` passed as is (the fetched tiles cut to the drawn ground, or the
    plate clip; the worker picks it);
  - `furniture: ["lamp", "bollard"]` (the POI layer draws benches and bins);
  - `roads: { markings }`;
  - `groundTint` as given (false while AR runs);
  - `parcels`: true for `oldtown` and `warmworld` alone (below);
  - `denseTown` and `roads.pavements` as `detail.cityGround` says
    (`../city-detail.ts`), none without it;
  - `shore: true` only with `water`: the paint gives its shore up to the exact
    water near the camera;
  - `builtUpGround`: true for `painted`, `oldtown` and `warmworld` (below);
  - `lookBuildOf(scheme)`: `colours`, and with the time-of-day blend `looks`;
  - `inventedRoofs` as given;
  - `nightStreets` asks for each road vertex's glow at night (`roads.glow`).
  - `tagSoftening` replaces the scheme's own strength in `colours`, only in a
    scheme that softens mapped colours at all, so it never reaches another.
- `hasOpenCountry(scheme)`, `hasParcels(scheme)`: whether a look's unmapped ground is
  green, and whether its meadows have tones. `city-near.ts` maps the grass by the same
  two answers, so blades stand on the colour they have.
- No error modes of its own: an unknown scheme is refused by the worker
  before it gets here, and `buildCity` validates the rest.

## Invariants & assumptions

- **Field parcels in the two old town looks only.** The library cuts farmland into toned parcels and
  tones meadows by default; the deployed demo keeps its plain class tint
  until the painted look ships whole, with the parcels and its own default
  (`../ground-mode.ts.md`). The `oldtown` and `warmworld` schemes are trials that a link opts
  into, and patches of green and ochre are part of it, so it has them.
- **Town ground in `painted`, `oldtown` and `warmworld` only.** Their neutral is a meadow
  green, so unmapped ground between close buildings is painted as homes; every other
  scheme's neutral is a grey and its raster stays as it was.
- Pure: the same choices give equal options, so the worker's build key
  (`city-builder.ts`) describes what is built.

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

`city-options.test.ts`: parcels in the two old town looks alone, a field and a
meadow built with the default's options painting only plain class bytes, town
ground asked for by the painted and the two old town schemes alone, the
softening strength reaching the warm world only, and the pass's other choices
carried through.
