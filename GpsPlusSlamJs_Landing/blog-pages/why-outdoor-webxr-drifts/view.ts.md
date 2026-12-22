# `view.ts`

**Purpose:** where the phone is on the page and what it is pointed at: plain
geometry without the page.

## Public API

- `Pose`: every number of the scene that moves. `Stage`: the size it is shown at.
- `lookFrom(stage, pose): View`: the reader's eye, the direction and the phone's
  place in pixels of the stage.
- `project(view, point)`: the point on the stage and the pixels of a metre
  there; `null` beside or behind the reader.
- `isSculptureInView(view, pose)`: is the sculpture, or the place it will move
  to, on the phone's screen?
- `aimAtCode(view)`: how far to turn to look at the printed code.
- `marksOf(pose): Mark[]`: the red lines of a jump and the blue one of a wrong
  fit, from where a thing belongs to where it stands.

## Invariants & assumptions

- The phone stays on the stage however far it is turned.
- The drawing shows directions, never lengths in numbers.
- A jump of the tracking moves everything virtual by the same amount.
- `stage` has a size above zero; the caller draws nothing before that.

## Example

```ts
const view = lookFrom({ w: 390, h: 456, wide: false, text: 390 }, pose);
```

## Tests

`view.test.ts`, on a phone and a desktop size.
