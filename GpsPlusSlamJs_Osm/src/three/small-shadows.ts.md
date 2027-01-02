# `small-shadows.ts`

## Purpose

The shadows of what is small and comes in great numbers (trees, woods, lamps, benches, bins):
drawn into the sun's near shadow map, each time that map is drawn, and at no cost in between.

## Public API

- `setShadowSource(object, source)`: has `object` throw small shadows while it is in the scene
  and visible. The library registers its trees, woods and street furniture itself; a page adds
  what it draws on its own.
- `ShadowSource = (square, take) => void`: gives every caster the object has in `square`.
  - `square`: `halfWidthM` and `texelM` of the map, and `holds(x, z)` in the object's own frame.
  - `take(shape, matrices, index)`: a geometry, placed by the 4 x 4 matrix number `index` of
    `matrices` in the object's own frame. It is copied at once.
- `instancesAsShadows(mesh, coarsestM) -> ShadowSource`: every instance of a mesh whose
  instances stand still, in maps up to `coarsestM` wide to each side.
- `createSmallShadows(light) -> SmallShadows`, for the directional light with the near map:
  - `object`: add it to the scene, in the world's frame.
  - `pack(root)`: takes the casters of all visible objects under `root` for the map as the
    light is placed now. World matrices must be up to date.
  - `show(on)`: whether the casters are in the scene. On while the map waits to be drawn.
  - `packed`: casters, triangles and draws of the last `pack`.
  - `dispose()`: frees the instances, never the shapes.

Nothing throws.

## Invariants & assumptions

- **Not the drawn meshes' `castShadow`.** They hold the whole city's trees, or the furniture
  close to the eye. The first would put every tree into both maps; the second changes with each
  step, and the map is drawn again only after 30 m.
- **Nothing in the picture.** A caster mesh has no copies except while the map of its own light
  is drawn (`onBeforeShadow`), so the far map, another light's map and the picture have none.
- **One draw for each shape.** Buffers double when they are full; a shape that no object gives
  any more is let go, for it may belong to a city that is gone.
- **The square lies along the sun** as the map does. A caster may be 10 m wide beside its foot.
  Along the sun it counts up to two half widths away from the middle: the shadow of a tree that
  is farther off under a low sun is missed.
- Objects turn about the vertical only.
- **Real shadows, not painted ones.** A copy of each model laid flat on the ground is sharper
  close by, but it costs its draws in every frame, darkens what lies in shadow already, and
  ends at the first wall, step or slope.

## Cost

With a near map of 120 m to each side, on a server CPU with a software renderer:

- a park with many trees and benches: 1,865 casters, 70,000 triangles, 18 draws;
- a wood: 448 casters, 29,000 triangles, 10 draws;
- to pack either takes about 1 ms.

All of it only in a frame that draws the near map: after 30 m of way, a step of the sun, or new
trees. A frame in between has no draw and no triangle more. Phone unmeasured.

## Example

```ts
const small = createSmallShadows(sun);
scene.add(small.object);
// in a frame, after the sun's near map was placed
if (sun.shadow.needsUpdate) small.pack(content);
small.show(sun.shadow.needsUpdate);
```

## Tests

`small-shadows.test.ts`: one map only, the world's frame, hidden objects, growth, freed
buffers, and what trees, woods and furniture give. `small-shadows.property.test.ts`: the square
for any sun and place.
