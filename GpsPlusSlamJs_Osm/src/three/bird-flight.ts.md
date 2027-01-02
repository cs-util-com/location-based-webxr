# `bird-flight.ts`

## Purpose

How birds move, as plain functions of the clock.

## Public API

- `loopAt(seed, radiusM, speed, seconds, out)`: place, heading and turning in a circle, a large loop with a small one on it.
- `upAt(flock, bird, seconds)`: 0 on the ground to 1 in the flock.
- `beatAt(seed, busy, seconds)`: how strongly a gliding bird beats its wings.

## Invariants & assumptions

- A loop never leaves its circle: the worker looked for houses inside of it only.
- A flock is down for most of the time; its birds start within 1.3 s of each other.
- Nothing is random from frame to frame, and nothing throws.

## Tests

`bird-flight.property.test.ts`: the circle, heading and speed, no jump, the shares of time.
