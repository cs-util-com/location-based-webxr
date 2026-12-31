/**
 * Why these tests matter: a gesture says where the finger let go, in the
 * numbers it worked on; the tour stores a geo and an odometry pose. One sign
 * or one alignment wrong in between, and the item lands metres off, or jumps
 * at the visit's end when the settle rebuilds the geo from the other half.
 * So, for every kind and view, with and without a stored code, alignments
 * turned 0 to 180 degrees from the code's, items 0.5 to 50 m away and
 * standing in this visit, an earlier one or the opened file: an edit written
 * and read back is the pose the finger left, and a visit that then ends
 * through another alignment puts the item where that alignment puts this
 * pose. A write for a part an item does not have, or of what it already is,
 * is none.
 */
import fc from "fast-check";
import type { TourObject } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { writeArPose } from "../ar-pose-write.js";
import { headingOfGeo } from "../placement/geo-pose-rules.js";
import { blockPlacement } from "../placement/placement-rows.js";
import {
  bearingGap,
  before,
  itemOf,
  room,
  RUNS,
  settledAfter,
  signed,
  VISIT,
  worldOf,
  type Before,
  type Room,
} from "../test-support/ar-pose-cases.js";
import type { ArGestureWriteHost } from "../ar-gesture-host.js";
import { throughAlignment } from "../visit-anchoring.js";
import type { VisitPlacement } from "../visit-settle.js";
import { editedPose, type ArEdit, type ArItemPose } from "./ar-gesture.js";
import {
  createArGestureWriter,
  type GestureGround,
} from "./ar-gesture-write.js";
import { arItemOf, overGround } from "./ar-item.js";

/** A tour of one item, written by the rules the page writes by. `plain`:
 *  no sighting put the item into the frame of the code that corrects the
 *  visit yet. */
function page(r: Room, b: Before, plain = false) {
  const start = itemOf(b);
  const extent = blockPlacement(b.row.kind, b.row.view)?.extent;
  let object = {
    ...start.object,
    ...(extent === undefined
      ? {}
      : { [extent.field]: (extent.min + extent.max) / 2 }),
  };
  let placement: VisitPlacement | undefined = start.placement;
  let writes = 0;
  const drawn = () => ({
    ...r.settle,
    object,
    placement,
    // In the frame of the code, where it corrects the visit.
    drawnThrough: r.corrected && !plain ? r.trueOfRoom : null,
  });
  const item = () => arItemOf(drawn());
  const host: ArGestureWriteHost = {
    drawn,
    refuses: () => false,
    editPose: (_id, change) => {
      const written = writeArPose({ ...r.settle, ...drawn(), change });
      if (written === null) return "refused";
      writes += 1;
      object = written.object;
      // As the page does: a turn in a code's frame takes the placement away,
      // and one that stayed would be drawn on, without the turn.
      if (written.unplaced === true) placement = undefined;
      else placement = written.placement ?? placement;
      return "written";
    },
  };
  const write = createArGestureWriter({
    host,
    commands: {
      scene: (edit) => {
        writes += 1;
        if (edit.kind !== "extent") throw new Error("not a size");
        object = { ...object, [extent!.field]: edit.value };
        return "written";
      },
    },
  });
  return {
    write: (edit: ArEdit, on: GestureGround) => write("it", edit, on),
    pose: (on: GestureGround) => overGround(item()!, on),
    item,
    writes: () => writes,
    now: () => ({ object, placement }),
  };
}

/** What stands where its own pose says. */
const HELD = before.filter((b) => !b.row.viewpoint);
/** An edit of each kind, as the machine gives them: a spot within 30 m, any
 *  heading, a height over the ground, a size. */
const EDIT = fc.record({
  kind: fc.constantFrom("move", "turn", "lift", "size"),
  x: signed(30),
  z: signed(30),
  headingDeg: fc.double({ min: 0, max: 359.99, noNaN: true }),
  liftM: fc.double({ min: -3, max: 8, noNaN: true }),
  share: fc.double({ min: 0, max: 1, noNaN: true }),
});
/** A ground, and how the drawing stands at its item's pose. */
const GROUND: fc.Arbitrary<Required<Omit<GestureGround, "risesM">>> = fc.record(
  {
    groundY: signed(2),
    edgeM: fc.constantFrom(0, -0.4, 0.1),
    scale: fc.constantFrom(1, 2.5),
  },
);
const FLOOR = { groundY: 0, edgeM: 0 };
function editFrom(
  e: typeof EDIT extends fc.Arbitrary<infer T> ? T : never,
  bounds: { min: number; max: number },
): ArEdit {
  switch (e.kind) {
    case "move":
      return { kind: "move", x: e.x, z: e.z };
    case "turn":
      return { kind: "turn", headingDeg: e.headingDeg };
    case "lift":
      return { kind: "lift", liftM: e.liftM };
    case "size":
      return {
        kind: "size",
        sizeM: bounds.min + e.share * (bounds.max - bounds.min),
      };
  }
}
const CAN = {
  move: null,
  turn: "turns",
  lift: "lifts",
  size: "sizes",
} as const;

function expectSame(a: ArItemPose, b: ArItemPose): void {
  expect(Math.hypot(a.x - b.x, a.z - b.z, a.liftM - b.liftM)).toBeLessThan(
    1e-3,
  );
  expect(bearingGap(a.headingDeg, b.headingDeg)).toBeLessThan(1e-2);
  expect(a.sizeM).toBeCloseTo(b.sizeM, 9);
}

describe("a gesture's edit, written and read back", () => {
  it("is the pose the finger left, for what the item has; else nothing is written", () => {
    fc.assert(
      fc.property(
        room,
        HELD,
        EDIT,
        GROUND,
        fc.boolean(),
        (r, b, e, on, plain) => {
          const p = page(r, b, plain);
          const item = p.item()!;
          const start = p.pose(on);
          const edit = editFrom(e, item.sizeBounds);
          const need = CAN[edit.kind];
          const wrote = p.write(edit, on);
          const can = need === null || item[need];
          expect(can || (wrote === "unchanged" && p.writes() === 0)).toBe(true);
          fc.pre(can && wrote !== "unchanged");
          expect(wrote).toBe("written");
          const now = p.pose(on);
          const wanted = editedPose(start, edit);
          const byCompass = b.placed !== "room" && b.placed !== "turned";
          const throughAnother = b.placed === "geo" || (plain && r.corrected);
          if (edit.kind !== "move" || !byCompass || !throughAnother) {
            expectSame(now, wanted);
            return;
          }
          // One that faces by its compass keeps that heading, and is drawn at
          // it through what the settle would choose NOW: where that is not
          // what it was drawn through, the item turns as the move is written.
          const { object, placement } = p.now();
          const { rotation } = throughAlignment(
            placement!.local,
            r.trueOfRoom,
          )!;
          expect(
            bearingGap(
              headingOfGeo(object.geo),
              headingOfGeo({ ...object.geo, rotation: [...rotation] }),
            ),
          ).toBeLessThan(1e-2);
          expectSame(now, { ...wanted, headingDeg: now.headingDeg });
        },
      ),
      RUNS,
    );
  });

  // Why: the visitor has no scanned mesh. What the record says of the ground is
  // all there is to cut the item by, and it must be the ground the creator saw.
  it("tells the ground of an item that is pushed into it, and none else, through the visit's end", () => {
    fc.assert(
      fc.property(room, room, HELD, EDIT, GROUND, (r, end, b, e, on) => {
        const p = page(r, b);
        const down = p.write({ kind: "lift", liftM: e.liftM }, on);
        fc.pre(down === "written");
        const { groundM, foot } = p.item()!;
        expect(groundM === null).toBe(e.liftM >= 0);
        if (groundM === null) return;
        expect(foot.y + groundM * on.scale).toBeCloseTo(on.groundY, 3);
        // A move or a turn takes the depth along, up a slope as well.
        const { x, z } = p.pose(on);
        p.write({ kind: "move", x: x + 2, z }, { ...on, risesM: 0.4 });
        p.write({ kind: "turn", headingDeg: e.headingDeg }, on);
        const moved = p.item()!;
        expect(moved.groundM).toBe(groundM);
        expect(moved.foot.y).toBeCloseTo(foot.y + 0.4, 3);
        const { object, placement } = p.now();
        const settled = settledAfter(end, object, placement!);
        expect(settled.groundM).toBe(groundM);
      }),
      RUNS,
    );
  });

  it("is what the visit's end settles, through whatever alignment it ends with", () => {
    fc.assert(
      fc.property(room, room, HELD, EDIT, (r, end, b, e) => {
        const p = page(r, b);
        const edit = editFrom(e, p.item()!.sizeBounds);
        fc.pre(p.write(edit, FLOOR) === "written");
        const left = p.pose(FLOOR);
        const { object, placement } = p.now();
        // An item without a placement of this visit keeps its geo: the
        // settle has nothing of it to rebuild.
        fc.pre(placement?.visit === VISIT);
        const settled = settledAfter(end, object, placement);
        const stays = placement.place === "geo";
        const there = throughAlignment(
          {
            position: [-left.z, left.liftM, left.x],
            rotation: placement.local.rotation,
          },
          end.trueOfRoom,
        )!;
        expect(
          worldOf(settled.geo).distanceTo(
            // A turn alone leaves the item at its geo.
            stays ? worldOf(object.geo) : new Vector3(...there.position),
          ),
        ).toBeLessThan(5e-3);
        // It faces the room as the finger left it once a finger turned it;
        // before that it may keep its compass heading.
        fc.pre(placement.facing === "room");
        expect(
          bearingGap(
            headingOfGeo(settled.geo),
            headingOfGeo({ ...settled.geo, rotation: [...there.rotation] }),
          ),
        ).toBeLessThan(1e-2);
      }),
      RUNS,
    );
  });

  // Why: the commands have reasons of their own to refuse a size, such as a
  // tour that does not take it. Told that it was written, the page would leave
  // the item drawn at a size the tour does not have.
  it.each(["written", "refused"] as const)(
    "is told as the commands ended it, for a size: %s",
    (outcome) => {
      const object: TourObject = {
        id: "it",
        kind: "picture",
        view: "plane",
        geo: { lat: 48, lon: 11, alt: 500, rotation: [0, 0, 0, 1] },
        createdAtIso: "2026-01-01T00:00:00.000Z",
        image: "it",
        imageAsset: { id: "it", path: "content/it.jpg", kind: "image" },
        widthM: 1,
      };
      const write = createArGestureWriter({
        host: {
          drawn: () => ({
            visit: VISIT,
            alignment: null,
            zero: null,
            object,
            placement: {
              visit: VISIT,
              local: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
              facing: "room",
            },
            drawnThrough: null,
          }),
          refuses: () => false,
          editPose: () => "refused",
        },
        commands: { scene: () => outcome },
      });
      expect(write("it", { kind: "size", sizeM: 2 }, FLOOR)).toBe(outcome);
    },
  );

  // Why: a finger that comes back to where it began is no wish, and a step
  // of the tour, a log entry and an Undo for it would hide the last real one.
  it("is nothing where it changes nothing, all the way round included", () => {
    fc.assert(
      fc.property(room, HELD, GROUND, (r, b, on) => {
        const p = page(r, b);
        const { x, z, liftM, headingDeg, sizeM } = p.pose(on);
        for (const edit of [
          { kind: "move", x, z },
          { kind: "turn", headingDeg },
          { kind: "turn", headingDeg: headingDeg + 359.9999 },
          { kind: "lift", liftM },
          { kind: "size", sizeM },
        ] satisfies ArEdit[]) {
          expect(p.write(edit, on)).toBe("unchanged");
        }
        expect(p.writes()).toBe(0);
      }),
      RUNS,
    );
  });
});
