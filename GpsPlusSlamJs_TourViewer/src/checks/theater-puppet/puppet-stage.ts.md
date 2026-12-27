# puppet-stage.ts

## Purpose

What is seen in the room: the theater's figure, the net of the mesh, dots where nothing is known.

## Public API

- `createPuppetStage(character, colours, pixelRatio) -> PuppetStage`: `object`, `showRoom(triangles, room)`, `showNet(isShown)`, `frame(state, dt, viewer)`, `showHand(hand)`, `jump()`. Takes a moment: the figure is painted.

## Invariants & assumptions

- The net's lines are drawn in a shader, 1.2 CSS pixels wide: a GL line is one device pixel. The debug skins of the framework's `OcclusionMesh` have one strength everywhere, so they are not used.
- The mesh hides what is behind it, drawn a bit behind itself so that the figure on it does not sink in.
- The shadow is the theater figure's own. The framework's shadow receiver needs a light and a solid body; the figure is a flat picture.
- Dots are asked for only when the figure is over another place or the room changed.

## Tests

`playwright-tests/theater-puppet.spec.js` runs it. How it looks was judged by eye.
