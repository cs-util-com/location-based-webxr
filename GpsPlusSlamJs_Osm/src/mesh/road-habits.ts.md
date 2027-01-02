# `road-habits.ts`

## Purpose

How a part of the world drives and paints its roads, from a position alone.

## Public API

- `roadHabitsAt({ lat, lng }) -> RoadHabits`: never fails; anywhere not listed is
  right-hand traffic, white lines, plain asphalt.
  - `keepsLeft`: the side to keep to.
  - `yellowCentre`, `doubleCentre`: the line between the two ways.
  - `cycleLane`, `busLane`: the usual colour of such a lane, undefined where plain.
  - `writesBus`: bus lanes say BUS (not where another script is usual).
  - `dash`: a dash and its gap in a town, metres.
- `LANE_RED`, `LANE_GREEN`, `LANE_BLUE`: coloured asphalt after some years of wear.

## Invariants & assumptions

- **Outlines of a few points, no list of cities.** Most borders are a few kilometres
  off; a road there can get the neighbour's paint. Straits and city borders that
  matter (Dover and Calais, Hong Kong and Shenzhen) are on the right side.
- **The answer is that of a square of 0.01 degrees,** so it does not depend on which
  road or map cell asked first. The last 500 answers are kept.
- Colours are a habit, not a law: a mapped `surface:colour` wins (`lane-layout.ts`).

## Examples

`roadHabitsAt({ lat: 40.71, lng: -74.01 })` is right-hand, yellow, green cycle lanes.

## Tests

`road-habits.test.ts`: the side to keep to in 85 cities, yellow or white, lane
colours, letters, the same answer after many others.
