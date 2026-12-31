# figure-gait.ts

## Purpose

The rhythm of a walk: which way of walking is shown, how it wanders, and where each foot is in its step. Knows no figure.

## Public API

- `WALK_STYLE`: the one value that says how every character walks. `weight`: 0 is plain, 1 has all the weight, any number between them, or `"drifting"` for a slow way between both. `uneven`: how much chance is in it, 0 makes every step like the last.
- `PLAIN`, `HEAVY`, `Gait`: the two ends of the weight.
- `stridesAt(seed, second, style?) -> number`: how many times both legs have stepped.
- `gaitAt(seed, strides, style?) -> Gait`: how it walks then.
- `footfallAt(seed, strides, leg, style?) -> Footfall`: one foot, on the ground or in the air.
- `seedOf(key)`, `drift(seed, at)`: the numbers behind it. `OWN`: what each thing that wanders adds to the seed.
- `WALK_SECONDS`, `STANCE`, `eased`. Nothing throws.

## Invariants & assumptions

- All is a pure function of the seed and the time: the same moment always looks the same, whatever was asked for before.
- The pace never runs backwards for an `uneven` from 0 to 2.
- Where a foot comes down is decided before it is there. While it is on the ground nothing of it changes but its way back with the ground.
- A foot is on the ground for 0.6 of its time, so for a fifth of the time both are.
- `uneven` at 1 makes a step up to a fifth longer or shorter, a lift up to 0.4 higher or lower, and puts a foot up to 0.016 of the height to its side.

## Example

`WALK_STYLE = { weight: 0, uneven: 1 }` is a plain walk that is still not a machine.

## Tests

`figure-gait.test.ts`.
