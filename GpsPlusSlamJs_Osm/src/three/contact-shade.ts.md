# `contact-shade.ts`

## Purpose

Darker lanes, courtyards, wall feet and inner corners, with a little damp and dirt where walls
meet the ground. One texture read in every lit surface and no pass over the screen.

## Public API

- `createContactShade({ chain, dirt? }) -> ContactShade`. `chain` puts a shader patch on a
  material after those it has: the app framework's `chainShaderPatch`, handed in because this
  package does not depend on the framework. `dirt` 0 to 1, default 1; `RangeError` otherwise.
  - `applyTo(root)`: patches the materials under `root` that are new: standard and Lambert
    ones that are neither transparent nor water. Cheap enough for every frame.
  - `follow({ renderer, target, ground, city }) -> boolean`: before each frame; draws the
    picture from above (`town-plan.ts`) when it is due.
  - `setEnabled(on)`: one uniform. Off, a surface has the colour it has without the patch. An
    app switches it off in AR: the real street has its own shade.
  - `dispose()`: frees the picture. The patched materials belong to the caller.

```ts
const shade = createContactShade({ chain: chainShaderPatch });
// each frame
shade.applyTo(city);
shade.applyTo(ground);
shade.follow({ renderer, target: controls.target, ground, city });
renderer.render(scene, camera);
```

## Invariants & assumptions

- A house is a mesh whose `userData.cityLayer` is `"buildings"` (`city-objects.ts`).
- The patch works on the light that has fallen, after `<aomap_fragment>`, so it needs nothing
  of the other patches and they need nothing of it. Lamps and windows keep their light.
- It adds one texture and no varying. Programs: as many as before, each a little longer.
- **Whole up to about 310 m from the middle of the picture,** then it fades out.
- The dirt is invented: seeded by the place, so it is the same at every visit and across the
  border of two cells. Low walls have hardly any.
- The far forest (a shader of its own) takes no shade.

## Tests

`contact-shade.test.ts`, on the shader text of the installed three.js: which materials are
patched and how often, one read after the light, the switch, the range of `dirt`.
