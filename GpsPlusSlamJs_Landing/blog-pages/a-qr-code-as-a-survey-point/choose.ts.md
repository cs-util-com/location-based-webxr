# `choose.ts`

**Purpose:** finds the scene that belongs to the text on the screen.

## Public API

- `sceneAt(steps, line)`: the scene of the last step whose upper edge is above
  `line` (pixels from the top of the window). The first step counts always;
  without steps it is `"lost"`.
- `isScene(name)`: whether a `data-scene` value names a scene.

## Invariants & assumptions

- `steps` are in the order of the text.

## Example

`sceneAt([{ scene: "lost", top: -200 }, { scene: "look", top: 300 }], 500)` is
`"look"`.

## Tests

`choose.test.ts`, which also checks the markers in `figures/`.
