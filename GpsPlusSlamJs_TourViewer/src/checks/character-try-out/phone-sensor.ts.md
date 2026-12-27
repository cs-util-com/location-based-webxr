# phone-sensor.ts

## Purpose

How the phone is turned, and whether the browser tells it at all.

## Public API

- `createPhoneSensor(page, onState, onScreenTurned) -> { start(), rotation() }`. Never throws.
- `SensorState` - `off`, `waiting`, `asks` (nothing came, but the person can be asked on the next tap), `works`, `missing`.

## Invariants & assumptions

- It listens first and asks only when nothing came for 1.5 s: Chrome has `requestPermission` too, and tells without it.
- `start()` after `asks` must run in a tap.
- An event with empty angles counts as nothing. One that comes late still turns `missing` into `works`.
- `onScreenTurned` when the screen turned: a zero from before is worth nothing.

## Tests

`phone-sensor.test.ts`; not tried on a real phone.
