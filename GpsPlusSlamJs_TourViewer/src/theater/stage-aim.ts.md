# stage-aim.ts

## Purpose

Where a stage would lie while a place for it is looked for: around the ring, turned to the person, and calm enough to be judged by eye. `stageAt` is the only place where a stage is worked out, for its ghosts and for its confirming.

## Public API

- `stageAt(spot, yaw, middle = [0, 0]) -> Matrix4` - the stage in the phone's own coordinates: the point `middle` of its floor lies at `spot`, and +z is turned by `yaw`.
- `yawTo(spot, person, kept = 0) -> number` - the turn with which +z points to the person; `kept` for one who is nearer than 0.05 m, from where no turn can be told.
- `createStageAim() -> { follow, moveBy, drop }`
  - `follow(ring, person, dt) -> { spot, yaw }` - one frame later.
  - `moveBy(back) -> { spot, yaw } | null` - the same place in the room after the phone's coordinates moved.
  - `drop()` - the ring is gone. The next one is taken as it is; only the turn is remembered, for a person who stands on it.
- None throws.

## Invariants & assumptions

- **It follows with a delay of 0.15 s**, by the same share at any frame rate. Tried on a made-up ring that trembles by 6 mm at random and 10 mm at 8 Hz, 30 and 60 frames a second; how far it still moves from frame to frame at 30, how far behind it is when the ring goes at 1 m/s, and how long it takes to come to rest:
  - none: 13.8 mm; 0 cm; at once
  - 0.05 s: 5.5 mm; 4 cm; 0.13 s
  - 0.1 s: 3.0 mm; 8 cm; 0.27 s
  - 0.15 s: 2.0 mm; 13 cm; 0.40 s
  - 0.2 s: 1.5 mm; 18 cm; 0.53 s
  - 0.3 s: 1.0 mm; 28 cm; 0.80 s
  - 0.5 s: 0.6 mm; 48 cm; 1.33 s
  - Between 0.1 and 0.2 s all would do. How much a real ring trembles was not measured, and none of it was judged on a phone: one that trembles more asks for a longer delay.
- **A ring that jumps is not followed through the air**: when it goes by more than 0.15 m to the side or 0.05 m up or down from one frame to the next, the stage is there in the same frame. A ring that is swept faster than that is followed without a delay, which nobody sees in a fast movement.

## Example

```ts
const { spot, yaw } = aim.follow(ring, phone, dt);
const stage = stageAt(spot, yaw, middle);
```

## Tests

- `stage-aim.test.ts` - the middle and the turn, trembling, frame rates, jumps, the short way round, a person on the ring, moved coordinates.
