# `road-network.ts`

## Purpose

Where the streets of a map meet, as their paint needs it.

## Public API

- `roadNetwork(features, frame) -> RoadNetwork`.
  - `streets`: the roads for cars without driveways and aisles.
  - `planOf(street) -> { lengthM, nodes, junctions }`: a `Junction` is `atM`, the stretch
    `from` - `to` it takes of the street, `isMinor` (only smaller streets join, its lines
    run on), `isRing` (the street leads to a roundabout here).
  - `coverOf(street) -> ((p) => boolean) | undefined`: whether a street of the same or a
    higher class and the same level lies over a point; undefined where none is near.
- `freeStretches(lengthM, cleared)`: what is left of a line between cleared parts.
- `nodeKey(position)`: one key per place, for nodes that ways share.

## Invariants & assumptions

- **A junction is a node with three arms or more,** one of them off the street's line by
  more than 35 degrees. A street cut in two by the map has none there.
- It is as long as the other street is wide, by the angle it comes in at, and a metre more.
- Bridges and tunnels are told apart by `layer`, else by `bridge`.

## Tests

`road-network.test.ts`: lengths, angles, streets that go on, side streets, roundabouts,
cover by level and class, free stretches.
