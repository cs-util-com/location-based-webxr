# `land-use-tint.ts`

## Purpose

Controls the land-use tint on the
demo's lit ground material: which build's tint is applied, whether it shows,
and what colour the material carries without one. `building-view.ts` owns
one instance.

## Public API

- `landUseTint(material, {wanted?, appearance?, anisotropy?, natural?}) -> LandUseTint`
  - `setTint(tint | undefined)` - the latest full build's `GroundTint`;
    replaces and frees the previous one, a no-op for the same object.
  - `setWanted(on)` - the "land-use colours" layer switch (`tint`).
  - `setAppearance(plain | slope | ramp | painted | natural)` - the ramp hides
    the tint; `natural` draws the same tint with the ground that the option
    `natural` gives, in its colours and without the looks.
  - `setGroundColour(0xrrggbb)` - the scheme's ground; `RangeError` otherwise.
  - `expectGround(0xrrggbb)` - the ground the coming city will bring, shown
    until the first `setGroundColour`; `RangeError` otherwise.
  - `neutral()` - the ground's colour without any land use, packed sRGB: the
    applied tint's own neutral, or the last `setGroundColour`, before it the
    expected ground.
  - `showing()` - whether the tint is drawn now.
  - `dispose()` - frees the tint, leaves the ground colour.

## Invariants & assumptions

- Drawn exactly when a tint is applied AND wanted AND the appearance is not
  `ramp` (owner Q6: on in the plain and slope grounds, off in the ramp ones).
- The material is white exactly while a tint is applied (the patch multiplies
  by the tint's neutral, so a ground colour there would square it); otherwise
  it carries the last `setGroundColour`. Off under a tint (`groundOn` 0) is
  the neutral everywhere, which is the plain ground: the old e2e luma and
  chroma gates measure today's ground with the switch off.
- **Before the first city the ground is in that city's colour**, so neither the
  city's square nor the globe's land (which takes `neutral()`) changes colour
  when the city comes. With the tint switched off or under the ramp the
  expected ground does not count: they keep the material's own grey until then.
- Hiding is a uniform write, no rebuild; a new tint per full build reuses the
  cached program (same cache key).

## Examples

```ts
const control = landUseTint(groundMaterial, { anisotropy: 8 });
control.setTint(mesh.groundTint); // per full build
control.setWanted(layers.tint); // the switch
control.setAppearance("ramp"); // hidden
```

## Tests

- `land-use-tint.test.ts` - default on with a white material, the switch and
  the ramp, shown under the painted ground,
  the first build with the switch off, replacement frees the old
  texture and patches once, the same tint is a no-op, the ground colour in
  both states, bad colours, dispose, the neutral with and without a tint, the expected ground in every
  appearance, with the switch off, and replaced by the city's.
- `land-use-tint.property.test.ts` - any sequence of the four inputs keeps
  both invariants above.

## The shore: `setShore()`

`setShore({ fromM, toM } | undefined)` - where the water's shore is drawn as
land, because the exact water lies over it (`open-water.ts`). Kept and handed to
every later tint; a tint without a shore ignores it. Tested by "is kept for every
later paint, and given back".

## The time-of-day blend: `setLookWeights()`

`setLookWeights(weights | undefined)` hands the weights to a tint baked in
several looks (`lookPalettes`), now or when it arrives, and keeps the tint's
neutral (its fade target) on the current ground colour; the material colour
stays white while such a tint is applied. A tint without looks is left alone.
Tests: `land-use-tint.test.ts`, "landUseTint with looks".
