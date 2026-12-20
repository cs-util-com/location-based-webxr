# standing-figure.ts

## Purpose

A flat picture of a person or animal that stands in the scene. It turns about
its body axis towards the viewer and shows its back from behind. Poses,
posture, fade and shadows are here; loading and painting pictures is the
caller's. The Tour Viewer's characters stand on it, and an app outside this
repository can use the same figure.

## Public API

`createStandingFigure(options)` returns a `StandingFigure`.

- Options (`StandingFigureOptions`):
  - `poses`: at least one `FigurePose` (`front`, `back?`, `outline?`), all with
    the same proportions, to 1 % (a picture exported at two sizes differs by a
    rounded pixel). `back` is the same cut-out seen from behind: column for
    column the place of `front`, so a photo taken from behind goes in
    mirrored.
  - `heightM`: height of the whole picture, its empty rim included.
  - `foot`: where the feet are, in shares of the picture from its bottom left
    (default bottom centre). This point is the figure's origin.
  - `alphaTest` (default 0.3), `turnRate` (per second; absent: at once),
    `roundShadow` (`widthM`, `depthM`, `opacity`, default 1) and
    `castsShadow` (default false).
- `update(frame)`: one frame. Every place is in the coordinates of `object`'s
  parent, and `object` may be moved but not turned or scaled.
  - `viewer`: where the camera is.
  - `dtS`: seconds since the last frame. Without it the figure turns at once.
  - `offset`: a hop or a step. The round shadow follows `x` and `z` only.
  - `lean`: tilts the body axis, as its direction on the ground times the angle.
  - `roll`: sway in the picture's own plane. `stretch`: breathing, squash.
  - `rest`: 0 turns about the feet; 1 lifts or lowers the figure until the
    lowest point of its outline is on the ground.
  - `sun`: direction to the sun, needed only with `castsShadow`.
- `setPose(index, mirrored?)`, `setOpacity(figure, shadow?)`, `dispose()`.
- `front`, `back` (null when no pose has one): the two meshes, for taps.
- `yaw`: where the front looks on the ground plane, 0 = +z, towards +x.
- `topM`: the highest point above the feet in the present posture.
- `casterVersion`: grows when the cast shadow has to be drawn anew.

Errors: `createStandingFigure` throws a `RangeError` that names the option for
no pose, a texture without an image size, differing proportions, an empty
outline, a size or rate that is not finite and positive, and a share outside
0 to 1. `setPose` throws for an index outside the list. A per-frame value never
throws: a number that is not finite counts as left out, an opacity as 1.

## Invariants & assumptions

- **Textures belong to the caller.** They are never changed or disposed, so
  many figures can share one. Mirroring is a negative scale.
- **Front and back are one geometry** with opposite sides drawn, so the
  outline does not jump when the viewer walks round.
- **The turn faces the viewer as far as the axis allows**, also while it
  leans. A viewer on the axis, or at no finite place, leaves it as it is. The
  first viewer beside the axis is faced at once.
- **The cut fades along**: `alphaTest` is scaled with the opacity, or soft edges
  would vanish first.
- **Without an outline the picture's four corners count** for `rest` and `topM`.
- **The round shadow's picture is made once for all figures** and never
  disposed. It lies 0.015 m above the ground.
- **The caster is a second, unseen picture** that faces the sun, not the viewer.
  It is drawn from both sides, because three culls the side that faces the
  light. It is hidden at opacity 0, without `sun` and with the sun at or below
  the horizon, and it is never hit by a raycast. A half faded figure still
  casts its whole shadow.
- **`casterVersion` stays while only the viewer moves.** A hidden caster does not
  raise it.
- `dispose` frees geometries and materials. The caller takes `object` out of
  the scene.

## Examples

```ts
const figure = createStandingFigure({
  poses: [{ front, back }],
  heightM: 1.8,
  turnRate: 4,
  roundShadow: { widthM: 1, depthM: 0.5 },
});
scene.add(figure.object);
// each frame
figure.update({ viewer: camera.position.toArray(), dtS });
```

A cast shadow needs three more parts, none of which the figure makes: shadows
switched on, a light that follows the sun, and a ground that shows the shadow.

```ts
enableSunShadows(renderer); // sun-shadow.ts, before the first frame
const shadow = createSunShadow({ light });
scene.add(light, light.target);
scene.add(createShadowPlane(8, shadowOpacity(SUN_SHADOW.transmittance)));
const figure = createStandingFigure({ poses, heightM: 1.8, castsShadow: true });
// each frame
figure.update({ viewer, sun, dtS });
if (sun[1] > 0) {
  shadow.update({
    sunDir: sun, // unit length
    centre,
    halfWidthM: 8,
    casterGeneration: `figures-${figure.casterVersion}`,
    casterOffsetM: 0,
  });
}
```

With several figures `casterGeneration` is all their versions joined.

## Tests

- `standing-figure.test.ts`: the turn (axis, lost viewer, half steps, short way
  round), shared textures, the same column from both sides, pose swap, fade,
  `topM`, the round shadow, the cast shadow and its version, each refusal.
- `standing-figure.property.test.ts`: from any side and at any lean the front
  faces the viewer and the foot stays; upright `yaw` is the viewer's heading;
  at `rest` 1 the outline touches the ground, for the picture and the caster.
