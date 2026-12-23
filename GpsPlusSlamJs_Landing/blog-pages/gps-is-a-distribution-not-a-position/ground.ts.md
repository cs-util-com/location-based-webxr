# `ground.ts`

**Purpose:** what lies flat on the ground or runs through the air: footprints,
frames, the fan of directions, tracks and the reflected signal.

## Public API

- `paintFootprints`, `paintWorldFrame`, `paintSheet`, `paintFan`, `paintShift`,
  `paintTrack`, `paintRays`.
- `oddPlace(story)`: where the phone's frame lay before it was aligned.

## Invariants & assumptions

- All but the footprints and the world frame read the opacity of their layer
  themselves.

## Example

```ts
paintFan(brush, story);
```

## Tests

None: drawing code, checked by eye.
