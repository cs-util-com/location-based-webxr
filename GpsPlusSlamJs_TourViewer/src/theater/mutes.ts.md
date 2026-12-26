# mutes.ts

## Purpose

Who is heard. A mute is a matter of listening: it is part of the page's state in the store and never of the scene, of an undo or of the exported file.

## Public API

- `isMuted(state, actorId) -> boolean` - its voice is silent; its figure and its mouth move all the same.
- `mutePress(state, actorId) -> action` - what a tap on its mute button does, to be dispatched.
- None throws.

## Invariants & assumptions

- **An open sheet has its own list** (`inSheetIds` of `page-slice.ts`: who is heard). It begins with the character of the sheet alone, also when that one was muted before. A button that is tapped meanwhile changes this list only, so that closing the sheet, in whatever way, leaves everybody as before it was opened.
- Whether a sheet is open says `sheetOf` (`pin-view.ts`). Where an undo has taken the last take of its character away, the sheet is not seen and the mutes from outside of it count.
- Mutes outside of a sheet stay when AR ends and are forgotten with the page or when another scene is opened.
- A take that waits for its decision is heard in spite of a mute (`scene-player.ts`): nobody can decide about a take they do not hear.

## Example

```ts
dispatch(mutePress(getState(), "king"));
const isSilent = isMuted(getState(), "king");
```

## Tests

- `mutes.test.ts` - a button, a sheet that is opened, closed and turned to another character, letting others in, another scene. That it is silent: `scene-player.test.ts`.
