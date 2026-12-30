# `measuring/hud-model.ts`

## Purpose

Puts the advice, a passing message and the ring together into what the controls of the measuring mode show.

## Public API

- `hudModel({ view, aim, advice, notice, card, isBusy }): HudModel`.

## Invariants and assumptions

- A message takes the place of the words only; the shutter keeps doing what the advice says. Right after a point was set it shows a tick and "Next point".
- The shutter has its "now" colour only when it continues a point.
- Undo is not offered twice: not while the shutter itself is "Undo shot".

## Example

```ts
hud.render(
  hudModel({ view, aim, advice, notice: null, card: null, isBusy: false })
);
```

## Tests

Through `wire-measuring.test.ts`, which reads the controls.
