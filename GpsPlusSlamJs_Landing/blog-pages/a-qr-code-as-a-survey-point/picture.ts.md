# `picture.ts`

**Purpose:** draws one whole picture, from the ground up.

## Public API

- `draw(frame, size, lift)`: `size` is the stage in pixels, `lift` how far the
  loose print is held off, in metres.

## Invariants & assumptions

- Round shapes on the ground mean GPS (somewhere in here), the square means the
  code (exactly here). The words of the page rely on it.
- Standing things are sorted by distance and drawn from the back.
- The transform of `ctx` maps the pixels of the page; `draw` leaves it as it is.

## Example

`draw({ ctx, cam, now, scale, time, still }, [390, 456], 0.07);`

## Tests

None: drawing code.
