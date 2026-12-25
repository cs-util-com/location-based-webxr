# movement.ts

## Purpose

Corrects how a recorded head moved: takes out the tilt that the phone was held with all the time, and smooths what is left without a lag.

## Public API

- `correctedTrack(track, settings) -> PoseTrack` - with nothing to correct the very same object.
- `heldTilt(track, mostDeg?) -> { pitch, roll }` - radians; how the phone was held against level.
- `smoothedTrack(track, hz) -> PoseTrack` - without what is faster than `hz`.
- `cutoffHzOf(smooth) -> hz` - 10 Hz for the smallest setting, 2 Hz for 1; 0.32 is 6 Hz.
- `MOST_TILT_DEG`, `CUTOFF_HZ`, `HEIGHT_TIMES` - the values below.
- None throws. The track that is given is not changed, and the times and gaps stay.

## Invariants & assumptions

- **The tilt is the middle of the nod, and of the tilt to the side, over the whole recording**, not only the part the scene plays: a cut does not change how the rest is seen. Each frame counts for the time until the next one, since a slow phone gives fewer.
- It is taken out as the mount it is: as if the phone had sat on the head turned like that. So a nod stays a nod, whichever way the head looks. Places are not touched.
- **A tilt that is acted for less than half of the time is hardly in it.** A head that hangs by 30 degrees for a part of a take, and sways by 3 and 2 degrees as heads do, moves the middle by:
  - 0.4 degrees for a tenth of the time, 0.9 for a fifth, 1.6 for 30 %, 2.7 for 40 %, 3.8 for 45 %.
  - From half of the time on it is taken for the phone's, and up to 25 degrees of it are lost. Nothing in the recording tells the two apart. "Hold upright" can be switched off for the character.
- **At most 25 degrees are taken out** of either. Swept with a walk and a phone that is held down by 10 to 40 degrees, and with a head that hangs by 40 degrees for 60 % of the take:

| most, degrees | left of 20 | left of 30 | left of 40 | the level part of the hanging take is seen raised by |
| ------------- | ---------- | ---------- | ---------- | ---------------------------------------------------- |
| 15            | 5          | 15         | 25         | 15                                                   |
| 20            | 0          | 10         | 20         | 20                                                   |
| **25**        | 0          | 5          | 15         | 25                                                   |
| 30            | 0          | 0          | 10         | 30                                                   |
| 35            | 0          | 0          | 5          | 35                                                   |

- **Smoothing goes over the track forwards and backwards**, twice each way, so that nothing comes later or earlier. It knows the time between frames, and mirrors the way at both ends, so that a walk does not begin with a stop.
- What lies on two sides of a gap, or of a pause of more than 0.25 s, is not mixed.
- **The height keeps what is twice as fast** as the rest: steps and hops are in it.
- Swept over the made-up motions at 60 frames a second. The shake is a hand's, 6 to 12 Hz, 1.5 mm and 0.4 degrees, with the noise of the tracking; what is left of it is measured from frame to frame. Nods are 15 degrees at 2 to 4 Hz:

| hertz | shake, place | shake, turn | shake, height | nods kept | hops kept | steps kept | a lean is off by |
| ----- | ------------ | ----------- | ------------- | --------- | --------- | ---------- | ---------------- |
| 2     | 7 %          | 5 %         | 24 %          | 71 %      | 96 %      | 93 %       | 0.5 deg          |
| 3     | 15 %         | 15 %        | 43 %          | 85 %      | 99 %      | 97 %       | 0.3 deg          |
| 4     | 27 %         | 27 %        | 61 %          | 91 %      | 99 %      | 98 %       | 0.1 deg          |
| 6     | 48 %         | 51 %        | 81 %          | 96 %      | 100 %     | 100 %      | 0.1 deg          |
| 8     | 60 %         | 68 %        | 92 %          | 98 %      | 100 %     | 100 %      | 0 deg            |
| 10    | 71 %         | 79 %        | 97 %          | 99 %      | 100 %     | 100 %      | 0 deg            |

- So the slider covers all of it: 6 Hz halves a shake and loses nothing that was acted, 2 Hz takes nearly all of it and a third of a fast nod. The shake is made up. How much of it a real hand has is not measured here.
- A track of 120 s takes 7 ms to hold upright and 30 ms to smooth, on a desktop. It is done once for each take and setting (`take-media.ts`).

## Example

```ts
const track = correctedTrack(stored.track, { upright: true, smooth: 0.3 });
```

## Tests

- `movement.test.ts` - a tilt that is taken out of each motion, its limit, a head that hangs for a fifth, two fifths and more than half of the time, uneven frames; what a cutoff lets through, no lag, both ends, gaps, signs of rotations.
- `movement.property.test.ts` - with both off the very same track; else the same times and gaps, and only rotations.
