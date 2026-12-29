# puppet-walk.ts

## Purpose

The way of the figure and what it does: `carried`, `standing`, `ducked`, `flying`. Plain numbers, no three.js.

## Public API

- `createPuppetWalk() -> { step, reset }`.
  - `step(hand, timeS, room, settings) -> PuppetState | null` - once a frame. `hand` `null`: the phone is lost and the hand stays; `null` comes back only before the first hand.
  - `reset()` - begins anew at the next hand.
- `PuppetState` - `feet`, `groundY` (the last known height below), `isKnown`, `doing`, `yaw`, `squash` (0 to 1), `strayM` (how far something keeps it from the hand).
- `mixStates(a, b, k)`, `FASTEST_MPS`, `GRAVITY` (with which it falls), `Doing` (the four words above).

## The rules

- **Strings:** it stands on the ground as long as that is within its strings below the hand, else it hangs at their end.
- **Pressed:** below the surface it stands and ducks, from `duckM` to `fullM`.
- **Jump:** a hand that goes up by `jumpMps` within 0.25 s of a duck. It flies 0.12 m higher than the hand goes, at most 1.2 m, moves across with the hand, and stays where it lands: its strings are longer from then on, until the hand is near again.
- **Obstacles:** what is lower than the hand is climbed, then crossed. A wall is gone along. A ceiling stops it.
- **Holes and a late mesh:** over nothing it keeps the last height. A mesh that appears around it lets it out on top.
- **Look:** above 0.35 m/s it looks where it goes, below 0.12 m/s where the phone points.

## Invariants & assumptions

- It never goes through a side of the mesh from outside, never faster than 4 m/s at the hand (a jump leaves with up to 4.4), climbs with 2 m/s and falls with 8 m/s2.
- The way is made of steps of 1/120 s on the clock, whatever the frames are; what is shown is up to one step behind.
- After a pause of more than 0.25 s the hand has no speed.
- It has 0.05 m around it and 0.3 m above.

## Example

```ts
const walk = createPuppetWalk();
const state = walk.step(handOf(phone, settings.aheadM), timeS, room, settings);
```

## Tests

- `puppet-walk.test.ts` - rule by rule, and in a mesh made of depth with errors.
- `puppet-walk.property.test.ts` - never below a surface, never faster than its speed while the mesh changes, out of a mesh that appears, no jump of a slow hand, the same way at 30 and 60 frames a second.
- `puppet-walk.sweep.test.ts` - the start values against three hands; `PUPPET_SWEEP=1` prints the table of `src/checks/theater-puppet/NOTES.md`.
