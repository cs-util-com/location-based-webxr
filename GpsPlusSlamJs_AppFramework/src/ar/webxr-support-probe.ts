/**
 * The WebXR support probe lives in `sensors/webxr-support-probe.ts`; it is
 * re-exported here so the published
 * `gps-plus-slam-app-framework/ar/webxr-support-probe` path keeps working.
 *
 * @see webxr-support-probe.ts.md
 */
export {
  probeImmersiveArSupport,
  probeImmersiveArSupportOutcome,
  WEBXR_SUPPORT_PROBE_TIMEOUT_MS,
  type ImmersiveArProbeOutcome,
  type XrSystemLike,
} from '../sensors/webxr-support-probe.js';
