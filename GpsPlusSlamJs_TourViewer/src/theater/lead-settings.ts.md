# lead-settings.ts

## Purpose

How a small figure follows the hand that leads it (`puppet-walk.ts`): how far ahead of the phone the hand is, from where on it ducks and jumps, how softly it follows.

## Public API

- `PuppetSettings` - `aheadM`, `duckM`, `fullM`, `jumpMps`, `softS`, `isFree`.
- `DEFAULT_SETTINGS` - the start values.
- `stringsOf(settings)` - how far below the hand the figure still stands on the ground, metres; 0 for one that hangs free. Never throws.

## Invariants & assumptions

- `fullM` is more than `duckM`. Whoever takes the values from outside checks them (`puppet-settings.ts` of the puppet page does).
- The strings are half as long as the hand is ahead: a phone held level sees about 32 degrees below its middle, and the figure hangs 27 degrees below.
- All values are guesses to be judged on a phone. What they do to made-up hands: `src/checks/theater-puppet/NOTES.md`.

## Example

```ts
const reachM = stringsOf(DEFAULT_SETTINGS); // 0.3
```

## Tests

`puppet-settings.test.ts` of the puppet page, `puppet-walk.test.ts`, `puppet-walk.sweep.test.ts`.
