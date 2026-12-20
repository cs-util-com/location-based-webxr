# voice-sound.ts

## Purpose

Where the voice stands, how it sounds from there, and the ears that hear it.

## Public API

- `placeOf(pose) -> { position, facing }` - `facing` is level and one metre long.
- `listenerOf(pose) -> { position, forward, up }`, `moveListener(context, pose)` - call every frame.
- `playVoice(context, sound, place) -> { loudness(), stop() } | null` - `null` when the recording is silent.

## Invariants & assumptions

- A speaker holds the phone in front of the face, so the voice faces where the camera looks. For a phone held flat the direction its top points to takes over.
- `VOICE` holds the cone and the distance falloff. They are first guesses, to be judged by ear on a phone. The cone changes loudness only, not tone.
- Every recording is raised to the same peak, since it is made without automatic gain.

## Example

```ts
const voice = playVoice(context, sound, placeOf(poseWhenPressed));
moveListener(context, poseNow);
voice?.stop();
```

## Tests

- `voice-sound.test.ts` - place and direction for tilted and turned phones, left and right, the loop, the equal loudness, silence.
