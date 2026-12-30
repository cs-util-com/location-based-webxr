# trainer-choice.ts

## Purpose

Picks the settings a run trains with, from the device and the page's address.

## Public API

- `phoneValuesFrom(search) -> PhoneValues | null` - for exactly `trainer=phone`, else
  null. Each of the five values `phoneSettings` (`trainer-defaults.ts`) is made from is
  a whole number written in plain digits within its range; anything else gives
  the default (`PHONE_VALUES`), never NaN:
  - `steps`, training steps per stretch: 500 to 30000. The page plans its own
    number unless the address has one that is taken (`../splat-live/run-plan.ts`);
  - `splats`, most splats per stretch: 50000 to 400000, default 250000;
  - `photomb`, photo memory target in MB: 100 to 700, default 400;
  - `metres`, length of a stretch: 10 to twice `PIECE_M`, default `PIECE_M`;
  - `photos`, most training photos per stretch: 40 to 300, default 300.
- `runProfile(asked, handheld) -> { name, settings }`: `phone` with
  `phoneSettings` on a device in the hand (`isHandheld`) and where values are
  `asked`, which it then takes; else `computer` with `TRAINER_DEFAULTS`. `name` is
  what the run's log says.

## Invariants & assumptions

- Values that do not fit each other are not refused here: with
  `photos=300` and `photomb=100` as many photos are taken as fit
  (`trainer-defaults.ts.md`).

## Example

`/splat/?trainer=phone&steps=8000&splats=150000` - a phone's settings on any device,
with fewer steps than usual and fewer splats.

## Tests

`trainer-choice.test.ts`: the values with their limits, bad input, their absence
without `trainer=phone`, and whose settings a phone and a computer get.
