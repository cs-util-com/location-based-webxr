# `places.ts`

**Purpose:** where things stand in the square, and the hand-written movements of
the illustration.

## Public API

- `PLINTH_HEIGHT`, `CODE`, `PIN`, `DOTS`, `SOUTH`: places in metres and radians.
- `beside(az, right, away?)`: a place beside the plinth as seen from `az`.
- `wrapAngle(a)`: the same angle between -PI and PI.
- `inTurn(items)`: `next()` gives the items in turn, `restart()` begins again.
- `SLIPS`, `FITS`, `WALK_START`: the jumps and the wrong places that are shown.
- `walkPose(walked)`: the reader's place and the sculpture's error after a part
  of the walk, 0 to 1. Values outside that range keep the last error.

## Invariants & assumptions

- x is east, y north, z up; the plinth stands at 0,0.
- **Nothing here is measured or computed by the library**, and the page says so.
- A walk makes the error smaller all the way and never zero.

## Example

```ts
Object.assign(pose, walkPose(0.5));
```

## Tests

`view.test.ts` (`walkPose`): the start, and getting better with a rest left.
