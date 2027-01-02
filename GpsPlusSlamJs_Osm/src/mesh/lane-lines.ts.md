# `lane-lines.ts`

## Purpose

The paint on roads: lane lines, the line between the two ways, edge lines of fast roads,
coloured cycle and bus lanes, turn arrows, bicycles, BUS, stop and give way lines.

## Public API

- `addLaneLines(out, features, options) -> { dashes, stops, arrows, lanes }`: how much of
  each was painted. `options` are those of `buildRoads`, `box`, `roadLiftM` and `line`
  (the colour of white paint).

## How it works

- `lane-layout.ts` says which lanes there are, `road-habits.ts` how the country paints,
  `road-network.ts` where junctions are, `road-stops.ts` where cars wait,
  `road-symbols.ts` holds the signs, `road-brush.ts` lays all of it on the road.

## Invariants & assumptions

- **Only certain lanes** (`lane-layout.ts`).
- **No line through a junction or a painted crossing.** A white line runs on past a side
  street, a yellow one parts there. Between two junctions closer than 28 m (the inside of
  a crossing of two carriageways) there are no lines.
- **Where two streets overlap** the one of the higher class keeps its paint.
- Before a stop line the lane lines are solid for 18 m.
- Arrows stand before the junction, two in a row where there is room; in the middle where
  a street only goes on under other tags.
- Lines and signs are seen up to 160 m, stop lines 240 m, coloured lanes 480 m.

## Tests

`lane-lines.test.ts`: lanes, junctions, the side of the stop line, colours by country,
cycle and bus lanes, arrows, nothing where nothing is certain, the mark that they lie on
a road. `lane-lines.property.test.ts`: random streets on random ground.
