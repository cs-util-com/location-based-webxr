# `scenes.ts`

**Purpose:** the sixteen scenes: what the map shows for each step of the text.

## Public API

- `SCENE_NAMES`, `sceneOf(name): Scene`: camera, walk, readings, visible layers
  and the line under the map.
- `Facts`: what that line can speak about.
- `LAYERS`, `RING`, `ODD`, `LABEL_AT`, `CODE_LABEL_AT`, `STRAY_START`,
  `STRAY_AT`, `FEW`, `FEW_AT`: fixed parts of the scenes.

## Invariants & assumptions

- **All readings are made up.** The page says so on its first screen.
- A new scene needs an entry here and a figure with its name in `figures/`.
- A scene without `start` starts where its route does.

## Example

```ts
const { box, say } = sceneOf("walk");
```

## Tests

`story.test.ts` plays every scene; `text.test.ts` compares the names with the
figures.
