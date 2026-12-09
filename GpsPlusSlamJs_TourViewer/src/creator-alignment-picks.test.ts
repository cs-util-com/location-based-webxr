/**
 * The creator's alignment picks: the session GPS extent they hand the
 * settle's code-position rule.
 */
import { describe, expect, it } from "vitest";
import {
  recordGpsEvent,
  setZeroPos,
} from "gps-plus-slam-app-framework/state";
import { createTourViewerStore } from "./tour-viewer-session.js";
import { wireCreatorAlignmentPicks } from "./creator-alignment-picks.js";

describe("wireCreatorAlignmentPicks", () => {
  // Why: the extent the settle reads (`gpsExtent()`) must be the one the
  // picks' maturity reads, bounded by how far the device itself moved: GPS
  // fixes 40 m apart while the phone walked under 5 m are no baseline.
  it("gives the session GPS extent bounded by the device's own movement", () => {
    const arStore = createTourViewerStore();
    arStore.dispatch(setZeroPos({ lat: 47.5, lon: 8.7 }));
    for (let i = 0; i < 10; i += 1) {
      arStore.dispatch(
        recordGpsEvent({
          odomPosition: [i * 0.5, 0, 0],
          odomRotation: [0, 0, 0, 1],
          rawGpsPoint: {
            id: `fix-${String(i)}`,
            latitude: 47.5 + i * 4e-5,
            longitude: 8.7,
            altitude: 400,
            latLongAccuracy: 5,
            timestamp: 1_790_000_000_000 + i * 1000,
          },
        } as never),
      );
    }
    const picks = wireCreatorAlignmentPicks({
      arStore,
      codes: { setSighting: () => undefined },
      alignmentInfo: () => ({}) as never,
    });
    expect(picks.gpsExtent()).toBeGreaterThan(4);
    expect(picks.gpsExtent()).toBeLessThan(5);
  });
});
