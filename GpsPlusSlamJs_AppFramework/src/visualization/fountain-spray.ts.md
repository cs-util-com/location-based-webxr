# fountain-spray.ts

## Purpose

The jets of fountains as one `THREE.Points`: 160 drops per jet that fly up from
its foot and fall back in a parabola.

## Public API

- `new FountainSpray({ fromM, toM })` - the jets fade out between these
  distances from the camera. `RangeError` unless `0 <= fromM < toM`.
  - `object` - add it to the scene; hidden while there are no jets.
  - `setJets(jets)` - each `{ x, y, z, heightM }` with y up, metres. Replaces all
    of them. `RangeError` for one that is not finite or not over 0 m high, and
    then the old ones stay.
  - `setTime(seconds)` - the clock. The same time gives the same picture.
  - `dispose()`.
- `sprayDropAt(heightM, phase, reach, t)` - where a drop is: the shader's twin.
- `DROPS_PER_JET`.

## Invariants & assumptions

- **Nothing is uploaded per frame**: the place of a drop follows from the time
  in the vertex shader. Stopping the clock stops the jets in the air.
- A flight takes as long as gravity needs for the height, so a high jet looks
  slow and a low one quick.
- Lit like any surface (`MeshStandardMaterial`): grey at night, and the
  atmosphere's haze can patch it.
- A drop under a pixel gets paler, not smaller. Drops write no depth.
- The bounds are those of the flight, not of the drops' feet.
- World y is up. The parent may be moved, not tilted or scaled.

## Example

```ts
const spray = new FountainSpray({ fromM: 250, toM: 400 });
scene.add(spray.object);
spray.setJets([{ x: 0, y: 1, z: 0, heightM: 3 }]);
spray.setTime(clock.elapsedTime);
```

## Tests

`fountain-spray.test.ts` - the flight and its time, one object for all jets, the
bounds, refused jets, the patch on three's own shader.
