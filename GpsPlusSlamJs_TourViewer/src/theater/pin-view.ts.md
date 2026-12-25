# pin-view.ts

## Purpose

Whose figure is at hand, what the dock says about it, and the few things to do at a pin.

## Public API

- `canTouch(state) -> boolean` - whether a figure may be touched: nothing is recorded, counted, written or waits for a decision.
- `selectedOf(state) -> string | null` - the actor whose figure is at hand.
- `sheetOf(state) -> string | null` - the actor whose sheet is open.
- `hintOf(state, actorId, headS, isPlaying) -> string` - the words of the dock; empty while it plays and while the bubble asks something.
- `bubbleView(state, headS, isPlaying) -> BubbleView | null` - what grows out of the play head:
  - `free` - there is no pin yet: "Pin here";
  - `pin` - look at, tilt head, remove;
  - `look` - whom to look at;
  - `tilt` - the pad.
- `nameOf(scene, actorId)`, `OPEN` (the states in which the takes are open).
- None throws.

## Invariants & assumptions

- With an open sheet there is no bubble: pins are set in the still scene, and the sheet plays it.
- **Nobody is at hand but while the takes are open.** `selectedId` of the state may still name one; every reader asks `selectedOf`.
- An actor without a take in the scene has no figure and cannot be at hand.
- Before its first take a figure is not on. Then nothing is offered, and the words say so.

## Example

```ts
const bubble = bubbleView(
  store.getState(),
  director.headS(),
  director.isPlaying(),
);
```

## Tests

- `page-view.test.ts` - the words and what is offered at each moment, and in which states nobody is at hand.
- `pin-editor.test.ts` - through the whole flow.
