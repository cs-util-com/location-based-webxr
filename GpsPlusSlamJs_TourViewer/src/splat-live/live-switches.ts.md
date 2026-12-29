# live-switches.ts

## Purpose

The live page's switches, from its address, and their line in the log.

## Public API

- `liveSwitches(search) -> LiveSwitches` - `discs`, `small`, `steps`, `round`, `far`, `early` are
  on unless given as exactly `0`; `fullColour` is on for exactly `colour=full`.
  Never throws.
- `exactPositions(search) -> boolean` - whether the photos' positions are
  corrected first: true unless `positions` is exactly `recorded`, which also leaves
  stored ones alone. Never throws.
- `switchesText(switches, exact)` - the log's line.

Example: `liveSwitches("?discs=0").discs === false`.

## Invariants & assumptions

- `steps` is also the trainer page's number of steps (`trainer=phone&steps=3000`);
  only `0`, which that page does not take, is the switch. Both can be given:
  `trainer=phone&steps=1000&steps=0`.

`liveSwitches("?beside=ar").besideAr` is true only for that exact value. Otherwise the property and its log entry are absent.

## Tests

`live-switches.test.ts`.
