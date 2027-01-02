# live-view.ts

## Purpose

The live page's 3D view, on the viewer's stage and free hands.

## Public API

- `createLiveView(deps) -> { begin, show, measure, home, repaint, dispose }`; `dispose` ends every `show` that
  waits, and tells that nothing moves any more - throws where no
  picture can be made.

## Invariants & assumptions

- `begin` stands the first photo in the scene as large as its camera saw it, 2 m
  ahead, so the splat that follows lies in the same place and nothing is stretched.
- It can `begin` again, at the next piece of a walk: the splat in the picture goes at once,
  and those that were still on their way never come. `home` is then the new place.
- A newer splat replaces the older once a picture held it. No renewal touches the
  camera.
- A splat that arrives while the view moves waits until it rests (350 ms), but for
  the first one: training waits for that.
- `home`, also on Escape, goes back to the first photo's place: past a wall there is
  nothing to see that would lead back.
- `measure(list)` puts the lines measured in the piece into the picture, in the place of those
  before, and tells the store whether there are any. They stay while the splat is renewed and go at the next
  `begin`. The store's `linesHidden` hides them.
- For that moment two splats are in memory.
- The way to move is the viewer's `glide`: one finger looks and, held still, goes
  ahead; two move sideways and closer. A double tap goes to a thing, and one finger then
  turns round it, until it is held still for a moment or `home` is called.

## Tests

`live-view.test.ts` (when it draws, the wait for rest, the measured lines, the older splat's end) on a
stage without a picture; the fingers in `free-hands.test.ts`.
