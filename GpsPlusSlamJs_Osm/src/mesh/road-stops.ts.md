# `road-stops.ts`

## Purpose

Where cars wait on a street: before lights, stop and give way signs, and roundabouts.

## Public API

- `roadSigns(features) -> RoadSigns`: signs and painted crossings by node, read once.
- `roadStops(street, plan, signs) -> RoadStop[]`: `way` of the cars, `atM` of the line,
  `isYield` (a broken line), `untilM` to where the street stays free of lines.
- `CROSSING_HALF_M`: half a crossing's depth.

## Invariants & assumptions

- **Before the crossing:** the line lies before a crossing that belongs to the junction.
- A light on the junction's own node stops every way. A stop sign there says nothing
  (but `stop=all`), nor does a give way sign.
- A sign beside a junction is for the cars that come to it, unless it has a direction. One
  behind it, or far from any without a direction, is left out.
- Of two lines for one way within 18 m the first stays, lights before give way.

## Tests

`road-stops.test.ts`: lights on and before a junction, one-way streets both ways,
crossings, stop and give way signs, signs nobody can place, unmarked crossings.
