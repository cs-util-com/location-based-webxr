# live-view.ts

## Purpose

The live page's 3D view, on the viewer's stage and free hands.

## Public API

- `createLiveView(deps) -> { begin, show, home, repaint, dispose }` - throws where no
  picture can be made.

## Invariants & assumptions

- `begin` stands the first photo in the scene as large as its camera saw it, 2 m
  ahead, so the splat that follows lies in the same place and nothing is stretched.
- A newer splat replaces the older once a picture held it. No renewal touches the
  camera.
- A splat that arrives while the view moves waits until it rests (350 ms), but for
  the first one: training waits for that.
- `home`, also on Escape, goes back to the first photo's place: past a wall there is
  nothing to see that would lead back.
- For that moment two splats are in memory.
- The way to move is the viewer's `glide`: one finger looks and, held still, goes
  ahead; two move sideways and closer; a double tap goes there.

## Tests

None of its own; `free-hands.test.ts`, and the browser run.
