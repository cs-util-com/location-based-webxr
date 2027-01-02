# `town-plan.ts`

## Purpose

The town from straight above as one small picture, drawn on the graphics card from the
buildings and the ground that are there anyway. A surface reads it once, where a screen
effect draws the whole scene again in every frame.

## Public API

- `TOWN_PLAN` (frozen): 384 m from the middle to the edge, 640 texels across (1.2 m each),
  drawn anew once the view is 96 m from the middle.
- `createTownPlan() -> TownPlan`:
  - `picture`: a uniform, `null` until something is drawn. r: the share of the sky the ground
    sees; g: the mean height of the houses around, metres; b: the share the roof there sees; a:
    the ground's height over `square.w`. North is up: `v` grows toward -z.
  - `square`: a uniform: the middle (x, z), half the side (0 while nothing is drawn), the
    level the heights are measured from.
  - `follow({ renderer, target, ground, buildings }) -> boolean`: draws it when the houses,
    the ground or their places changed or the view moved on; true when it drew. Call it before
    the frame, outside any other drawing.
  - `dispose()`: frees everything; `picture` is `null` again.

## Invariants & assumptions

- **A view at rest draws nothing.** Each frame costs a walk over the building meshes.
- **The renderer is left as it was** (target, clear colour, `autoClear`, shadow flags), also
  when a draw throws. No shadow map is drawn meanwhile.
- **Needs half float targets with blending** (`EXT_color_buffer_float` or
  `EXT_color_buffer_half_float`). Without either it stays off and `square.z` is 0.
- **Heights are kept relative to the view's level:** a half float is exact to 6 cm up to
  128 m from it and to 12 cm up to 256 m.
- **A lost graphics context:** the next `follow` after its return draws the picture again.
- **Memory:** 3.3 MB at rest, 6.6 MB while drawing.
- **Cost of one drawing:** the buildings in the square without their colours, and 72 reads for
  each of 410,000 texels. It happens as each part of the city arrives, and then every 96 m.
- A roof's rim reads the roof's own height, or the lane below would darken it. A roof beside a
  taller part keeps its own height, or that part would stand in a pale ring.
- **Not in it:** trees, garden furniture and bridges. They take shade and give none.

## Tests

`town-plan.test.ts`, with a renderer that only notes: the order of the three passes and their
targets, when it draws again, the renderer's state, no support, no houses, a
restored context, dispose. The shader
text runs only in a browser.
