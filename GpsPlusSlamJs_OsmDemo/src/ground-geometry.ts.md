# `ground-geometry.ts`: the ground's mesh from the height grid

## Purpose

Builds and updates the mesh of the ground: one vertex on every post of the
height field, for a grid with one spacing and for one with a coarse ring around
a fine middle.

## Public API

- `groundGeometryFor(field, previous?): THREE.BufferGeometry`
  - Without a field, or with one that has no data, flat ground over
    `TERRAIN_EXTENT_M` at `TERRAIN_SPACING_M`.
  - `previous` is written into and returned while the number of posts stays.
    When it changes, `previous` is disposed and a new geometry returned, so the
    caller always assigns the result.
  - Attributes `position` and `normal`, a 32-bit index, and a bounding sphere.
    No `uv`: the ground's shaders read the world position.

## Invariants & assumptions

- **The mesh lies in its own x/y plane**, x to the east, y to the north, height
  over the field's datum in z. The caller rotates it by -90 degrees around x and
  puts it at the field's centre.
- **Rows run from the north**, as in three's `PlaneGeometry`, while the grid's
  rows run from the south.
- **Every square is split from its south-west to its north-east corner**, as
  `PlaneGeometry` does and as `heightAt` assumes. Otherwise roads and plates
  sink under the ground wherever it twists.
- **The normals equal `computeVertexNormals`**, the edge included. They are
  read from the neighbouring posts of the grid and not from the triangles of the
  mesh. A mesh cut into pieces would therefore need no seam treatment.
- **The bounding sphere is set with the heights.** three computes it only once,
  and a stale one hides slopes from the camera and from a click.
- **The heights must be finite.** The library fills gaps before it hands out a
  field.

## Examples

```ts
ground.geometry = groundGeometryFor(field, ground.geometry);
```

## Tests

- `ground-geometry.test.ts`: vertices, triangles and normals against the field
  and three's own functions, a click far out, the sphere, reuse and disposal of
  the buffers, flat ground.
- `heightfield.plane.test.ts`: `heightAt` agrees with the drawn triangle
  everywhere, for both spacings.
