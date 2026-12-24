# scene-player.ts

## Purpose

What is seen and heard of a scene in AR: the figures of its takes at the play head, their voices, and the person's own figure during the count.

## Public API

- `createScenePlayer(options) -> ScenePlayer`
  - `object` - to be put on the stage.
  - `enter()`, `leave()` - AR begins and ends. `leave()` is silent and holds no take.
  - `sync()` - holds the takes the scene has now.
  - `play()` - from the play head, or from the start when it is at the end, as soon as the takes are read.
  - `pause()`, `seek(s)`, `headS()`, `isPlaying()`.
  - `frame(frame)` - every frame of AR.
- None throws. A take that cannot be read is told through `onStatus`.

## Invariants & assumptions

- The sound's clock leads and the figures follow it (`scene-sound.ts`).
- A play that was asked for before something else does not begin afterwards.
- **A take whose files are gone is left out and the others play.** Its status is `missing`.
- While a take is recorded nobody else is on the stage, and no voice plays into its microphone.
- During the count the figure stands where it would if the take began in this frame.
- A take that waits for its decision is seen also outside of its time, standing as at its start or end, so that there is something to look at.

## Example

```ts
stage.content.add(player.object);
player.sync();
player.play();
```

## Tests

- `theater-director.test.ts` - through the whole flow: during the count, in review, a missing take beside others, play and pause, leaving AR.
