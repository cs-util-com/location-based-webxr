# webxr-support-probe.ts (ar)

## Purpose

Keeps the published deep path `gps-plus-slam-app-framework/ar/webxr-support-probe` working. The probe itself lives in [`sensors/webxr-support-probe.ts`](../sensors/webxr-support-probe.ts.md): its sensors consumer (the permission checker) imported it from `ar/`, which made a sensors/ar folder cycle.

## Public API

Re-exports `probeImmersiveArSupport`, `probeImmersiveArSupportOutcome`, `WEBXR_SUPPORT_PROBE_TIMEOUT_MS`, `ImmersiveArProbeOutcome` and `XrSystemLike` from `sensors/webxr-support-probe.ts`, unchanged.

## Invariants & assumptions

- A pure re-export: no code of its own, nothing in the framework imports it.

## Tests

None of its own; the probe's tests are `sensors/webxr-support-probe.test.ts`.
