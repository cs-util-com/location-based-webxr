# capability.ts

**Purpose:** Capability gate for the QR-tracking demo. WebXR is required.
Without depth-sensing the demo starts, but it cannot measure a code and so
draws no overlay (depth is the only source of the size). GPS is not needed
(geo-less demo).

## Public API

- `isDemoSupported(support): boolean` — true when WebXR is present.
- `capabilityMessage(support): string | null` — blocking message when WebXR is
  missing, a non-blocking note when only depth is missing (the code cannot be
  measured; try another phone), else `null`.
- `DemoCapabilitySupport = { webxr, depthSensing }`.

## Invariants

- Pure over a plain support object (no `navigator.xr` touch) → unit-testable.
- Depth-less + WebXR-capable still runs (message is informational, not a gate).

## Tests

`capability.test.ts`: supported matrix, WebXR-missing block, depth-missing
note (names no control the page does not have), all-present → null.
