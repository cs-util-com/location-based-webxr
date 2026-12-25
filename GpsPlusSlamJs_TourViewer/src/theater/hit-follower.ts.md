# hit-follower.ts

## Purpose

A hit test of the phone along a ray that changes from frame to frame.

## Public API

- `createHitFollower(spaceOf, isSame) -> { frame, end }`
  - `spaceOf(context)` - the space that the rays are in, or a promise of it. May reject.
  - `isSame(a, b)` - whether two rays are close enough to be one question.
  - `frame(ray, context) -> XRPose | null` - the first thing on the ray, in the phone's own coordinates. `null` while nothing is there or no answer came yet. A ray that has only just changed is answered for the last one.
  - `end()` - asks no more, and gives nothing afterwards.
- Neither throws: a phone without hit tests, or one that refuses this one, sees nothing.
- `Ray`, `HitContext`, `FrameContext` - what they take.

## Invariants & assumptions

- One question is under way at a time. A phone that refuses is asked again in the next frame, and the old answers end with the refusal: they are for another ray.
- An answer that comes after `end()` is cancelled. No hit test stays open that nobody asks for.

## Example

```ts
const follower = createHitFollower(
  ({ referenceSpace }) => referenceSpace,
  isNear,
);
const hit = follower.frame({ from, way }, context);
```

## Tests

- Through its users: `surface-below.test.ts` and `surface-at.test.ts`.
