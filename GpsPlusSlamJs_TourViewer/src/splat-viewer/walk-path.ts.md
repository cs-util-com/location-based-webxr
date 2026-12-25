# walk-path.ts

## Purpose

The camera's way along a saved file's walked line: where it stands at a metre
of the walk, which way it looks and how fast the walk goes there.

## Public API

- `walkPath(line) -> WalkPath | null` - null when the line leads nowhere: no
  point, or two pieces that claim the same metres (the reader checks each
  piece on its own only). A page treats that as a damaged line.
- `poseAt(path, atM) -> { position, yaw, pitch }` - radians, `yaw` about y from
  -z, positive to the left, as three.js turns a camera in the order `YXZ`. A
  metre in no piece gives the nearest end.
- `paceAt(path, atM)` - m/s, 1.2 on a straight line, slower where the view
  turns, never below 0.35.
- `nearestMetre(path, position, atM)` - the recorded metre nearest to a place
  off the walk. Another part of the walk counts only once it is 1 m nearer than
  the part around `atM`: where a walk passes a place twice, it would change with
  every step.
- `turnBetween(from, to)` - the turn between two angles, the short way round.
- `Span`, `WalkPath`, `PathPose`.

## Invariants & assumptions

- **Nothing is averaged across a gap** between two pieces: nobody knows how
  the walk went on there.
- **There is no roll.** The horizon is level whatever the phone did.
- **The recorded height and look are kept**, only averaged. A person who held
  the phone down walks looking down; dragging looks elsewhere.
- **`SMOOTHING_M` = 0.8 is the one number for how smooth it is**: the standard
  deviation of the weights, so a view is mostly the average of the metre
  either side. Tried on a made-up walk with a point per 1.1 m, a sway of 6 cm
  and looks that scatter by 5 degrees, and on a sharp corner of 90 degrees:
  - 0.4: sway 3.3 cm, the scatter turns the view by up to 15 degrees a
    second, the corner is cut by 22 cm;
  - 0.8: 2.3 cm, 9 degrees a second, 44 cm;
  - 1.5: 0.7 cm, 4 degrees a second, 82 cm.
  - So up to about 1.5 it is a matter of taste; more cuts a corner by a metre,
    which can lead through a wall. No real walk was tried.
- The window shrinks towards both ends of a piece, so the ends stay where they
  were recorded.
- **Where several photos share a metre the last one counts**, also at the end of
  a piece: a person who turned on the spot there looks where they looked last.
- A look that is nearly straight up or down has no direction of the compass:
  the one before it is kept.
- Nothing is computed ahead: a pose costs 21 look-ups, and a file that claims
  a walk of a million kilometres costs no more.

## Example

```ts
const path = walkPath(manifest.line ?? []);
if (path !== null) {
  const { position, yaw, pitch } = poseAt(path, 12.5);
  camera.position.set(...position);
  camera.rotation.set(pitch, yaw, 0, "YXZ");
}
```

## Tests

`walk-path.test.ts`: each direction, places between points, a gap, sway, a
phone held down, one photo, a turn on the spot at the end, lines that lead nowhere, how far a corner is cut
(red below about 0.5 and above about 1.3 for `SMOOTHING_M`), the pace.
`walk-path.property.test.ts`: for any line a finite pose inside the box of its
piece, and no leap between two near places.
