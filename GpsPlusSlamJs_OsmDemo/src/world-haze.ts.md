# `world-haze.ts`

## Purpose

The globe's haze on the demo's materials for one frame, while the globe draws
around the city (`?world`, a trial). Uniforms only, so nothing compiles.

## Public API

- `takeGlobeHaze(rig, sky, strength, exposureRatio) -> () => void`: gives the
  demo's haze the globe's sky, the extinction at the camera's height times
  `strength`, and no veil and no rim of its own. The returned function puts
  every value back. Does not throw.

## Invariants & assumptions

- Whole at every distance: the globe beside the city has the whole haze as
  soon as it is drawn, so a share would show as an edge.
- The haze shader adds the veil's colour whatever the veil's flag says, so the
  colour is set to zero too.
- `exposureRatio` is the globe's exposure over the city's: the haze is light of
  its own and must come out as bright on both sides, unlike the ground, whose
  colours carry the difference themselves (`ground-base.ts`).

## Examples

```ts
const back = takeGlobeHaze(view.atmosphere, sky, strength, far / near);
renderer.render(scene, camera);
back();
```

## Tests

`world-haze.test.ts`: the veil's colour out and back, the same brightness with
two unequal exposures, the globe's sky and its whole strength.

No test data required.
