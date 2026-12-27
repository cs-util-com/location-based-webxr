# `wall.ts`

**Purpose:** draws the wall with the code, or with the dashed place for it, and
the white bases.

## Public API

- `wall(ctx, cam, now, scale)`, `plinth(ctx, cam, at)`.
- `onWall(now)`: above 0 the print sits on the wall.
- `dashed(ctx, scale, draw)`: calls `draw` with dashes on and a fitting width.
- `BLACK`: the tones of wall and phone.

## Invariants & assumptions

- The print is either on the wall or loose, never both: `picture.ts` draws the
  loose one when `onWall` is 0.

## Example

`if (onWall(now) > 0) { ... }`

## Tests

None: drawing code.
