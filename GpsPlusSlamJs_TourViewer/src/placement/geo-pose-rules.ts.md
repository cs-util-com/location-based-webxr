# geo-pose-rules.ts

## Purpose

The pure rules of a tour geo pose that the 3D editor and the phone's AR
edits share: where it faces, a turn about up, a lift, and a bearing in
[0, 360). Poses are the tour's: latitude, longitude, an ellipsoidal
altitude, and a heading or a rotation in the north-up-east frame. It sits
beside the placement rows, outside `editor3d/`, and imports no `three`,
so a phone module may use it (the import fences keep top-level modules
out of `editor3d/`).

## Public API

- `norm360(deg)`: the framework's `normalizeBearingDeg`, [0, 360); an
  in-range value comes back exactly.
- `headingOfGeo(geo)`: degrees clockwise from north in [0, 360): a
  heading-only pose's heading; a rotation's
  bearing of its x axis (the format's heading, `deriveVerticalHeading`'s
  convention), read by the framework's `nueBearingDeg`; 0 when that axis
  is vertical (its shadow on the ground shorter than 1e-6).
- `turnedGeo(geo, deg)`: turned `deg` clockwise seen from above. A
  heading-only pose stays heading-only; a rotation is premultiplied by the
  turn about up (the rotation of `-deg` about up, the format's sense) and
  keeps the heading the format derives beside it (none for a tilted
  pose). RangeError for a turn that is not finite.
- `liftedGeo(geo, m)`: `m` up (down when negative). RangeError for a lift
  that is not finite.

## Invariants & assumptions

- No `three`: the turn's quaternion product is written out, and the
  result normalised (a zero quaternion becomes the identity, as three's
  `normalize` does). Its sign follows the product, as three's did, so a
  saved rotation does not flip sign under a move of the rules.
- A heading near vertical: the bearing of an x axis whose ground shadow
  is shorter than 1e-6 is noise and reads 0; the 3D editor's former rule
  cut at 1e-9. No tour pose lies between the two in practice, and
  `pose-edits.property.test.ts` (near-vertical poses) stays green.
- `../editor3d/pose-edits.ts` re-exports the pose rules. `norm360` is not
  taken from here by `../editor3d/gizmo-maths.ts`: that module knows no
  geographic pose, so it wraps the framework's function itself.

## Examples

```ts
turnedGeo({ ...geo, headingDeg: 350 }, 15).headingDeg; // 5
headingOfGeo({ ...geo, rotation: [0, -Math.SQRT1_2, 0, Math.SQRT1_2] }); // 90
liftedGeo(geo, 0.1).alt; // geo.alt + 0.1
```

## Tests

`geo-pose-rules.test.ts`: `norm360`'s range and exactness; headings of
heading-only, upright and vertical poses; a turn keeps the pose's shape
and a stored heading exactly; a tilted pose gets no heading; refusals of
a turn and a lift that are not finite; and two differential properties
against three's own maths: the heading of any unit rotation (x axis not
near vertical) within 1e-7 degrees, and the turn of any unit rotation by
-720 to 720 degrees component for component within 1e-12. The 3D view's
`../editor3d/pose-edits.test.ts`, `pose-edits.property.test.ts` and
`gizmo-maths.test.ts` cover the same rules for the 3D view.
