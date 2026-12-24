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
  - `ready()` - wakes the sound, and resolves when the kept takes are read, as far as they can be.
  - `cue(headS) -> seconds` - lets those who play along with a take begin at `headS`, and gives the seconds until that is heard, at most 1; 0 when nobody plays along.
  - `frame(frame, surfaceY)` - every frame of AR. `surfaceY` is how high the person's own figure would stand.
- None throws. A take that cannot be read is told through `onStatus`.

## Invariants & assumptions

- The sound's clock leads and the figures follow it (`scene-sound.ts`).
- A play that was asked for before something else does not begin afterwards.
- A call or a locked screen stops the phone's sound. It is asked to go on when AR begins, when something is played, before a count and at the cue. Nothing waits for its answer, which may never come.
- **A take whose files are gone is left out and the others play.** Its status is `missing`.
- While a take is counted down the others stand where they are at the play head, silent. They play from there when it begins, each voice at its figure.
- **A take begins at the second that is heard.** `cue` says how long the sound needs to come out; the recorder waits for it. Without that every voice would lie as much too late against those it answers.
- The voices that play along come out of the loudspeaker while the microphone listens. What of them gets into the take is up to the browser's echo cancellation or to headphones.
- During the count the person's figure stands where it would if the take began in this frame. While the take runs it is not shown: the person is it.
- A take that waits for its decision is seen also outside of its time, standing as at its start or end, so that there is something to look at.

## Example

```ts
stage.content.add(player.object);
player.sync();
player.play();
```

## Tests

- `scene-player.test.ts` - how long a take waits for the others, up to the longest wait, and for nobody.
- `theater-director.test.ts` - through the whole flow: during the count, a second take while the first one plays, also after the phone's sound was stopped, in review, a missing take beside others, play and pause, leaving AR.
