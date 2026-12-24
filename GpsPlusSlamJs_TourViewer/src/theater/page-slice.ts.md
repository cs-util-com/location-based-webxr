# page-slice.ts

## Purpose

What the theater page knows beside the scene and its flow: whether a scene is open, what runs now, what the person has to be told, and which takes can be played.

## Public API

- `pageReducer`, `pageActions`, `PageRootState` (`{ theater, page }`).
- `TakeStatus` - what came of reading a take:
  - `reading` - not known yet;
  - `ready` - it can be seen and heard;
  - `mute` - it can be seen, its voice cannot be decoded;
  - `voiceless` - the recorder never gave a sound;
  - `missing` - its files are gone or cannot be read, although the scene names it.

## Invariants & assumptions

- `reason` and `said` belong to the last step and go when the next one begins. `trouble`, that something is not on the disk, stays until all of it is written.
- One thing runs at a time (`busy`). Whoever starts one ends it, on every path.
- `mayBeCleared` is told once and then forgotten.
- Another scene forgets the takes of the last one, not what the phone can do.
- `waiting` holds the takes a page left behind that were not offered yet. The one that is offered is the draft of the scene.

## Example

```ts
dispatch(pageActions.begun("zip"));
dispatch(pageActions.ended({ said: "Saved." }));
```

## Tests

- Through its users: `theater-director.test.ts`, `page-view.test.ts` and `theater-page.test.ts`.
