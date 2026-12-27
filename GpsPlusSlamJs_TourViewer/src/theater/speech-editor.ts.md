# speech-editor.ts

## Purpose

Changes when each voice of the play speaks, by hand: what a finger still pulls is only shown, and becomes one step of the scene, saved and heard at once, when it lets go.

## Public API

- `createSpeechEditor({ state, dispatch, step, player, changed, begins, log }) -> SpeechEditor`
  - `play() -> { takes, lanes }` - the play as it is seen now, with what a finger tries. The same object until something of it changes.
  - `grab(spot, only = false) -> SpeechId[] | null` - a finger takes hold. With `only` nobody but the same actor moves along. Gives the speeches that would move along, none for a crop; `null` where nothing may be changed.
  - `pull(byS, nearS) -> { isNatural, isStopped, stop } | null` - counted from where the finger took hold, and from the stored play. `null`: it holds nothing any more.
  - `drop()` - makes, stores and plays it. `letBe()` - it never was.
  - `listen(spot)` - plays from 2 s before that place on.
  - `meant()` - lets go of the take at hand.
  - `tidy()` - shows the play with its long pauses short, and plays from 2 s before the first of them. `keepTidy()` makes and stores that as one step; what plays goes on. `leaveTidy()` - it never was; what plays stops, for it is not the play any more, and the person is back at the second at which they were before the preview.
  - `follow()` - gives the player what is shown of that. The host calls it after each change of the state.
  - `went(step, before)` - a step was undone or done again: plays what a move, a crop or tidying up changed.
  - `onReplay(heard)` - hears of every place that is played.
- `begins()` is called before anything of this: whatever else a hand is doing is over.
- None throws.

## Invariants & assumptions

- **Nothing is changed but in the states that allow it** (`canEditSpeeches` in `page-view.ts`): the scene player shows any action it is given, and does not ask. It is looked at again with each step of the finger and when it lets go. If something else has begun, nothing is made and nothing plays. An undo by the other hand lets go of what is held.
- **Whether tidied pauses are shown is in the store** (`page.isTidying`), so whatever leads elsewhere ends it (`page-slice.ts`). While they are, no speech is taken hold of.
- One object for each step of the finger is what the player shows, and the same one is dispatched at the end: what is made is what was seen.
- The play head and the figures go along with the end that is pulled.
- **After every change it plays**, also when nothing came of a pull. A scene that plays keeps its old sound, so it is begun anew each time.
- While a take is at hand the dock offers no undo: taking hold of a speech lets go of it.
- The history does not say which speech a step was about; `changedSpot` finds it in the lanes before and after.
- An undo is not offered while a take waits for its decision (`theater-session-slice.ts`).

## Example

```ts
if (editor.grab({ takeId, index: 1 })) {
  editor.pull(-0.4, 0.1);
  editor.drop();
}
```

## Tests

- `speech-editor.test.ts` - a pull that is shown, made, stopped, of one character alone, called off and of no use, crops, undo, tidied pauses that are shown, kept, left and given up, and each state that forbids a change.
- `theater-speeches.test.ts` - in the real page, down to the file.
