# Stored image long edge: no floor (follow-up)

The Recorder stores its images at half the camera's size by default (`images.resolutionDivisor` 2, see `src/state/recording-options.ts.md`, "Image size default"). Nothing keeps the stored long edge at or above what the revisit matcher works at.

## The gap

- The revisit matcher shrinks every stored image to its `longEdgePx` (default 480) before it matches.
- A camera with a long edge under 960 px stores images below 480 px at divisor 2, so the matcher gets fewer pixels than it is tuned for.
  - At a `longEdgePx` of 640, the 1199 x 1080 camera already falls short: half of 1199 px is 599 px (the capture rounds down).
- The divisor 2 default rests on a replay sweep that covered only two camera sizes:
  - 1920 x 823 (960 x 411 at half size);
  - 1199 x 1080 (599 x 540), 5 of 227 recordings.
- No other camera size, and no smaller phone camera, was measured.

## Options

- A capture setting by target long edge instead of a fixed divisor: the Recorder picks the largest divisor that keeps the stored long edge at least 480 px (or at the matcher's `longEdgePx`, whichever is larger).
  - Keeps the byte saving on large cameras and full size on small ones.
  - Changes the settings modal and the stored option shape, so it needs a migration of saved settings.
- A test of the assumption instead: replay walks from a camera with a long edge under 960 px at divisor 1 and 2, and compare corrections and accepted image pairs.
  - Cheaper, but needs such a recording first.

## Status

- Open. Not scheduled.
