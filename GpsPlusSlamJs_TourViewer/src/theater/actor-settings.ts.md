# actor-settings.ts

## Purpose

The scene document keeps the settings of an actor as plain numbers and switches, and knows nothing of what they mean. This module turns them into the settings the player and the page work with, and back.

## Public API

- `actorOf(scene, actorId | null) -> actor | undefined`.
- `voiceOf(actor | undefined) -> VoiceSettings` - how its voice is changed; unchanged without any.
- `storedVoice(voice) -> Settings | null` - as the scene keeps it, for `settingsSet`; `null` for the voice as it was recorded.
- `movementOf(actor | undefined) -> MovementSettings`, `storedMovement(movement) -> Settings | null` - the same for how its movement is corrected; `null` for the usual one.
- `withUsableSettings(scene, leftOut) -> TheaterScene` - for a scene from a file: a value beyond its range is left out, and `leftOut(where)` hears of it.
- None throws.

## Invariants & assumptions

- A setting that changes nothing is not stored: the scene is the file it was before.
- What the document cannot read at all is left out by `parseTheaterScene` already, which says so in the same words.

## Example

```ts
const scene = withUsableSettings(parseTheaterScene(json, note), note);
const voice = withPitch(voiceOf(actorOf(scene, "king")), 4);
dispatch(
  settingsSet({ actorId: "king", of: "voice", settings: storedVoice(voice) }),
);
```

## Tests

- `actor-settings.test.ts` - every ready voice is read back as it was stored, the unchanged one and the usual movement leave no trace, and a value beyond its range costs only itself.
