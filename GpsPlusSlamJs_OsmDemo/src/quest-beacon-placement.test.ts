import { describe, expect, it } from "vitest";
import {
  enuFrameAt,
  heightfieldFrom,
  outerPoints,
  withOuterHeights,
  type HeightfieldData,
} from "osm-h3";

import {
  QUEST_BEACON_HOVER_M,
  questBeaconPlacements,
} from "./quest-beacon-placement.js";
import { type Heightfield } from "osm-h3";

/**
 * Why these tests matter: this is a coordinate transform, and the fifteenth
 * session's review made the point that a transform pinned only by examples can
 * agree with a wrong implementation. The specific failure here is a beacon that
 * looks entirely reasonable and stands somewhere the quest is not — the same
 * class of bug `ar-scene-hierarchy.ts` records two independent readers hitting.
 *
 * The second failure this guards is subtler and was found by the plan's cold
 * review: `heightAt` CLAMPS outside its window rather than refusing, so a quest
 * beyond the sampled terrain would be given fabricated relief that reads as a
 * measurement.
 */

const COLOGNE = { lat: 50.9413, lng: 6.9583 };

/** A flat field of known extent, centred where the caller says. */
function fieldAt(
  centre: { x: number; y: number },
  extentM: number,
  relief = 7,
): Heightfield {
  return {
    heights: new Float32Array(),
    side: 0,
    extentM,
    centreEnu: centre,
    hasData: true,
    heightAt: () => relief,
  } as unknown as Heightfield;
}

describe("questBeaconPlacements", () => {
  const frame = enuFrameAt(COLOGNE);

  it("puts a beacon at the origin's own position, hovering above the ground", () => {
    const [placed] = questBeaconPlacements(
      [{ position: COLOGNE }],
      frame,
      fieldAt({ x: 0, y: 0 }, 2400, 7),
    );

    expect(placed?.x).toBeCloseTo(0, 6);
    expect(placed?.z).toBeCloseTo(0, 6);
    expect(placed?.groundY).toBe(7);
    expect(placed?.y).toBe(7 + QUEST_BEACON_HOVER_M);
    expect(placed?.groundMeasured).toBe(true);
  });

  it("sends NORTH to -z, which is the reflection everything else uses", () => {
    // THE ASSERTION THAT PINS THE TRANSPOSITION. A frame that got this backwards
    // produces a beacon at a plausible-looking place on the wrong side of the
    // user, and `mesh-orientation.test.ts` records that a mirrored frame shipped
    // here once.
    const north = { lat: COLOGNE.lat + 0.001, lng: COLOGNE.lng };
    const [placed] = questBeaconPlacements(
      [{ position: north }],
      frame,
      fieldAt({ x: 0, y: 0 }, 2400),
    );

    expect(placed?.z).toBeLessThan(0);
    expect(placed?.x).toBeCloseTo(0, 6);
  });

  it("sends EAST to +x, leaving the north axis alone", () => {
    const east = { lat: COLOGNE.lat, lng: COLOGNE.lng + 0.001 };
    const [placed] = questBeaconPlacements(
      [{ position: east }],
      frame,
      fieldAt({ x: 0, y: 0 }, 2400),
    );

    expect(placed?.x).toBeGreaterThan(0);
    expect(placed?.z).toBeCloseTo(0, 6);
  });

  it("refuses to INVENT relief for a pick outside the sampled window", () => {
    // WHY THIS IS THE MOST IMPORTANT TEST HERE. `heightAt` clamps its sample
    // index per axis, so a point beyond the square is handed the edge profile
    // extruded outward — finding R2-9, sampled at a point. It would come back
    // as a perfectly ordinary number.
    //
    // A tiny window puts the pick outside it while everything else stays real.
    const [placed] = questBeaconPlacements(
      [{ position: { lat: COLOGNE.lat + 0.01, lng: COLOGNE.lng } }],
      frame,
      fieldAt({ x: 0, y: 0 }, 50, 7),
    );

    expect(placed?.groundMeasured).toBe(false);
    expect(placed?.groundY).toBe(0);
    expect(placed?.y).toBe(QUEST_BEACON_HOVER_M);
  });

  it("stands on the measured ring beyond the near square, and says so where the ring ends", () => {
    // Why: `extentM` is how far measured heights reach. If a joined field kept
    // the near square's value, a quest 4 km away would stand on height 0 over
    // ground that is drawn at its real height.
    const near: HeightfieldData = {
      heights: new Float32Array(101 * 101).fill(50),
      side: 101,
      extentM: 2400,
      centreEnu: { x: 0, y: 0 },
      datum: 50,
      hasData: true,
      missing: 0,
      total: 101 * 101,
      reliefM: 0,
      nearReliefM: 0,
    };
    const ring = { extentM: 5568, spacingM: 48 };
    const field = heightfieldFrom(
      withOuterHeights(
        near,
        ring,
        outerPoints(near, ring).map(() => 180),
      ),
    );
    const eastOf = (metres: number) => ({
      position: frame.toLatLng({ x: metres, y: 0 }),
    });

    const [at4km, at6km] = questBeaconPlacements(
      [eastOf(4000), eastOf(6000)],
      frame,
      field,
    );

    expect(at4km?.groundMeasured).toBe(true);
    expect(at4km?.groundY).toBeCloseTo(130, 3);
    expect(at6km?.groundMeasured).toBe(false);
    expect(at6km?.groundY).toBe(0);
  });

  it("still places beacons during a DEM outage, and says the ground is unknown", () => {
    // A missing field is a normal state, not an error: the quest is still worth
    // showing, and hiding it would make an outage look like "no quests here".
    const [placed] = questBeaconPlacements(
      [{ position: COLOGNE }],
      frame,
      undefined,
    );

    expect(placed?.groundMeasured).toBe(false);
    expect(placed?.y).toBe(QUEST_BEACON_HOVER_M);
  });

  it("places one beacon per pick, in order, and drops none", () => {
    // The 2D map draws a glyph per pick — up to seven — and DEC-K4 is that the
    // two views must agree. A silent drop here is a disagreement nobody sees
    // until they count.
    const picks = [
      { position: COLOGNE },
      { position: { lat: COLOGNE.lat + 0.0005, lng: COLOGNE.lng } },
      { position: { lat: COLOGNE.lat, lng: COLOGNE.lng + 0.0005 } },
    ];

    expect(
      questBeaconPlacements(picks, frame, fieldAt({ x: 0, y: 0 }, 2400)),
    ).toHaveLength(3);
  });

  it("moves with the field's DATUM, which is the ~100 m the AR entry changes (DEC-M4)", () => {
    // ⚠️ THIS TEST CANNOT FAIL AGAINST TODAY'S CODE, and saying so is the
    // point: `heightAt` already returns `surface − datum`, so two fields on
    // different datums already produce different placements. It is executable
    // documentation of the SIZE of the eighteenth session's defect, not the
    // red test for it — that one is `ar-entry-wiring.test.ts`, because the
    // defect was never in the arithmetic. It was that nothing re-ran it when
    // the field was replaced.
    //
    // THE NUMBERS ARE THE REAL ONES. The desktop field's datum is the
    // orthometric height at the window centre (~50 m at the demo's home city);
    // the AR field's is `−N`, the negated geoid undulation (~−47 m), so a
    // surface at 57 m reads as 7 m of relief on the desktop and as 104 m of
    // ellipsoidal height in AR. A mark placed against the first and drawn among
    // geometry built against the second hangs `N + centre height` below it —
    // the same ~98–100 m this codebase names four times as "the datum error the
    // AR entry pass exists to remove".
    const surfaceM = 57;
    const desktop = questBeaconPlacements(
      [{ position: COLOGNE }],
      frame,
      fieldAt({ x: 0, y: 0 }, 2400, surfaceM - 50),
    );
    const inAr = questBeaconPlacements(
      [{ position: COLOGNE }],
      frame,
      fieldAt({ x: 0, y: 0 }, 2400, surfaceM + 47),
    );

    expect((inAr[0]?.y ?? 0) - (desktop[0]?.y ?? 0)).toBeCloseTo(97, 6);
    // AND THE STALK FOLLOWS IT, which is the half a reader might assume is
    // independent: it is drawn from `y` down to `groundY`, so a stale placement
    // leaves the line reaching for a surface that has moved too.
    expect((inAr[0]?.groundY ?? 0) - (desktop[0]?.groundY ?? 0)).toBeCloseTo(
      97,
      6,
    );
  });

  it("skips a pick whose position is not finite, rather than placing a NaN", () => {
    // A NaN reaching a scene position removes the object from the picture with
    // no error anywhere — the same "the 3D view is empty" report that
    // `render-distance.ts` guards against on the far plane.
    const placements = questBeaconPlacements(
      [
        { position: { lat: Number.NaN, lng: COLOGNE.lng } },
        { position: COLOGNE },
      ],
      frame,
      fieldAt({ x: 0, y: 0 }, 2400),
    );

    expect(placements).toHaveLength(1);
    expect(placements[0]?.x).toBeCloseTo(0, 6);
  });
});
