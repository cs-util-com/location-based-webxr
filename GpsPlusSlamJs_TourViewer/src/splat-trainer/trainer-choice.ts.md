# trainer-choice.ts

## Purpose

Reads which trainer the splat trainer page runs from its address, so the
practice trainer is never a silent default, and picks the settings it runs
with.

## Public API

- `trainerChoiceFrom(search) -> { trainer, gpu, pace, lost, memory,
sharperMemory, poor, exactPositions?, phone? }`
  - `trainer`: `practice` for exactly `trainer=practice`, `phone` for
    exactly `trainer=phone` (the real trainer with a phone's settings, on
    any device), else `gpu` (the real trainer is the default; any other value, `gpu` included,
    gives it).
  - `gpu`: `integrated`, `no-webgpu` or `no-adapter` when asked for, else `ready`; the
    practice trainer's probe reports it (the real probe ignores it).
  - `pace`: `parsePace` of `pace` - a speed-up, 1 for anything that is
    not a positive finite number.
  - `lost`: the stretch (1-based) whose first try loses the graphics card
    in the practice run, from `lost=<n>` with `n` a positive whole number;
    null otherwise (the e2e of a lost card uses it).
  - `memory`, `sharperMemory`: the stretch that runs out of memory twice
    (`memory=<n>`), and the one whose sharper version always does
    (`sharpermemory=<n>`), read as `lost` is.
  - `poor`: true for exactly `poor=1`: every first try of the practice run is
    not good enough.
  - `exactPositions`: true for exactly `positions=exact`, with any trainer, else
    absent: a sharper version first corrects where its photos were taken
    (`line-up.ts`). Off by default while it is on trial.
  - `phone`: present only with `trainer` `phone`; the five values
    `phoneSettings` (`trainer-defaults.ts`) is made from. Each is a whole
    number written in plain digits within its range; anything else gives
    the default (`PHONE_VALUES`), never NaN:
    - `steps`, training steps per stretch: 500 to 30000, default 3000;
    - `splats`, most splats per stretch: 50000 to 400000, default 250000;
    - `photomb`, photo memory target in MB: 100 to 700, default 400;
    - `metres`, length of a stretch: 10 to twice `PIECE_M`, default `PIECE_M`;
    - `photos`, most training photos per stretch: 40 to 300, default 300.
  - Values that do not fit each other are not refused here: with
    `photos=300` and `photomb=100` the trainer takes as many photos as fit
    (`trainer-defaults.ts.md`).
- `runProfile(choice, handheld) -> { name, settings }`: `phone` with
  `phoneSettings` on a device in the hand (`isHandheld`), the practice trainer
  included, and for `?trainer=phone`, whose values it then takes; else
  `computer` with `TRAINER_DEFAULTS`. `name` is what the run's log says.

## Examples

- `/splat/old/` - the real trainer on the graphics card, with a phone's
  settings on a phone.
- `/splat/old/?trainer=practice&pace=20` - a practice run, twenty times
  faster than its normal pace.
- `/splat/old/?trainer=practice&gpu=integrated` - the built-in graphics
  warning.
- `/splat/old/?positions=exact` - the real trainer, its sharper versions on corrected
  positions; `/splat/old/?trainer=practice&positions=exact` shows the stage.
- `/splat/old/?trainer=phone` - the real trainer with a phone's settings, on
  a computer too.
- `/splat/old/?trainer=phone&steps=8000&splats=150000` - the same with
  more steps and fewer splats.

`runProfile(...).settings` holds the settings of both versions
(`sharper-settings.ts`); the address's values set the first one's.

## Tests

`trainer-choice.test.ts`: the GPU trainer by default and for every value
but the exact `practice`, the flags, and unknown values
falling back (never NaN), the phone's values with their limits, bad input
`positions` exact or absent, and their absence without `trainer=phone`, and `lost` refusing anything but a positive
whole number; and whose settings a phone and a computer get at the plain
address and with `trainer=phone`.
