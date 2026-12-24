# `place.ts`

**Purpose:** the made-up place of the illustration and the types that describe a
picture of it.

## Public API

- Constants in metres: `CODE`, `WALL`, `PHONE`, `START`, `WALK`, `HOME`,
  `STOPS`, `DOUBT` (possible places of the blocks), `FIXES` (GPS positions
  along the walk).
- `SceneName`, `VIEWS`: the scenes and how each is looked at.
- `Now`, `firstLook()`: everything that changes between two pictures.
- `P2`, `P3`: points.

## Invariants & assumptions

- x goes along the wall, y away from it, z up. The measured place of the code is
  at the origin.
- Nothing here is measured data or the library's behaviour; the page says so.

## Example

`VIEWS.walk.wide` metres have to fit into the width of the stage.

## Tests

None: constants. The other tests use them.
