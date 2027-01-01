/**
 * Why these tests matter: an edit in AR writes an item's pose twice, as
 * the geo the tour stores and as the odometry placement the visit's settle
 * rebuilds that geo from. Written apart, they disagree: a pose in the geo
 * alone is lost at the settle, and one composed through the visit's raw
 * alignment lands off by the code correction (tens of metres and degrees
 * in the field) as soon as the visit saw a stored code. So, for every kind
 * and view of the placement table, alignments turned 0 to 180 degrees from
 * the code's, items 0.5 to 50 m from the zero, with and without a stored
 * code:
 * - the written geo is, bit for bit, what the settle makes of the written
 *   placement through its own choice of alignment;
 * - a move lands on the spot where the CODE says it is, facing as before;
 * - a turn turns what the creator sees by exactly that much, and makes the
 *   facing the room's;
 * - a lift changes the height only;
 * - an item that stands at its geo stays there, to the bit, through a turn
 *   and through whatever the visit's end settles; a turn made against the
 *   room is settled with the room, one made in a code's frame is in the
 *   tour's own coordinates already.
 * They catch the visit's raw alignment used where the settle uses its own.
 */
import fc from "fast-check";
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { writeArPose, type ArPoseChange } from "./ar-pose-write.js";
import type { TourObject } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { drawnInVisit } from "./visit-drawn-pose.js";
import { headingOfGeo } from "./placement/geo-pose-rules.js";
import {
  alignmentOf,
  bearingGap,
  before,
  itemOf,
  placedHere,
  POSED,
  room,
  ROWS,
  RUNS,
  settledAfter,
  signed,
  spot,
  VISIT,
  worldOf,
  yawQ,
  ZERO,
  type Before,
  type Room,
  type Row,
} from "./test-support/ar-pose-cases.js";
import { intoOdometry, throughAlignment } from "./visit-anchoring.js";
import type { SettleAlignmentInput } from "./visit-settle.js";

type Q = [number, number, number, number];
/** An item that stands at its geo, turned in this visit already or not. */
const atItsGeo = before.filter(
  (b) => b.placed !== "room" && b.placed !== "geo",
);

/** `drawnThrough`: the code's frame it hangs in; without, the plain one. */
function write(
  r: Room,
  b: Before,
  change: ArPoseChange,
  drawnThrough: readonly number[] | null = null,
) {
  const item = itemOf(b);
  const written = writeArPose({ ...r.settle, ...item, drawnThrough, change });
  if (written === null) throw new Error("refused");
  return { ...item, written };
}

describe("writeArPose, over every kind and view that stands in the world", () => {
  it("writes the geo the settle makes of the placement it writes, bit for bit", () => {
    fc.assert(
      fc.property(
        room,
        before,
        fc.oneof(
          spot.map((position): ArPoseChange => ({ to: { position } })),
          signed(400).map((turnDeg): ArPoseChange => ({ turnDeg })),
          signed(5).map((liftM): ArPoseChange => ({ liftM })),
        ),
        (r, b, change) => {
          fc.pre(!("turnDeg" in change) || b.row.turns);
          const { written } = write(r, b, change);
          fc.pre(written.placement !== null);
          expect(settledAfter(r, written.object, written.placement)).toEqual(
            written.object,
          );
        },
      ),
      RUNS,
    );
  });

  it("a move lands where the code says the spot is, with a placement of this visit", () => {
    fc.assert(
      fc.property(room, before, spot, (r, b, position) => {
        const { written } = write(r, b, { to: { position } });
        const there = throughAlignment(
          { position, rotation: [0, 0, 0, 1] },
          r.trueOfRoom,
        )!;
        expect(
          worldOf(written.object.geo).distanceTo(
            new Vector3(...there.position),
          ),
        ).toBeLessThan(5e-3);
        expect(written.placement?.visit).toBe(VISIT);
        expect(written.placement?.local.position).toEqual(position);
      }),
      RUNS,
    );
  });

  it("a move keeps the facing: the room's where the item faces the room of this visit, else its compass heading", () => {
    fc.assert(
      fc.property(room, before, spot, (r, b, position) => {
        const { object, placement, written } = write(r, b, {
          to: { position },
        });
        const rooms = placement?.visit === VISIT && placement.facing === "room";
        const { local, facing } = written.placement!;
        const { geo } = written.object;
        expect(facing).toBe(rooms ? "room" : "geo");
        const kept = rooms ? local : geo;
        expect(kept.rotation).toEqual(rooms ? b.drawn : object.geo.rotation);
        // What the creator sees is what is stored.
        const { rotation } = throughAlignment(local, r.trueOfRoom)!;
        expect(
          bearingGap(
            headingOfGeo(geo),
            headingOfGeo({ ...geo, rotation: [...rotation] }),
          ),
        ).toBeLessThan(1e-3);
      }),
      RUNS,
    );
  });

  it("a turn turns what the creator sees by exactly that much, in place, and faces the room from then on", () => {
    fc.assert(
      fc.property(room, placedHere, signed(400), (r, b, turnDeg) => {
        fc.pre(b.row.turns);
        const { object, placement, written } = write(r, b, { turnDeg });
        const { local } = placement!;
        expect(written.placement?.facing).toBe("room");
        expect(written.placement?.local.position).toEqual(local.position);
        const { rotation } = throughAlignment(local, r.trueOfRoom)!;
        const was = headingOfGeo({ ...object.geo, rotation: [...rotation] });
        expect(
          bearingGap(headingOfGeo(written.object.geo), was + turnDeg),
        ).toBeLessThan(1e-3);
      }),
      RUNS,
    );
  });

  it("a lift changes the height only", () => {
    fc.assert(
      fc.property(room, placedHere, signed(5), (r, b, liftM) => {
        const { object, placement, written } = write(r, b, { liftM });
        const here = placement!;
        const [n, u, e] = here.local.position;
        expect(written.placement).toEqual({
          ...here,
          local: { ...here.local, position: [n, u + liftM, e] },
        });
        const flat = settledAfter(r, object, here);
        const lifted = worldOf(written.object.geo).sub(worldOf(flat.geo));
        expect(lifted.distanceTo(new Vector3(0, liftM, 0))).toBeLessThan(5e-3);
        expect(written.object.geo.rotation).toEqual(flat.geo.rotation);
      }),
      RUNS,
    );
  });

  it("a lift of an item that stands at its geo changes that height, and leaves it the placement it has", () => {
    // Why: a placement at an odometry spot would hand its place to the
    // settle, which would move it by whatever the GPS says today.
    fc.assert(
      fc.property(room, atItsGeo, signed(5), (r, b, liftM) => {
        const { object, written } = write(r, b, { liftM });
        const { geo } = object;
        expect(written.placement).toBeNull();
        expect(written.object).toEqual({
          ...object,
          geo: { ...geo, alt: geo.alt + liftM },
        });
      }),
      RUNS,
    );
  });

  it("a turn in a code's frame turns the heading seen there by that much, and leaves no placement", () => {
    // Why: that frame is the tour's own, corrected already; settled once
    // more, the heading would take the visit's error a second time. One
    // turned plainly before is seen through the frame with that heading, and
    // a placement kept would turn it by what another code differs.
    fc.assert(
      fc.property(room, atItsGeo, signed(400), (r, b, turnDeg) => {
        fc.pre(b.row.turns);
        const { object, placement, written } = write(
          r,
          b,
          { turnDeg },
          r.trueOfRoom,
        );
        const { geo } = object;
        const turned = b.placed === "turned";
        expect(written.placement).toBeNull();
        expect(written.unplaced === true).toBe(turned);
        const seen = turned
          ? {
              ...geo,
              rotation: [
                ...throughAlignment(placement!.local, r.trueOfRoom)!.rotation,
              ] as Q,
            }
          : geo;
        const { lat, lon, alt } = written.object.geo;
        expect([lat, lon, alt]).toEqual([geo.lat, geo.lon, geo.alt]);
        expect(
          bearingGap(
            headingOfGeo(written.object.geo),
            headingOfGeo(seen) + turnDeg,
          ),
        ).toBeLessThan(turned ? 1e-3 : 1e-6);
      }),
      RUNS,
    );
  });

  // Why: such a turn was written as a difference of the geo's heading and
  // never looked at again. Early in a visit the alignment can be tens of
  // degrees off, so a sign turned flush with its wall stood crooked by that
  // much for every visitor.
  it("a turn of an item drawn plainly at its geo faces the room, through whatever alignment the visit ends with, and never moves it", () => {
    fc.assert(
      fc.property(room, room, atItsGeo, signed(400), (r, end, b, turnDeg) => {
        fc.pre(b.row.turns);
        const { object, placement, written } = write(r, b, { turnDeg });
        const { geo } = object;
        const stands = [geo.lat, geo.lon, geo.alt];
        const here = written.placement!;
        expect(here).toMatchObject({ facing: "room", place: "geo" });
        const placeOf = (o: TourObject) => [o.geo.lat, o.geo.lon, o.geo.alt];
        expect(placeOf(written.object)).toEqual(stands);
        // Turned by that much from the way it was drawn.
        const compass = (rotation: readonly number[]) =>
          headingOfGeo({ ...geo, rotation: [...rotation] as Q });
        const drawn = drawnInVisit({
          ...r.settle,
          object,
          placement,
          drawnThrough: null,
        })!;
        expect(
          bearingGap(
            compass(here.local.rotation),
            compass(drawn.rotation) + turnDeg,
          ),
        ).toBeLessThan(1e-3);
        const settled = settledAfter(end, written.object, here);
        expect(placeOf(settled)).toEqual(stands);
        const { rotation } = throughAlignment(here.local, end.trueOfRoom)!;
        expect(
          bearingGap(headingOfGeo(settled.geo), compass(rotation)),
        ).toBeLessThan(1e-3);
      }),
      RUNS,
    );
  });

  // Why: the placement holds a heading only until a move gives it a spot.
  // A place left at the geo then would throw the move away at the settle;
  // a heading lost would leave the sign as it was before the turn.
  it("a move after such a turn keeps the turn, and stands at its spot like any other", () => {
    fc.assert(
      fc.property(
        room,
        atItsGeo,
        signed(400),
        spot,
        (r, b, turnDeg, position) => {
          fc.pre(b.row.turns);
          const turned = write(r, b, { turnDeg }).written;
          const moved = writeArPose({
            ...r.settle,
            object: turned.object,
            placement: turned.placement!,
            change: { to: { position } },
          })!;
          const { rotation } = turned.placement!.local;
          expect(moved.placement).toEqual({
            visit: VISIT,
            local: { position, rotation },
            facing: "room",
          });
          const there = throughAlignment({ position, rotation }, r.trueOfRoom)!;
          expect(
            worldOf(moved.object.geo).distanceTo(
              new Vector3(...there.position),
            ),
          ).toBeLessThan(5e-3);
        },
      ),
      RUNS,
    );
  });
});

describe("writeArPose refuses, writing nothing", () => {
  const plain: SettleAlignmentInput = {
    visit: VISIT,
    alignment: alignmentOf(20, [0, 400, 0]),
    zero: ZERO,
    mintedLevel: null,
    measurement: null,
    sighting: null,
  };
  const at = (row: Row, placed: Before["placed"]) =>
    itemOf({ row, at: [2, 0, 1], own: yawQ(10), drawn: yawQ(20), placed });
  const TO: ArPoseChange = { to: { position: [1, 0, 1] } };

  // Why: a card stands nowhere in the world, so a pose edit of it would
  // change what nobody can see.
  it.each(ROWS.filter((r) => !r.posed))(
    "any change of $kind.$view, which the world does not show",
    (row) => {
      for (const change of [TO, { turnDeg: 10 }, { liftM: 1 }]) {
        expect(
          writeArPose({ ...plain, ...at(row, "room"), change }),
        ).toBeNull();
      }
    },
  );

  // Why: what always faces the visitor has no turn to change; writing one
  // would store a rotation nothing draws.
  it.each(POSED.filter((r) => !r.turns))(
    "a turn of $kind.$view, which always faces the visitor",
    (row) => {
      for (const placed of ["room", "none"] as const) {
        expect(
          writeArPose({ ...plain, ...at(row, placed), change: { turnDeg: 9 } }),
        ).toBeNull();
      }
    },
  );

  // Why: a gesture's arithmetic can give NaN; written, it would lose the
  // item's place for good.
  it("a turn or a lift by no finite number, and a move or a placed edit without an alignment or a zero", () => {
    const row = POSED.find((r) => r.kind === "model")!;
    for (const change of [
      { turnDeg: Number.NaN },
      { liftM: Number.POSITIVE_INFINITY },
    ]) {
      expect(writeArPose({ ...plain, ...at(row, "none"), change })).toBeNull();
      expect(writeArPose({ ...plain, ...at(row, "room"), change })).toBeNull();
    }
    for (const gone of [{ alignment: null }, { zero: null }]) {
      for (const change of [TO, { turnDeg: 10 }, { liftM: 1 }]) {
        expect(
          writeArPose({ ...plain, ...gone, ...at(row, "geo"), change }),
        ).toBeNull();
      }
      // It is turned against the room, which there is none of.
      expect(
        writeArPose({
          ...plain,
          ...gone,
          ...at(row, "none"),
          change: { turnDeg: 10 },
        }),
      ).toBeNull();
    }
  });
});

// `intoOdometry` is what a placement is drawn through: pinned here so a
// change of its convention shows beside the poses it makes.
it("draws a moved item with no turn of its own facing its geo heading", () => {
  const row = POSED.find((r) => r.kind === "model")!;
  const alignment = alignmentOf(50, [0, 400, 0]);
  const { object } = itemOf({
    row,
    at: [2, 0, 1],
    own: yawQ(-70),
    drawn: yawQ(0),
    placed: "none",
  });
  const written = writeArPose({
    visit: VISIT,
    alignment,
    zero: ZERO,
    mintedLevel: null,
    measurement: null,
    sighting: null,
    object,
    change: { to: { position: [4, 0, 4] } },
  })!;
  const expected = intoOdometry(
    { position: [0, 0, 0], rotation: yawQ(-70) },
    alignment,
  )!.rotation;
  written.placement!.local.rotation.forEach((v, i) => {
    expect(v).toBeCloseTo(expected[i]!, 9);
  });
});
