import fc from "fast-check";
import { expect, it } from "vitest";
import { cloudIceRegion } from "./globe-cloud-ice";

const share = fc.double({ min: 0, max: 1, noNaN: true });

// Why this matters: streaks over a clear sky contradict the cloud map, and
// they would switch on at once where the shell fades in through the cover.
it("draws no ice under a clear map, however dense the veil", () => {
  fc.assert(
    fc.property(share, (veil) => {
      expect(cloudIceRegion(0, veil)).toBe(0);
    }),
  );
});

// Why this matters: more cloud on the map may never mean less ice.
it("never has less ice under more cover, and stays a share", () => {
  fc.assert(
    fc.property(share, share, share, (a, b, veil) => {
      const less = cloudIceRegion(Math.min(a, b), veil);
      const more = cloudIceRegion(Math.max(a, b), veil);
      expect(less).toBeGreaterThanOrEqual(0);
      expect(more).toBeLessThanOrEqual(1);
      expect(more).toBeGreaterThanOrEqual(less - 1e-12);
    }),
  );
});
