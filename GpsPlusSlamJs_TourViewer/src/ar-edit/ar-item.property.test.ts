/**
 * Why these tests matter: the gestures work on numbers (a spot, a height, a
 * heading, a size) and the tour stores a geo and, for an item of this visit,
 * an odometry pose. If the numbers are not the pose the item is DRAWN at, it
 * jumps the moment a finger takes it, and what is written is that jump. So,
 * for every kind and view, with and without a stored code, alignments turned
 * 0 to 180 degrees from the code's, items 0.5 to 50 m away and standing in
 * this visit, an earlier one or the opened file: the pose given to the
 * gestures is the drawn one within 1 mm and 0.01 degrees, and a part is
 * offered only where the placement table has one.
 */
import fc from "fast-check";
import type { TourObject } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { describe, expect, it } from "vitest";

import { objectPoseNue } from "../content-placement.js";
import { headingOfGeo } from "../placement/geo-pose-rules.js";
import { BLOCK_PLACEMENT } from "../placement/placement-rows.js";
import {
  bearingGap,
  before,
  itemOf,
  POSED,
  room,
  ROWS,
  RUNS,
  signed,
  VISIT,
  yawQ,
  ZERO,
  type Before,
  type Room,
} from "../test-support/ar-pose-cases.js";
import { intoOdometry, type NuePose } from "../visit-anchoring.js";
import { arItemOf, overGround, type ArItem } from "./ar-item.js";

/** Where the item is drawn, in odometry: at its placement of this visit,
 *  else at its geo through the frame the previews hang it in. */
function drawnAt(r: Room, b: Before): NuePose {
  const { object, placement } = itemOf(b);
  if (placement?.visit === VISIT) return placement.local;
  const world = objectPoseNue(object.geo, ZERO);
  return intoOdometry(
    { position: world.positionNue, rotation: world.rotationNue },
    r.trueOfRoom,
  )!;
}

const itemIn = (r: Room, b: Before): ArItem | null =>
  arItemOf({ ...r.settle, ...itemOf(b) });

/** Every row that stands where its own pose says. */
const HELD = before.filter((b) => !b.row.viewpoint);

describe("the item as the gestures see it", () => {
  it("stands, over any ground, where it is drawn, facing as it is drawn", () => {
    fc.assert(
      fc.property(room, HELD, signed(3), (r, b, groundY) => {
        const item = itemIn(r, b)!;
        const pose = overGround(item, groundY);
        const { position, rotation } = drawnAt(r, b);
        const off = Math.hypot(
          pose.x - position[2],
          groundY + pose.liftM - position[1],
          -pose.z - position[0],
        );
        expect(off).toBeLessThan(1e-3);
        const { geo } = itemOf(b).object;
        const drawn = headingOfGeo({ ...geo, rotation: [...rotation] });
        expect(bearingGap(pose.headingDeg, drawn)).toBeLessThan(1e-2);
      }),
      RUNS,
    );
  });

  it("stands where the previews' own frame draws it, where that is not the settle's choice of now", () => {
    // Why: the previews keep an earlier item in the frame of the code
    // nearest it, set at that code's last sighting. The settle's choice of
    // the moment can be another one, and the item is not drawn there.
    fc.assert(
      fc.property(room, room, HELD, (r, frame, b) => {
        fc.pre(b.placed === "none" || b.placed === "earlier visit");
        const drawnThrough = frame.trueOfRoom;
        const item = arItemOf({ ...r.settle, ...itemOf(b), drawnThrough })!;
        const { position } = drawnAt(frame, b);
        expect(item.foot.x).toBeCloseTo(position[2], 3);
        expect(item.foot.z).toBeCloseTo(-position[0], 3);
      }),
      RUNS,
    );
  });
});

describe("which parts an item has", () => {
  const plain = (row: Before["row"], over: object = {}) => {
    const { object } = itemOf({
      row,
      at: [2, 0, 1],
      own: yawQ(10),
      drawn: yawQ(20),
      placed: "none",
    });
    return {
      visit: VISIT,
      alignment: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      zero: ZERO,
      mintedLevel: null,
      measurement: null,
      sighting: null,
      object: { ...object, ...over } as TourObject,
    };
  };

  // Why: a knob on what always faces the visitor, or a dot on what has no
  // size, takes a finger and then changes nothing.
  it.each(POSED.filter((r) => !r.viewpoint))(
    "$kind $view: the knob, the handle and the dots of its row alone",
    (row) => {
      const rows = BLOCK_PLACEMENT as unknown as Record<
        string,
        Record<
          string,
          {
            lifts: boolean;
            extent?: { field: string; min: number; max: number };
          }
        >
      >;
      const { lifts, extent } = rows[row.kind]![row.view]!;
      const bare = arItemOf(plain(row))!;
      expect(bare.turns).toBe(row.turns);
      expect(bare.lifts).toBe(lifts);
      // Its field is not set: nothing to size yet.
      expect(bare.sizes).toBe(false);
      expect(bare.sizeBounds).toEqual({ min: bare.sizeM, max: bare.sizeM });
      if (extent === undefined) return;
      const value = (extent.min + extent.max) / 2;
      const sized = arItemOf(plain(row, { [extent.field]: value }))!;
      expect(sized.sizes).toBe(true);
      expect(sized.sizeM).toBe(value);
      expect(sized.sizeBounds).toEqual({ min: extent.min, max: extent.max });
    },
  );

  // Why: a new pose of these shows nothing, so holding one would write a
  // change that nobody can see.
  it.each(ROWS.filter((r) => !r.posed || r.viewpoint))(
    "$kind $view (viewpoint: $viewpoint): nothing to hold",
    (row) => {
      expect(arItemOf(plain(row))).toBeNull();
    },
  );

  it("nothing to hold without an alignment or a zero, where the item stands at its geo", () => {
    const row = POSED.find((r) => r.kind === "model")!;
    expect(arItemOf({ ...plain(row), alignment: null })).toBeNull();
    expect(arItemOf({ ...plain(row), zero: null })).toBeNull();
  });
});
