# `tryouts.ts`

**Purpose:** prototypes of map data the city does not draw yet. Each has a
name (`TRYOUTS`) and is built only when it is asked for (`?try=<name>,<name>`
in the demo, `all` for every one).

- `passages`: an arch on the wall where a way with `tunnel=building_passage` enters a house.
- `cables`: suspension and stay cables between mapped pylons, trusses beside short bridges.
- `metro`: stairs, a parapet and a sign at `railway=subway_entrance`.
- `solar`: panels on the roof under a mapped solar generator.
- `masts`: masts, antennas, flags, chimneys, obelisks, tanks without a height.
- `fences`: fences of bars, gates in fences, walls and hedges, booms.
- `murals`: a seeded painting on the nearest wall.
- `things`: telephones, clocks, hire bikes, chargers, shrines, monuments; plain pins go.
- `ropeways`: ropes, towers and cabins of cable cars and gondolas.

## Public API

- `addTryouts(out, features, options)` adds faces to a `NearDetailBuilder`. An unknown name adds nothing.
- `DRAWN_THINGS`: the marker kinds `things` replaces.

## Invariants and assumptions

- The same features give the same shapes: everything guessed is seeded by the feature's key.
- `passages`, `solar`, `masts`, `metro`, `murals` and `things` build the houses a second time to ask for walls and roofs.

## Tests

None: a prototype.
