# `world-start.ts`

## Purpose

The page's first picture while the globe still loads (`?world`): sky, horizon
and a round Earth in the colour of the land, from the camera's own place and in
the light of the hour. Before it the canvas was black for up to ten seconds.

## Public API

- `createWorldStart(renderer) -> WorldStart`: one quad with its own small
  program; no download.
  - `draw(camera, target, distanceM, { land, horizon, skyLight })`: draws on the
    canvas as `camera` sees it, whose target lies on the ground, from
    `distanceM` away along its line of sight (a link's camera stands farther out
    than the controls allow at first). The colours are linear, in the scene's
    units.
  - `dispose()`: frees the program and the quad.
- `startViewAt(offset) -> { up, heightM }`: the camera over the round Earth, for
  an offset from a point on the ground whose up is y.
- `START_WAY_GLSL`: the way to the ground, as the shader has it.
- `WORLD_START`: the Earth's radius, the haze and the sky's height.

No function throws.

## Invariants & assumptions

- **The globe fades in over it**, so the horizon stands where the globe's does,
  the lens is the one the globe takes at that distance (`handedOver`), and the
  land has the colour lit, level ground has beside the city
  ([`ground-base.ts`](./ground-base.ts.md), `litNeutral`).
- It knows no sea and no hills: a place in the sea shows land until the globe
  comes.
- The way to the ground is `c / (b + sqrt(b² - c))` and not the plain
  `b - sqrt(b² - c)`: from a street the plain form loses the height in a 32-bit
  float.
- The renderer's own tone mapping and output colour space apply, as to the
  city's frame.

## Examples

```ts
const start = createWorldStart(renderer);
start.draw(camera, controls.target, 1800, { land, horizon, skyLight });
start.dispose(); // once the globe is drawn
```

## Tests

- `world-start.test.ts`: the shader's own way to the ground, run in 32-bit
  floats from 2 m to 1,000 km, over the horizon and beside the Earth; the height
  over the round Earth; the canvas as the target, the view and the colours it
  draws with, and that its program is freed.
- `world-trial.test.ts`: it is there from the first frame until the globe.
- How it looks needs a browser.

No test data required.
