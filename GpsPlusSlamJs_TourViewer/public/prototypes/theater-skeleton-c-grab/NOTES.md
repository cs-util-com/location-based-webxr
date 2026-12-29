# Theater: a paper puppet you pull at

The figure lies on a table like a paper puppet, with a brass pin where it bends.
There is no stick figure and no list of questions: the figure itself is the tool.

## How it goes

- **Pull** the head, an arm or a leg. It swings around its pin, and swings back when let go. A pin in the wrong place is seen at once.
- **Drag a pin** to move it. A magnifier shows the spot beside the finger, and the part sways about the new place.
- **Tap a pin.** A red ring shows where the part ends, to be dragged onto the hand, the foot or the top of the head. An arm can be taped to the body.
- **An arm the guess is not sure of is taped already.** Tap the tape, "Let it swing".
- **"Let it walk"** stands the figure up on a stage. It walks, talks and looks round. A tap puts it back.
- "Copy" on the stage gives the marks as JSON. They are kept for each character on this device.

## Gestures needed

- **A good guess: 1**, the tap on "Let it walk". One or two pulls before it are play, not work.
- **One wrong pin: 3.** Pull and see it, drag the pin, let it walk.
- **An arm that must stay: 3.** Tap the pin, tap the tape, let it walk.
- **Everything wrong: up to 16.** A drag for each of the five pins, a tap and a drag for each of the five ends, and the walk.

## Files

- `grab.js`: which part a finger is on, how far it turns, what a moved pin changes. Pure, tested in `grab.test.js`.
- `view.js`: the figure on the table with a shadow under each part, and on the stage.
- `picker.js`: the choice of a figure.
- `main.js`: pins, bubble, magnifier, the finger.

## Choices worth knowing

- **Moving a leg's pin moves the place where the legs part** along by half, so both legs are cut anew.
- **How far a part goes**, provisional, two figures looked at:
  - Arms were tried at 1.3 and at 0.55 radians. Chosen: 0.55. At 1.3 the body shows large torn pieces, at 0.55 still small ones. The walk needs only 0.17.
  - Legs 0.6, and half of that for a robe, whose hem tears at the side beyond.
- **A drag from a pin always moves the pin,** without a wait. A pin takes the finger within 24 px.
- **While a pin moves, a rough figure is built** (300 px, 80 rows), and the finer one (800 px, 120 rows) 0.9 s after the last touch.

## Weak spots

- Someone who never pulls does not find out that a part is wrong before the walk.
- On a low screen the two leg pins of a narrow figure are 11 px apart. The nearer one is taken, and the first may have to be moved away.
- Elbows and knees cannot be marked: they follow from the two ends.
- A figure of one piece, such as a ghost, still gets five pins.
- An arm in front of the body shows ragged filling when it is pulled far, although it looks fine in the walk.
- **The page stutters while a pin is dragged,** as the figure is built again and again: single stops of 0.08 to 0.18 s on a desktop, 0.24 to 0.49 s with the processor slowed four times. After the last touch the finer build stops the page once, up to 0.26 s, or 1.1 s slowed. Two pictures measured, no phone.
