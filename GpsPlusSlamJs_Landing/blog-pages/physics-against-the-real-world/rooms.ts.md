# `rooms.ts`

**Purpose:** builds the scenes one after the other, with pauses in between.

## Public API

- `buildRooms(onReady, onLost): Promise<void>`. `onReady` is called once the
  renderer exists and before the first scene, so that the canvases have a size.
  `onLost` is called when the drawing context is taken away. **Rejects** when
  there is no WebGL2 or a figure lacks a part its scene needs.

## Invariants & assumptions

- A scene is built only where the text has its figure. The wiki can leave one
  out without breaking the others.
- The recorded walk is made once and shared by two scenes.

## Example

```ts
await buildRooms(showCanvases, showStills);
```

## Tests

`figures.test.ts`: every scene has its place in the HTML.
