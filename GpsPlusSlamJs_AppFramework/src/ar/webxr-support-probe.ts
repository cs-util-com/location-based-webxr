/**
 * The WebXR support probe moved to `sensors/webxr-support-probe.ts`, next to
 * its sensors consumer (the permission checker), so sensors no longer import
 * from ar. This re-export keeps the published
 * `gps-plus-slam-app-framework/ar/webxr-support-probe` path working.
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
