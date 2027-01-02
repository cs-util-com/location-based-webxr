# `three/season-look.ts`

## Purpose

Shows a day of the year on a drawn city, its woods and the land around it. One
patch per material and shared uniforms: no draw call, no triangle and no texture
more, and another day is a few numbers.

## Public API

- `createSeasonLook(patchWith) -> SeasonLook`. `patchWith(material, patch, key)`
  chains a patch onto what a material already has; an app passes the app
  framework's `chainShaderPatch`, on which this package does not depend.
  - `setDay(day)`: a `SeasonDay`: `state` from `seasonAt`, `townSnow` from
    `townSnowFrom`, `frost` from `frostAt`, `melted` (how far the sun has cleared
    the frost it falls on). Undefined shows none, as at first.
  - `setPlace({ lat, lng, datumM })`: the scene's origin and the height of its
    y = 0 over the sea.
  - `setEye(position)`: the camera in the scene, before each frame.
  - `applyToGround(material)`: once, before a land-use tint is put on it.
  - `applyTo(root)`: patches the lit materials under `root` that are new; cheap
    enough for every frame.
  - `onTile(event)`: a tile set's `load-model` listener for the land around.
  - `matchGlobe(matrix)`: the globe's space to the scene's.
  - `setEnabled(on)`: off in AR.
- `seasonNoiseOffset(lat, lng)`: metres east and north inside one period.
- `SeasonPatcher`, `SeasonDay`, `SeasonLook`.

An anchor that is missing in a shader throws an `Error` that names it, when the
material is first compiled.

## Invariants and assumptions

- A material is patched once and keeps its patch; off means uniforms of 0.
- What an object is comes from its `userData`: `cityLayer` (`buildings`, `roads`),
  `treePart`, `treeVariant`. Transparent and unlit materials and trunks stay as
  they are.
- Conifers are never given autumn colours; a tree whose kind nobody mapped counts
  as a leaf tree.
- The land around the city takes the city's climate and loses the look between 60
  and 180 km away.

## Example

```ts
const look = createSeasonLook(chainShaderPatch);
look.applyToGround(groundMaterial);
look.setPlace({ lat: 46.6, lng: 8.6, datumM: 1440 });
look.setDay({ state: seasonAt(day), townSnow: 0, frost: 0, melted: 0 });
// Before each frame:
look.setEye(camera.position);
look.applyTo(scene);
```

## Tests

`season-look.test.ts`: the anchors in three's Standard and Lambert shaders and in
the far woods', one patch per material, what stays untouched, leaf trees against
conifers, off and on, the noise's place.
