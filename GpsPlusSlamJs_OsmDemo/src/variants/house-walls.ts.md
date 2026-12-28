# `house-walls.ts`

**Purpose:** the outer walls that stand on the ground, each with its outside,
to hang a plaque or a sign on.

**Public API**

- `houseWalls(volumes)`: `of(house)` gives a house's walls, `nearest(p, reach)`
  the nearest place on any wall.
- `placeOn(wall, p, margin?)`: the place on one wall nearest to `p`, at least
  `margin` from its corners (its middle when it is too short for that).
- `yawOf(out)`: the yaw of something that looks along a direction.

**Invariants:** walls under 1 m and volumes that start above the ground are left
out. Courtyards are not known: a wall between house and yard has no entry.

**Tests:** `signs.test.ts`.
