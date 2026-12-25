# pin-editor.ts

## Purpose

What a hand does to the figures: it takes one, drags, sizes and turns it, lets it look at somebody, tilts its head, pins it or removes a pin. It turns each of these into one step of the scene.

## Public API

- `createPinEditor(options) -> PinEditor`. The director makes it and passes most of it on as `director.hand`.
- `tap`, `grab`, `drag`, `drop`, `pinch`, `size`, `pinched`, `cancel` - what `room-touch.ts` asks for.
- `tilt(knob)`, `tilted()`, `knob()` - the pad.
- `pinHere()`, `ask("look" | "tilt" | null)`, `lookAt(actorId | null)`, `remove()` - at the pin.
- `goTo(dot)` - a dot on the strip. `letGo()` - nobody is at hand.
- `paused()`, `moved()`, `went(step, how)` - the director says what happened: a pause by hand, a play head that moved, an undo or redo.
- `badge() -> { text, at } | null` - size and turn while two fingers are down.
- `isHeld()` - fingers in the room move or size a figure now.
- `frame()` - every frame, before the figures are drawn.
- Two fingers that go back to where they began take back what they changed; let go there, they make no pin.
- None throws. What has no figure or no time does nothing; `grab` and `pinch` say so with `false`.

## Invariants & assumptions

- **What a hand still changes is only shown** (`ScenePlayer.preview`). The scene changes once, when the hand lets go: one step to undo and one write. A page that is hidden, an undo, a play or the end of AR drops what was not let go.
- A change that comes to nothing writes nothing.
- What nobody would see (`looksLike`) is not shown anew: a finger never rests, and the whole way is made for each change. It is compared with what is shown, so that many small steps add up.
- **It is written over the same way as a kept take**, so the two are in one order and the last one holds both. A write that fails is told like any other, and tried again.
- Whether a change alters a pin, makes one, or becomes the base of the actor is up to the document.
- The play head goes to the exact moment of the pin that was made, so that it is found again.
- A figure is taken from every state in which the next take waits. The takes open, and a picked take is let go.
- Pausing within 0.3 s of a pin goes to the pin. Pausing in the open takes takes the figure that is on, when it is the only one.
- A dragged figure keeps its feet as far from the finger as they were, so that it does not jump, and is placed anew in every frame, because the phone moves too.
- After a drag the words say when no surface was seen where the finger was last, for the figure then keeps its height, and when the finger pointed too far away. Then it stays where it was last near enough.
- While it is asked whom to look at, a tap answers that and nothing else.
- **Behind an open sheet figures are not moved**: a finger beside the sheet would change what it does not show. A tap on another figure turns the sheet to that one and plays its takes.
- The undo and redo of a setting take its character and say what changed ("Undone: the voice of the King."); the play head stays.

## Example

```ts
onRoom(room, director.hand);
director.hand.ask("tilt");
```

## Tests

- `pin-editor.test.ts` - through the director on the scene's real files, with a fake phone: dragging and what is written, a write that fails, what drops a change, a phone that moves, undo and redo, pauses, who may be touched when, look, tilt, size, remove, and a Keep that lands or fails after a pin was set.
