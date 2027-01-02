# `test-utils/measuring-rays.ts`

Test-only. Rays aimed exactly at known marks, in the form the measuring mode records them.

- `rayFrom(mark, turnDeg, options?)`: one ray, from that far around the mark.
- `raysAt(mark, { frame, capturedAt, count, arcDeg, fromM }?)`: rays in raw WebXR; three over 60 degrees from 5 m away by default, which make a good point.
- `pointActions(mark, options?)`: the `rayFired` actions of one finished point.

Used by the tests of `state/measurements-*` and `state/recording-measurements`, and by the RecorderApp's tests of its measuring mode.
