# `revisit-correction-fixtures.ts`: revisit correction test fixtures

## Purpose

Test-only fixtures for the revisit correction registry and feed: synthetic corrections, a scene whose alignment and parent chain are neither identity nor axis-aligned, and an independent check of a re-placement through the library's own correction functions (`revisitCorrectionTransform`, `nueToWebXR`). Production code never imports it.

## Public API

- `correctionOf(nodes, extra?)`: a `RevisitCorrection` with one node per entry of `nodes` (`[t, Tx, Ty, Tz, yawDeg]`); `extra` overrides any field.
- `sceneWithContainer()`: a group with a non-trivial alignment and a container under it with a rotation, a uniform scale and an offset, so a missing, doubled or wrong basis shows.
- `placedObject(parent, seed?)`: an object under `parent` with a pose that is not axis-aligned.
- `rawProbes(object, group)`: points fixed to the object, in the group's frame, in raw WebXR coordinates.
- `RawPose`, `rawPose(object, group)`: the object's rigid pose in the group's frame, converted to raw WebXR.
- `replacementError(correction, t1, before, after)`: how far `after` is from `C_now^-1 C(t1) before`, through the library's functions: the distance of the corrected origins plus the angle (radians) between the corrected orientations; zero exactly when the object was re-placed as specified.
- `probeDistance(a, b)`: the largest distance between two probe sets.
- `libraryRawFramePosition(correction, t, p)`: where the library's documented raw-frame map (`getRevisitCorrectionInRawFrameAt`) puts a raw WebXR point captured at `t`, for one segment's correction: `C_last^-1 C(t) p`, built from `revisitCorrectionTransform` alone, with `C_last` inverted from probe points. An oracle that shares no code with what it checks (the RecorderApp's `ref-point-display.property.test.ts`).

## Invariants & assumptions

- The check goes through the library's functions, not the registry's code, so a shared mistake cannot pass both sides.
- Deterministic: no randomness beyond the given `seed`.
- A built entry (`config/tsdown.config.ts`), since the RecorderApp's tests import it through the `./test-utils/*` export.

## Tests

None of its own: `revisit-correction-registry.test.ts`, `revisit-correction-registry.property.test.ts`, `revisit-correction-feed.test.ts` and `revisit-correction-feed.property.test.ts`, `gps-event-markers.test.ts` and the RecorderApp's `ref-point-display.test.ts`, `ref-point-display.property.test.ts` and `revisit-stats-row.test.ts` use it.
