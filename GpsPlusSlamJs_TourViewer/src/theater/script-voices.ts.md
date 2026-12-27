# script-voices.ts

## Purpose

Which take says which line of the script, from when to when. The player of a run, the lengths a run waits for and the new times of the others all ask here, so that they mean the same recording.

## Public API

- `TakeOfLines` - a take as far as its lines go: its clip, its actor, and `lines?`.
- `LineVoice` - `take`, `fromS` and `toS` in seconds of the recording, `atS` and `lengthS` in seconds of the scene.
- `voicesOf(takes)` - a map from the id of a line to its voice.
- `secondsByLine(voices)` - only the lengths, as `createRun` takes them for `voiceS`.
- None throws.

## Invariants & assumptions

- A line has one voice. Of two takes that say it the one that begins later in the scene is it, and within a take the later one.
- A line reaches only as far as its take plays it. Less than 0.1 s of it is no voice: the line counts as not recorded.
- The caller decides which takes count. Takes that are replaced or in the bin must not be among them.
- A take without lines says none, whatever is heard in it.

## Example

```ts
const voices = voicesOf(keptTakes(scene));
createRun({ parts, actorId, voiceS: secondsByLine(voices) });
```

## Tests

- `script-voices.test.ts` - rests inside a line, a take that was cut, two recordings of one line, a take without lines.
