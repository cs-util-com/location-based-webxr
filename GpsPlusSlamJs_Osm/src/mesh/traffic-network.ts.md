# `traffic-network.ts`

## Purpose

The lanes of a city as plain buffers: each lane a line on the drawn road, where it goes on, and where its cars have to stop.

## Public API

- `trafficRoads(features, options) -> TrafficRoad[]`: the roads with traffic in the box, each once, with its layout and `heightAt`, the height of the drawn road.
- `buildTrafficNetwork(features, roads, options) -> TrafficNetwork`: `points`, `lanes`, `links`, `nodes`, `stops`. `LANE`, `LANE_END` and the `*_FIELDS` say what each number is.
- `turnAt(...)`: a place on the curve between two lanes.

No error modes: what cannot be driven is left out.

## Invariants & assumptions

- **Heights come from the drawn road,** never from the ground under it. Roads are straight chords between their points, so on a slope the ground is well over or under them. Where several roads meet, the highest counts: it is the one that is seen. Bridges are at their decks when the features went through `withBridgeDecks`.
- **The slope across** is taken between the wheels, so that all four stand on the road.
- Junctions so near that no car fits between them are one (dual carriageways). Cars wait 3 m before the edge of the road they cross.
- A light up to 30 m before a junction belongs to it. A crossing within 17 m is part of its junction.
- Turn restrictions of the map are not read.

## Tests

`traffic-network.test.ts`: sides, one-way streets, joined junctions, lights, crossings, cycle lanes, and heights on any slope.
