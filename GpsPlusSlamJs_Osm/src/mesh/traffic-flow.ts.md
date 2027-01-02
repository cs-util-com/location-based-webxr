# `traffic-flow.ts`

## Purpose

Moves the traffic on a network: cars that keep their distance, stop at red lights, at crossings with people on them and before a junction that is not free, and turn where the lanes go on.

## Public API

- `createTrafficFlow(network, { area, left }) -> TrafficFlow`
  - `step(seconds, eye)`: moves all by the time gone. Long gaps count as a quarter of a second.
  - `vehicles`, `count`: `MOVING_FIELDS` numbers for each.
- `lightAt(...)`, `isCrossingTaken(...)`: what a light shows, whether people walk.

Nothing throws; a network without lanes has no traffic.

## Invariants & assumptions

- **No clock and no chance of its own:** the same steps give the same traffic. It is not the same at two visits with other frame times: only what stands is.
- Following is the "intelligent driver" of traffic research. A junction is taken by reservation: who crosses a track in use waits. Who has waited 7 s is next.
- Traffic lives up to 370 m from the eye, at most 320 vehicles. They appear far away or behind what is near, with room around, and fade in. Who is stuck for 75 s fades out.
- **Known limits:** a bus that turns in a narrow street swings over its corner and can touch a car that waits there. Nobody overtakes. Drawn walkers are not looked at: people on a crossing are a rhythm of time.

## Tests

`traffic-flow.test.ts`: on real streets nobody touches another or runs a red light, the traffic does not get stuck, the wheels are on the road, and the same steps give the same result.
