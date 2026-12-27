/**
 * Why these tests matter: the drag maths trusts this module for all it
 * does not know of the tour. A start height read again while the terrain
 * refines would lift or sink a dragged item with no hand on it, a bend
 * without its bound would write what the format refuses, and a changed
 * pose taken for the same one would lose the creator's edit.
 */
import { describe, expect, it } from "vitest";
import type { QrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-gps-vote";
import { TOUR_GROUND_MAX_BEND_DEG } from "gps-plus-slam-app-framework/ar/tour-short-text";

import type { PlaceEdit } from "../placement/place-edits.js";
import type { Placeable } from "../placement/placeables.js";
import {
  geoPoseSpace,
  gestureTargetOf,
  inputPageOf,
  type TourInputPage,
} from "./tour-gesture.js";

const GEO = { lat: 0, lon: 0, alt: 102, headingDeg: 10 };

describe("the tour's poses for a gesture", () => {
  it("keeps the height over the ground as first read while the terrain refines", () => {
    let startM: number | null = null;
    const space = geoPoseSpace({
      placeOf: (at) => ({ lat: 0 - at.z, lon: at.x }),
      groundAt: (place) => (place.lon === 0 ? startM : 50),
    });
    const move = space.startMove(GEO);
    // The start's ground has not loaded: no pose yet, and none remembered.
    expect(move({ x: 3, y: 0, z: 0 })).toBeNull();
    startM = 100;
    // 102 - 100 = 2 m above its ground, so 50 + 2 at the goal.
    expect(move({ x: 3, y: 0, z: 0 })).toEqual({ ...GEO, lon: 3, alt: 52 });
    startM = 101;
    expect(move({ x: 4, y: 0, z: 0 })?.alt).toBe(52);
  });

  it("tells poses apart by every field a gesture can change", () => {
    const { same } = geoPoseSpace({
      placeOf: () => ({ lat: 0, lon: 0 }),
      groundAt: () => null,
    });
    const rotated = (
      rotation: [number, number, number, number],
    ): QrGeoPose => ({ ...GEO, rotation });
    expect(same(GEO, { ...GEO })).toBe(true);
    expect(same(rotated([0, 0, 0, 1]), rotated([0, 0, 0, 1]))).toBe(true);
    for (const other of [
      { ...GEO, lat: 1 },
      { ...GEO, lon: 1 },
      { ...GEO, alt: 1 },
      { ...GEO, headingDeg: 1 },
    ]) {
      expect(same(GEO, other)).toBe(false);
    }
    expect(same(rotated([0, 0, 0, 1]), rotated([0, 1, 0, 0]))).toBe(false);
  });

  it("hands the format's largest bend on with what bends, and none otherwise", () => {
    const arrow: Placeable = {
      ref: { kind: "block", id: "a" },
      selection: "a",
      stationId: "st",
      folderPath: [],
      geo: GEO,
      local: null,
      inStation: null,
      inheritedScale: 1,
      turns: true,
      lifts: true,
      extent: null,
      bendDeg: 20,
      locked: false,
      members: ["a"],
      group: false,
    };
    const centre = { x: 0, y: 0, z: 0 };
    expect(gestureTargetOf(arrow, centre).bend).toEqual({
      deg: 20,
      maxDeg: TOUR_GROUND_MAX_BEND_DEG,
    });
    const { bendDeg: _bend, ...straight } = arrow;
    expect(gestureTargetOf(straight, centre).bend).toBeUndefined();
  });
});

describe("the tour's page for the input", () => {
  it("hands a gesture's edit on as the placement edit, and says whether the page took it", () => {
    // Why this test matters: the input and the typed heading read the
    // answer. A refused edit reported as made leaves the field showing a
    // heading the item does not have.
    const commits: PlaceEdit[] = [];
    let takes = true;
    const page = inputPageOf(
      {
        commit: (edit) => {
          commits.push(edit);
          return takes;
        },
      } as TourInputPage,
      { placeOf: () => ({ lat: 0, lon: 0 }), groundAt: () => null },
    );
    const ref = { kind: "block", id: "a" } as const;
    expect(page.commit({ kind: "pose", ref, pose: GEO })).toBe(true);
    takes = false;
    expect(page.commit({ kind: "pose", ref, pose: GEO })).toBe(false);
    expect(commits).toEqual([
      { kind: "pose", ref, geo: GEO },
      { kind: "pose", ref, geo: GEO },
    ]);
  });
});
