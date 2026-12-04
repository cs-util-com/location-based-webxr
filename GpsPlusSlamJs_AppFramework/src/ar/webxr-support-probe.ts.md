# webxr-support-probe.ts (ar)

## Purpose

Re-exports the WebXR support probe, which lives in [`sensors/webxr-support-probe.ts`](../sensors/webxr-support-probe.ts.md), so the published deep path `gps-plus-slam-app-framework/ar/webxr-support-probe` keeps working.

## Public API

Re-exports `probeImmersiveArSupport`, `probeImmersiveArSupportOutcome`, `WEBXR_SUPPORT_PROBE_TIMEOUT_MS`, `ImmersiveArProbeOutcome` and `XrSystemLike` from `sensors/webxr-support-probe.ts`, unchanged.

## Invariants & assumptions

- A pure re-export: no code of its own, nothing in the framework imports it.

## Tests

None of its own; the probe's tests are `sensors/webxr-support-probe.test.ts`.
