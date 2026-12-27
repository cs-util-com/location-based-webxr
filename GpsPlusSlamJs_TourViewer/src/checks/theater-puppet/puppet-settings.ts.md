# puppet-settings.ts

## Purpose

What the address of `theater-puppet.html` sets, and the values in one line.

## Public API

- `settingsIn(search) -> { settings, isDesk, ignored }`. Never throws.
- `DEFAULT_SETTINGS`, `AHEAD` (what the control offers), `settingsLine(settings)` (as the address writes them), `stringsOf(settings)` (how far below the hand the figure still stands on the ground).

## The address

- `ahead` 0.3 to 1.5, default 0.6: metres in front of the phone.
- `duck` 0.01 to 0.3, default 0.05, and `full` 0.02 to 0.6, default 0.15: metres below the surface where a duck begins and where it is full.
- `jump` 0.2 to 5, default 1: metres a second upwards.
- `soft` 0 to 0.5, default 0.06: seconds after which 63 % of a step are made. A steady hand is followed that long behind.
- `free=1`: the figure hangs right at the hand.
- `view=desk`: the made room.

## Invariants & assumptions

- A value that is no number or beyond its range takes the default and is listed in `ignored`. So do `duck` and `full` when the full duck is not the deeper one.
- The strings are half as long as the hand is ahead: a phone held level sees about 32 degrees below its middle, and the figure hangs 27 degrees below.
- All values are guesses to be judged on a phone.

## Tests

`puppet-settings.test.ts`.
