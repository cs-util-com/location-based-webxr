/**
 * Capability gate — unit tests.
 *
 * Why this matters: the demo must start wherever WebXR exists (without depth it
 * says that it cannot measure a code) and block honestly where WebXR is absent,
 * rather than crashing on a missing `navigator.xr`.
 */

import { describe, it, expect } from "vitest";
import { isDemoSupported, capabilityMessage } from "./capability";

describe("capability gate", () => {
  it("supported when WebXR is present (depth optional)", () => {
    expect(isDemoSupported({ webxr: true, depthSensing: true })).toBe(true);
    expect(isDemoSupported({ webxr: true, depthSensing: false })).toBe(true);
    expect(isDemoSupported({ webxr: false, depthSensing: true })).toBe(false);
  });

  it("blocks with a message when WebXR is missing", () => {
    const msg = capabilityMessage({ webxr: false, depthSensing: false });
    expect(msg).toMatch(/WebXR/);
  });

  // Why this test matters: the page has no control for the QR size, and without
  // depth nothing is ever sized or drawn. A message that points to such a
  // control sends the user looking for something that does not exist; the only
  // thing they can do is use another phone.
  it("without depth: says the code cannot be measured and what to do, naming no size control", () => {
    const msg = capabilityMessage({ webxr: true, depthSensing: false });
    expect(msg).toMatch(/depth/i);
    expect(msg).toMatch(/cannot measure/i);
    expect(msg).toMatch(/another phone/i);
    expect(msg).not.toMatch(/manual|enter|type|field|setting/i);
  });

  it("returns null when everything the demo needs is present", () => {
    expect(capabilityMessage({ webxr: true, depthSensing: true })).toBeNull();
  });
});
