# `world-globe.ts`

## Purpose

The globe around the demo's city, for the trial `?world`: the Globe package's
view, relief, air and clouds on the demo's own renderer, with the demo's scene
drawn into the same frame and a hole in the globe's terrain where the demo's
ground lies. Heavy; only [`world-trial.ts`](./world-trial.ts.md) gets it, once
the globe is wanted.

## Public API

- `createWorldGlobe(options): WorldGlobe`: `parts` of the demo's view
  (`WorldParts`), the place (`anchor`), the demo's instant (`sunMs`, so both
  suns agree) and whether the pointer is coarse (the globe's quality).
- `WorldGlobe`: `frame(distanceM, shown)`, `ready()` (the terrain under the place is
  there and at rest), `farthestM()` (the whole Earth fits), `credits`, `note`,
  `dispose()`.

## Invariants & assumptions

- **One renderer, two passes, one frame.** The globe's scene and the demo's
  are drawn into the same buffer one after the other. The demo's scene keeps
  its own frame and gets a camera of its own with the globe camera's pose and
  projection, so nothing of it is moved or built again.
- The demo's renderer comes back as it was after each frame and after
  `dispose()`; the view's own `renderer.dispose()` is held off
  (`spare-dispose.ts`), as the renderer is the demo's.
- **The hole** is four clipping planes shared by every globe tile's material
  and moved in place, so a change compiles no shader. It closes when the near
  ground is hidden, missing or beyond 100 km.
- **The wall** hangs 120 m from the ground's edge and covers the steps
  between both grounds. The ground reads its outer heights at zoom 12 with
  the switch (`OUTER_DEM_ZOOM_BESIDE_GLOBE`), which makes those steps smaller
  in steep country.
- **The clouds** must not cover the city: the ground and every shadow-casting
  mesh stand in the clouds' depth as copies that share their geometry.
  Instanced trees cannot, so below 2000 m over the sea the near scene is
  drawn after the clouds instead (`world-hand-over.ts`).
- **Unseen frames draw both orders in turn**, so the shaders of the second
  one are built while the globe loads. Built later, they stood as one frame of
  0.8 to 3 s (a PC, an integrated GPU) in the middle of the zoom-out.
- **The air**: the demo's skies are hidden and its fog is out of reach while
  the globe draws, so there is one sky. Its materials take the globe's haze,
  blended in between 2 and 4 km, as uniforms.
- The ambient occlusion is not drawn while the globe draws.
- A failure while building frees what was built and throws.

## Examples

```ts
const globe = createWorldGlobe({ parts, anchor, sunMs, coarsePointer });
globe.frame(camera.position.distanceTo(controls.target), false);
if (globe.ready()) showIt();
globe.dispose();
```

## Tests

- It needs a GPU: `playwright-tests/scene-frame.spec.js` ("one world to the
  whole Earth") draws it in a browser, to the whole Earth and back. Its
  numbers are in `world-hand-over.test.ts`, its life in
  `world-trial.test.ts`.

Test data: the suite's fixture answers the tiles (`playwright-tests/fixtures.js`).
