# figure-hand.ts

## Purpose

The fingers on the picture of the room: the gestures that every AR page shares (`src/ar-edit/`), on the figures of a scene. It finds whom a finger means, draws the controls around the figure at hand, and hands what comes of it to `pin-editor.ts`.

## Public API

- `createFigureHand(options) -> FigureHand`
  - `object` - the controls, to be put on the stage.
  - `listen(room) -> stop` - hears the fingers on `room`, which covers the overlay.
  - `frame()` - every frame, before the figures are drawn; `draw()` - after that.
  - `cancel()` - takes back what a hand still changes; the fingers that are down mean nothing any more.
  - `tag() -> { text, at } | null` - the name of the figure at hand, or the value that changes, and where that stands, px.
- `SETTLE_MS` - a tap that comes sooner after a change was meant for what stood there before.
- None throws. `options.pictures` is asked once, when the first figure is taken.

## Invariants & assumptions

- **First a figure is taken, then the fingers may be anywhere**: one moves it, two pinch, twist or lift it. On the ground lies a ring whose knob turns and whose dots size it, beside the figure a handle that lifts it. What each finger does, and after how many pixels, is up to `ar-gesture.ts`, with its own defaults.
- **A touch on somebody is answered**, but for two that are only written into the log: one that comes within `SETTLE_MS` of another question, and a drag or pinch behind an open sheet.
  - A tap, also a slow one, a drag or two fingers on a figure that is not at hand take it. They change nothing yet: the first drag shows what the next one will move.
  - Where no figure may be touched the words say what comes first (`waitWords`).
  - A drag or a pinch beside everybody says that a figure is to be tapped first.
  - Each touch is written into the log once, with whom it met or why it was not taken.
- The value that changes is shown while the hand is down and made when it lets go, as one pin and one step to undo. A figure that plays is stopped first.
- **Only a hand sets how high a figure is, and it may be any height** within 8 m of where it stood, up and down. One finger moves the figure on its own level, two or the handle lift it. No surface counts: what looks like a sofa to the phone may be the air beside it, and a figure that is held up by it could not be put right. The label says by how much the height changes ("+0.32 m").
- What the strip is asked for while a hand is down takes back what it changes: it was meant for the moment and the figure before.
- A finger finds a figure as large as it is drawn, also one of the play's own.
- A figure that is not in the picture is moved too: up on the glass is where the person looks. One that stands about as high as the phone is moved in the same way, since its level is seen from the side there.
- Behind an open sheet only a tap counts; it turns the sheet to that character.
- Nothing is drawn while the scene plays, or while it is asked whom to look at or how to tilt the head.

## Example

```ts
const room = createFigureHand({
  ...{ state, dispatch, player, stage, pins, log },
  pictures: drawControlPictures,
});
stage.content.add(room.object);
const stop = room.listen(document.querySelector(".room"));
```

## Tests

- `figure-hand.test.ts` - through the director with a fake phone: what each touch is told, several who stand in one another, names, lifting and lowering, a figure behind the person, and a log without places.
- `pin-editor.test.ts` - what becomes of a drag, a pinch and a twist in the scene.
- `playwright-tests/theater-room.spec.js` - with real touches, camera and hit tests of the page.
