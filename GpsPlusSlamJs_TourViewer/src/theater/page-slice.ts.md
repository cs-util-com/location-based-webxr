# page-slice.ts

## Purpose

What the theater page knows beside the scene and its flow: whether a scene is open, what runs now, what the person has to be told, and which takes can be played.

## Public API

- `pageReducer`, `pageActions`, `PageRootState` (`{ theater, page }`).
- `Deletes` - what can be deleted for good: `bin` (takes that are not in the scene), `lost` (recordings that cannot be read), `scene`.
- `TakeStatus` - what came of reading a take:
  - `reading` - not known yet;
  - `ready` - it can be seen and heard;
  - `mute` - it can be seen, its voice cannot be decoded;
  - `voiceless` - the recorder never gave a sound;
  - `missing` - its files are gone or cannot be read, although the scene names it.

## Invariants & assumptions

- `reason` and `said` belong to the last step and go when the next one begins. `isCutOff` tells a `reason` that ended a take or its count (`cutOff`) from any other (`warned`): only the first says anything of the take that waits.
- `silent` names the takes for a part of which the microphone gave silence. It is not on the disk.
- `onFloor` names the first take of a small figure under which no surface was seen. Later ones are not said.
- `lengths` says of each take that was read how long it could be in the scene: its recording without a silent end (`take-media.ts`). It is not known before.
- `stopped` names the last take that a tap on Stop ended: only of that one a silent end is left out.
- `trouble`, that something is not on the disk, stays until all of it is written.
- One thing runs at a time (`busy`). Whoever starts one ends it, on every path.
- `mayBeCleared` is told once and then forgotten.
- Another scene forgets the takes of the last one, not what the phone can do.
- `asking` is the question whether to delete something. It stays over the steps in between, such as saving the file, until it is answered or another scene is opened. A new question forgets what the last step said.
- `unusable` names the takes whose files are there and cannot be read. Folders in which nobody ever spoke are not among them.
- `waiting` holds the takes a page left behind that were not offered yet. The one that is offered is the draft of the scene.

## Example

```ts
dispatch(pageActions.begun("zip"));
dispatch(pageActions.ended({ said: "Saved." }));
```

## Tests

- Through its users: `theater-director.test.ts`, `page-view.test.ts` and `theater-page.test.ts`.
