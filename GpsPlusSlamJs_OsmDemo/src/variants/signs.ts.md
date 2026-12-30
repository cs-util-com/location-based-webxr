# `signs.ts`

**Purpose:** four ways to show shops and restaurants (`signs=1` to `4`): quiet
boards; boards with the symbol; the same within 80 m of the camera; none.

**Public API**

- `isPlace(marker)`: shops, places to eat or drink, and every kind whose symbol
  floats over its house's roof today.
- `placeSigns(look, markers, town)`: the markers in the same order, those
  places with pieces. `town` gives the walls, the mapped doors, the way to the
  nearest street and the ground's height.

**Rules**

- A place inside a larger house gets a small sign, in looks 2 and 3 with a door
  under it: at the nearest mapped door
  when it is at most 8 m farther than the best wall, else on the nearest wall.
  A wall without a street before it counts as 20 m farther away.
- A house that is the place itself (the building carries the tag) gets a front
  on its longest wall with a street, or at its door.
- Signs on one wall keep 1.9 m apart; one that finds no room is left out.
- A point up to 4 m outside a house takes that house's wall; farther out it
  keeps its own marker.

**Tests:** `signs.test.ts`.
