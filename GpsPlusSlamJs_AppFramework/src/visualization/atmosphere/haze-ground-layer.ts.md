# haze-ground-layer.ts

## Purpose

A low layer of haze over the ground beyond an edge, as an option of the
distance haze (`atmosphere-haze.ts`, `groundLayer`). A drawn city ends
somewhere; a haze that begins there hides the end. It takes more of the haze's
colour in the same direction, so it meets the sky, or draws a look of the app's
own.

## Public API

- `createHazeGroundLayer(map, look?) -> HazeGroundLayer`: a layer that is off until
  `setAir`. `map`'s red channel is the metres beyond the edge, 0 inside, over a
  square of the layer's frame; first row the smallest z. The caller filters it
  linearly, clamps it and disposes it.
  - `setAir({ densityPerM, heightM, softM })`: extinction at the ground (0 is
    off), the height over which it thins by e, and how far beyond the edge it is
    whole. `RangeError` unless finite, the density from 0, the lengths above 0.
  - `setSquare({ x, z }, halfM)`: where the map lies. `RangeError` unless
    finite and the half width above 0.
  - `uniforms`: `atmLayerFrom` is the matrix from the scene's world to the
    layer's frame (x east, y up from the ground at the origin, z south), the
    identity at first.
  - `look`: a `HazeGroundLayerLook` (`name`, `glsl`, `uniforms`) is drawn in place
    of the layer: its `atmLayerLook(surface, eye, dir, way, land)` returns the
    surface with the look over it, and the air's haze goes over both. The GLSL is
    the app's; one that is wrong fails when the material compiles.
- `hazeGroundLayerDepth(view, air) -> number`: the optical depth before a
  point, the twin of the GLSL `atmLayerDepth`; 0 inside the edge. `RangeError`
  for an air that `setAir` refuses, and for a view that is not finite, has a way
  below 0 or an `up` outside -1 to 1.
- `HAZE_GROUND_LAYER_GLSL`: the declarations, for the haze and for a material
  that reads the same map (`atmLayerBeyond(at)`).

## Invariants and assumptions

- **Only the way beyond the edge counts.** Its length is the distance to the
  edge over the level part of the view, which is exact for a view that runs
  straight out and an upper limit otherwise; the way to the eye cuts it. An eye
  outside that looks at a point inside sees no layer.
- Beyond the map the distance to its square is added to the map's border value.
- The frame is flat; a point's height gets the Earth's curve back
  (`d^2 / 2R`), so the haze stays on the ground 30 km out.
- **Water:** a material that defines the macro `ATM_HAZE_LAND` (1 on land, 0 on
  water, an expression in scope at the end of `main`) takes the layer on its
  land only. Without it the layer lies over all of the material.
- Two scenes in one frame need a layer each (`atmLayerFrom`) on the same map.

## Example

```ts
const groundLayer = createHazeGroundLayer(distanceMap);
groundLayer.setSquare({ x: 0, z: 0 }, 6000);
groundLayer.setAir({ densityPerM: 1 / 600, heightM: 80, softM: 300 });
const haze = new AtmosphereHaze({ visibilityKm: 45, groundLayer });
```

## Tests

`haze-ground-layer.test.ts`: 0 inside and no step at the edge, also straight
down; the closed form against a sum of small steps; thinner on a hill; compiled
in only when given, under its own program key, with and without `alongView`; a look
before the air, under a key of its own; the refusals. `haze-ground-layer.property.test.ts`: for any view, finite, 0 inside,
never above the ground's density times the way, and never thinner further out.
