# `field.ts`

**Purpose:** the field of small red pins: where the phone may really be.

## Public API

- `Field.step(state, ease)`: moves every pin towards what `FieldState` asks for.
  `up` lists the pins that stand.
- `roomFor(p, h, me, enlarged)`: how high a pin at `p` may be without hiding the
  person.

## Invariants & assumptions

- **A pin's height says how likely its place is.** Further out only dots are
  left.
- The holes are fixed, so the field does not flicker when the reported point
  jumps.
- `up` is reused: read it before the next step.

## Example

```ts
field.step({ dot, sigma: 3.2, bloom: 1, cloud: 1, me, enlarged }, easeOver(dt));
```

## Tests

`field.test.ts`: highest at the reported point, empty when closed, free around
the person.
