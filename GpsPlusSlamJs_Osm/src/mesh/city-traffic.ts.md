# `city-traffic.ts`

## Purpose

The traffic of a city from one call: the lanes that are driven on and the cars that stand at the kerb. Both or none: a city of parked cars only looks deserted.

## Public API

- `buildCityTraffic(features, { frame, groundHeightM?, box, roadLiftM }) -> CityTraffic | undefined`: `network`, `parked`, `left`, `area`, `livery`. Undefined where no car drives. Plain values and buffers, ready for a worker to hand over.

## Invariants & assumptions

- Built up to `REACH_M` from the middle of the box: traffic is only seen near the camera, and a build is made anew before the camera gets to its edge.
- Roads go through `withBridgeDecks` first, so cars drive over a bridge and not through the water under it.

## Tests

`city-traffic.test.ts`: both or none, bridges. `traffic-flow.test.ts` and `traffic-network.test.ts` run it on real places.
