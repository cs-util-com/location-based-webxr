# `render-distance.ts`

## Purpose

How far the 3D view draws, as one number a debug control can turn — the
arithmetic behind the r541 reporter's _"wie viel weiter man rendern könnte"_.

> **⚠️ [RETRACTED 2026-08-21] This module used to describe TWO coupled distances,
> and the shipped control moves only one.** Milestones Q9 and Q10 were merged on
> the reasoning that a far plane past the ground plane shows the void beyond it
> (finding R2-9), so the ground had to widen with the camera. Two owner decisions
> replaced that; see below. `terrainExtentM` was removed from the return type,
> and the property test that scaled it went with it.

## Public API

- `renderDistanceFor(multiplier: number): { farPlaneM }` — the far plane a
  multiplier implies. `1` returns today's shipped value exactly.
- `MAX_RENDER_MULTIPLIER = 10` — the ceiling the control offers.

## Why the ground plane does not follow (owner decisions, 2026-08-21)

- **Seeing empty scene past the ground's edge is acceptable.** That was the
  entire objection to a far-plane-only control, and it was cosmetic.
- **Seeing _invented_ terrain is not** — and that is what widening the plane
  actually produces. `surfaceHeight` clamps its sample index per axis, so the
  edge profile extrudes outward as
  stripes that read as relief and are fabricated. That is finding R2-9 in its
  real form, and `moveGroundTo` names it.

The ground reaches as far as measured heights do: 5568 m with the far ground
(`worker/outer-heights.ts`), 2400 m where that could not be had. So
`BuildingView.setFarPlane` moves the camera and the fog, and nothing else.

**Do not "finish the wiring" by moving the ground plane.** That is the failure
this section exists to prevent.

## Invariants & assumptions

- **Inert at `1`.** `renderDistanceFor(1)` must return today's values exactly.
  This is still an invariant of the FUNCTION even though the page no longer boots
  at 1 — it is what makes the dial's bottom stop mean "the baseline", and what
  `far-field.test.ts` pins its ground-extent assertion against.
  - ⚠️ **DEC-Y24 ("an instrument, not a new default") IS SUPERSEDED by DEC-K2,
    2026-08-22.** The page boots at `DEFAULT_RENDER_MULTIPLIER = 2` — draw
    4800 m, haze 3168 m — because a field session tested that value on a phone
    and asked for it. The far ground (5568 m) covers it. Where only the near
    heights (2400 m) could be had, the view draws past the ground's edge, and
    the 2026-08-21 decision that empty scene there is acceptable permits it.
  - **Two constants were raised with it**, because they were derived from the
    1x baseline and would otherwise have capped the shipped app rather than a
    debug session: `MAX_CAMERA_DISTANCE_M` 1200 → 2400 (half the boot far
    plane, for the tilt) and `url-state`'s `MAX_DISTANCE_M` 2400 → 4800.
- **Every invalid multiplier collapses to `1`** — `NaN`, both infinities, zero,
  negatives, and anything below 1. This number reaches the camera's `far`, where
  a `NaN` renders nothing and raises no error; the field report would read "the
  3D view is empty", which is indistinguishable from several unrelated causes.
- **The ceiling is about draw cost and legibility, NOT memory**: the ground's
  mesh follows the height grid and does not grow with the view distance.
- **10× survived a measurement that looked fatal.** A spike found the
  **cold-start** loaded radius is 1048–2346 m with a best case of ~5 km, which
  says a 24 km far plane can only draw empty space. True of a fresh session and
  false of the system: `DemoPipeline.loaded` is never evicted, so a session that
  has been walked around holds far more city.

## What this module deliberately does not do

- It does not touch `FAR_PLANE_M`. That constant is still the 1x baseline, and
  `far-field.test.ts` pins it against `TERRAIN_EXTENT_M`.
- **It DOES now ship a default, and this bullet used to deny it.** The text here
  read "It ships no new default. The multiplier that turns out to be affordable
  is a measurement the owner takes with the control, and only then a separate
  change." That separate change is DEC-K2 (2026-08-22): the measurement was
  taken on a phone, the answer was 2x, and `DEFAULT_RENDER_MULTIPLIER` is it.
  The page boots there.
  - Where the ground ends at 2400 m (no far ground at this place) its edge is
    nearer than the distance haze, which starts at 3168 m at 2x. The haze over
    the ground's rim hides it while a veil is on.
- **It does not know about the fog**, deliberately. The fog moves with the far
  plane — it must, or the control is a no-op — but that coupling lives in
  `BuildingView.setFarPlane` as a single ratio, not as a second number here.
  `ar-scene-environment.ts` records why: two constants with a test asserting they
  are equal is a test that cannot fail.

## Examples

```ts
// The arithmetic lives at the CALL SITE, not in BuildingView: render-distance.ts
// reads FAR_PLANE_M from building-view.ts, so importing it back would be a cycle.
buildingView.setFarPlane(renderDistanceFor(4).farPlaneM);
```

## Tests

- `render-distance.test.ts` — inertness at 1×, scaling, the clamp,
  invalid-input collapse, and finiteness/positivity for every input.
- `scene-3d.spec.js`, "the render-distance dial moves the camera AND the fog,
  boots at 2x, and is still inert at 1x" — the wiring, asserted through a readout painted from the
  camera and the fog rather than from the slider. It cannot be a unit test:
  `BuildingView` constructs a `WebGLRenderer`.
- `far-field.test.ts`: the 1x baseline against `TERRAIN_EXTENT_M`, and that the
  far ground reaches the far plane at the default distance.
