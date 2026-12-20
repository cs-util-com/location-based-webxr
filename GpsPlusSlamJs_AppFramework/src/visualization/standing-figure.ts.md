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
- `update(frame)`: one frame. Every place and direction is in the coordinates
  of `object`'s parent, also `sun`. `object` may be moved but not turned or
  scaled: do that with its parent.
  - `viewer`: where the camera is. `camera.position` is right only when camera
    and figure have the same parent; in an AR scene they have not (see the
    example), and the figure would show its edge.
  - `dtS`: seconds since the last frame. Without it the figure turns at once.
  - `offset`: a hop or a step. The round shadow follows `x` and `z` only.
  - `lean`: tilts the body axis, as its direction on the ground times the angle.
  - `roll`: sway in the picture's own plane. `stretch`: breathing, squash.
  - `rest`: 0 turns about the feet; 1 lifts or lowers the figure until the
    lowest point of its outline is on the ground.
  - `sun`: direction to the sun, needed only with `castsShadow`.
- `setPose(index, mirrored?)`, `setOpacity(figure, shadow?)`, `dispose()`.
- `front`, `back` (null when no pose has one): the two meshes, for taps. Test
  these and skip one whose `visible` is false: a raycast on `object` also hits
  the round shadow, and three's raycast hits meshes that are not shown.
- `yaw`: where the front looks on the ground plane, 0 = +z, towards +x.
- `topM`: the highest point above the feet in the present posture.
- `casterVersion`: grows when the cast shadow has to be drawn anew.

Errors: `createStandingFigure` throws a `RangeError` that names the option for
no pose, a texture without an image size, differing proportions, an empty
outline, a size or rate that is not finite and positive, and a share outside
0 to 1. `setPose` throws for an index outside the list. A per-frame value never
throws: a number that is not finite counts as left out, an opacity as 1, a
`dtS` as no time passed.

## Invariants & assumptions

- **Textures belong to the caller.** They are never changed or disposed, so
  many figures can share one. Mirroring is a negative scale.
- **Front and back are one geometry** with opposite sides drawn, so the
  outline does not jump when the viewer walks round.
- **The turn faces the viewer as far as the axis allows**, also while it
  leans. A viewer on the axis, or at no finite place, leaves it as it is. The
  first viewer beside the axis is faced at once.
  With lean and positive `rest`, turning changes the lift and the lift changes
  the direction to the viewer. The target uses up to four trial lifts, then
  bisects the height interval if needed, to 0.01 mm. Easing applies once per
  frame. Near a strongly leaning axis more than one turn can face the viewer:
  a small step there can switch between them, which `turnRate` softens.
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
  raise it. The numbers are given out over all figures, so a figure that takes
  another's place never brings the same one. The figure cannot see its parent
  move: the app adds that to its key.
- **Every change of `sun`, `stretch`, `roll` or `lean` raises it**, however small.
  Hold the sun's direction between steps (0.05 degrees is the shadow's own
  threshold): one computed anew each frame costs a shadow map each frame.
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
parent.add(figure.object); // the scene, or the group that holds the AR world
// each frame
const eye = camera.getWorldPosition(new THREE.Vector3());
const viewer = parent.worldToLocal(eye).toArray();
figure.update({ viewer, dtS });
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

Here the figure's parent is not turned against the light's. Where it is, `sun`
for `figure.update` is the same direction in the parent's axes.

With several figures `casterGeneration` is all their versions joined.

## Tests

- `standing-figure.test.ts`: the turn (axis, lost viewer, lift, infinite
  time step, half steps, short way round), shared textures, the same column
  from both sides, pose swap, fade, `topM`, the round shadow, the cast shadow and its version, each refusal.
- `standing-figure.property.test.ts`: from any side and at any lean the front
  faces the viewer and the foot stays; upright `yaw` is the viewer's heading;
  at `rest` 1 the outline touches the ground, for the picture and the caster.
