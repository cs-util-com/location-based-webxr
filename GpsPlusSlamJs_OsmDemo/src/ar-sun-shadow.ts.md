# ar-sun-shadow.ts

## Purpose

OsmDemo's pieces of the AR sun shadow prototype:

- the `?sunShadow` switch;
- which objects cast;
- the test pole;
- the shadow-receiving plane.

The light, the rig and the map policy are the framework's
(`visualization/sun-shadow`, `visualization/sun-shadow-rig`), and so is the
frame-time ring the session reads (`utils/frame-times`, moved there from
this file on 2026-10-03 for the globe frame recorder). The AR wiring
lives in `ar-mode.ts`.

## Public API

- `sunShadowEnabled(search)`: ON only for `1`, `on` or `true` (any case,
  trimmed). Absent, empty or any other value is OFF. That is the opposite
  default to `?autoElevation`, on purpose.
- `shadowCheckEnabled(search)`: the same rule for `?shadowCheck`, the
  desktop shadow compile check (`BuildingView.enableShadowCheck`). Each switch reads only its own parameter.
- `AR_SHADOW_CASTER`, `markArShadowCaster(object)`: the userData tag of an
  object that casts. It is set where the object is BUILT: ground POI pins
  (`mesh-layers.ts`), quest beacon meshes (`quest-beacon.ts`) and the pole.
- `AR_SHADOW_PLANE_LAYER`: the shadow plane's `cityLayer` tag. The flags
  are written by `city-shadows.ts` (its layer table: tagged meshes cast in
  the `ar` mode only, the plane receives in every mode).
- `SHADOW_POLE`, `createShadowPole()`: the 1.5 m × 5 cm test caster, standing
  on its base, tagged.
- `createShadowPlane(halfWidthM, opacity)`: the framework receiver from
  `visualization/shadow-receiver`, a `ShadowMaterial` square that
  draws only the shadow. It never casts, has no fog, does not write depth,
  and has a negative polygon offset against the coplanar ground layers. It
  carries the `cityLayer` tag `AR_SHADOW_PLANE_LAYER`.
  `RangeError` for a bad size or opacity.

## Invariants & assumptions

- **Casting is decided at build time, never re-derived.** A roof-hosted pin,
  a tree, an X-ray shell or a cell is simply never tagged, so no later rule
  can make it cast. Their real counterparts already cast the real shadows.
- **The plane is the only receiver.** In AR everything else is either the
  camera image or an overlay.

## Example

```ts
if (sunShadowEnabled(location.search)) {
  const pole = createShadowPole();
  const plane = createShadowPlane(SUN_SHADOW.halfWidthM, shadowOpacity(0.3));
  view.setArShadowCasting(true); // the city shadows' table writes the flags
}
```

## Tests

`ar-sun-shadow.test.ts` covers:

- the switch's values, and the compile check's switch kept apart from it;
- tagged-only casting and turning it off;
- the pole's shape and tag;
- the city layer tag on the framework plane.

The frame-time ring's tests moved with it to the framework's
`utils/frame-times.test.ts`.
