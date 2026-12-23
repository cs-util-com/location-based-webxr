/**
 * Capability gate for the QR-tracking demo.
 *
 * The demo needs **WebXR immersive-AR** to run at all. Without
 * **depth-sensing** it still starts, but it cannot measure a code, and without
 * a size it solves no pose and draws no overlay: there is no other source for
 * the size. GPS is NOT needed (the demo is geo-less).
 *
 * Pure functions over a plain support object so the gate is unit-testable
 * without touching `navigator.xr`.
 */

export interface DemoCapabilitySupport {
  /** `navigator.xr` immersive-AR session support — required. */
  webxr: boolean;
  /** WebXR depth-sensing support: the only source of the code's size. */
  depthSensing: boolean;
}

/** True when the demo can run at all (WebXR present). */
export function isDemoSupported(support: DemoCapabilitySupport): boolean {
  return support.webxr;
}

/**
 * A human message for the start screen, or `null` when everything the demo
 * needs is present. A WebXR-less browser blocks; a depth-less but WebXR-capable
 * browser runs with a non-blocking note that no code can be measured.
 */
export function capabilityMessage(
  support: DemoCapabilitySupport,
): string | null {
  if (!support.webxr) {
    return "This demo needs WebXR immersive-AR (Android Chrome). Open it on a supported device.";
  }
  if (!support.depthSensing) {
    return "This phone gives no depth data, so the demo cannot measure the QR code and shows nothing on it. Please try another phone that supports depth in AR.";
  }
  return null;
}
