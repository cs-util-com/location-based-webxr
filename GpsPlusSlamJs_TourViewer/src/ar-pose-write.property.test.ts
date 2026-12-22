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
 * - an item without a placement in this visit keeps having none after a
 *   turn or a lift.
 * They catch the visit's raw alignment used where the settle uses its own.
 */
import fc from "fast-check";
import { Matrix4, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
  mintQrLevelFromWorld,
  type MintAlignmentInfo,
} from "gps-plus-slam-app-framework/ar/qr/qr-mint-level";
import { mintQrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-geo-pose-minting";
import type { TourBlockKind } from "gps-plus-slam-app-framework/ar/tour-kinds";
import type { TourObject } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { WEBXR_TO_NUE } from "gps-plus-slam-app-framework/ar/webxr-nue-basis";
import { createSlamAppStore } from "gps-plus-slam-app-framework/state";
import { NullStorageBackend } from "gps-plus-slam-app-framework/storage";

import { writeArPose, type ArPoseChange } from "./ar-pose-write.js";
import { objectPoseNue } from "./content-placement.js";
import { headingOfGeo } from "./placement/geo-pose-rules.js";
import {
  BLOCK_PLACEMENT,
  type ViewPlacement,
} from "./placement/placement-rows.js";
import {
  intoOdometry,
  throughAlignment,
  type NuePose,
} from "./visit-anchoring.js";
import {
  CORRECTION_MAX_YAW_DEG,
  planVisitSettle,
  type SettleAlignmentInput,
  type VisitPlacement,
} from "./visit-settle.js";

// The geodesy is licence-gated; building a store activates it.
createSlamAppStore({ storageBackend: new NullStorageBackend() });

const ZERO = { lat: 47.5, lon: 8.7 };
const NOW = "2026-12-22T10:00:00.000Z";
const VISIT = 3;
const INFO: MintAlignmentInfo = {
  hasMatrix: true,
  sampleCount: 40,
  gpsAccuracyM: 5,
};

type Q = [number, number, number, number];
interface Row {
  readonly kind: TourBlockKind;
  readonly view: string;
  readonly posed: boolean;
  /** Turning it shows. */
  readonly turns: boolean;
  /** The item has a viewpoint. */
  readonly viewpoint: boolean;
}

/** Every (kind, view) of the block table; one lined up from its viewpoint
 *  with a viewpoint and without, where it is a plane that turns. */
const ROWS: readonly Row[] = (
  Object.entries(BLOCK_PLACEMENT) as [
    TourBlockKind,
    Record<string, ViewPlacement>,
  ][]
).flatMap(([kind, views]) =>
  Object.entries(views).flatMap(([view, { posed, turns, linedUp }]) => {
    const row = { kind, view, posed, turns, viewpoint: false };
    return linedUp === true
      ? [
          { ...row, viewpoint: true },
          { ...row, turns: true },
        ]
      : [row];
  }),
);
const POSED = ROWS.filter((r) => r.posed);

function yawQ(deg: number): Q {
  const half = (deg * Math.PI) / 360;
  return [0, Math.sin(half), 0, Math.cos(half)];
}

function alignmentOf(yawDeg: number, t: readonly number[]): number[] {
  return new Matrix4()
    .compose(
      new Vector3(t[0], t[1], t[2]),
      new Quaternion(...yawQ(yawDeg)),
      new Vector3(1, 1, 1),
    )
    .toArray();
}

function bearingGap(a: number, b: number): number {
  return Math.abs(((((a - b) % 360) + 540) % 360) - 180);
}

/** Where a geo stands, in metres of the zero's frame. */
function worldOf(geo: TourObject["geo"]): Vector3 {
  return new Vector3(...objectPoseNue(geo, ZERO).positionNue);
}

const LEVEL_ID = "code";
/** The code in odometry (raw WebXR), a poster on a wall. */
const CODE_ODOM = {
  position: [1, 1.4, -3] as [number, number, number],
  rotation: yawQ(35),
};
const CODE_LOCAL: NuePose = (() => {
  const m = new Matrix4()
    .copy(WEBXR_TO_NUE)
    .multiply(
      new Matrix4().compose(
        new Vector3(...CODE_ODOM.position),
        new Quaternion(...CODE_ODOM.rotation),
        new Vector3(1, 1, 1),
      ),
    );
  const p = new Vector3();
  const q = new Quaternion();
  m.decompose(p, q, new Vector3());
  return { position: [p.x, p.y, p.z], rotation: [q.x, q.y, q.z, q.w] };
})();

/** The code stored where `truth` puts it. */
function storedThrough(truth: number[]): { id: string; json: string } {
  const world = throughAlignment(CODE_LOCAL, truth)!;
  const minted = mintQrLevelFromWorld({
    world: {
      position: {
        x: world.position[0],
        y: world.position[1],
        z: world.position[2],
      },
      rotation: [...world.rotation],
    },
    zero: ZERO,
    alignment: INFO,
    sizeM: 0.18,
    nowIso: NOW,
  });
  if (!minted.ok) throw new Error("the code did not mint");
  return { id: LEVEL_ID, json: minted.json };
}

const signed = (deg: number) => fc.double({ min: -deg, max: deg, noNaN: true });
/** Two alignments of the same room: the one the stored code stands in,
 *  and this visit's, turned 0 to 180 degrees from it and off by metres.
 *  `trueOfRoom` is the one the settle must choose. */
const room = fc
  .record({
    truthYaw: signed(180),
    gapYaw: signed(180),
    shift: fc.tuple(signed(8), signed(1), signed(8)),
    withCode: fc.boolean(),
  })
  .map(({ truthYaw, gapYaw, shift: [n, u, e], withCode }) => {
    const truth = alignmentOf(truthYaw, [0, 400, 0]);
    // Turned about the code, so the code itself lies `shift` off (inside
    // the correction's bound) however far the two are turned.
    const code = throughAlignment(CODE_LOCAL, truth)!.position;
    const visit = new Matrix4()
      .makeTranslation(code[0] + n, code[1] + u, code[2] + e)
      .multiply(new Matrix4().makeRotationY((gapYaw * Math.PI) / 180))
      .multiply(new Matrix4().makeTranslation(-code[0], -code[1], -code[2]))
      .multiply(new Matrix4().fromArray(truth))
      .toArray();
    const settle: SettleAlignmentInput = {
      visit: VISIT,
      alignment: visit,
      zero: ZERO,
      mintedLevel: withCode ? storedThrough(truth) : null,
      measurement: null,
      sighting: withCode
        ? { text: "code", levelId: LEVEL_ID, odomPose: CODE_ODOM }
        : null,
      gpsAccuracyM: 10,
    };
    // A turn past the bound says the code is the wrong one: refused.
    const corrected =
      withCode && Math.abs(gapYaw) <= CORRECTION_MAX_YAW_DEG - 0.01;
    return { trueOfRoom: corrected ? truth : visit, settle };
  });
type Room = typeof room extends fc.Arbitrary<infer T> ? T : never;

/** A spot 0.5 to 50 m from the odometry origin. */
const spot = fc
  .tuple(
    fc.double({ min: 0.5, max: 50, noNaN: true }),
    fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
    signed(3),
  )
  .map(([r, a, up]): [number, number, number] => [
    r * Math.cos(a),
    up,
    r * Math.sin(a),
  ]);
/** A facing: a heading, tilted up to 60 degrees. */
const facing = fc.tuple(signed(180), signed(60)).map(([h, tilt]): Q => {
  const q = new Quaternion(...yawQ(-h)).multiply(
    new Quaternion().setFromAxisAngle(
      new Vector3(0, 0, 1),
      (tilt * Math.PI) / 180,
    ),
  );
  return [q.x, q.y, q.z, q.w];
});
/** Where the item's pose comes from before the edit. */
const before = fc.record({
  row: fc.constantFrom(...POSED),
  at: spot,
  own: facing,
  drawn: facing,
  placed: fc.constantFrom("room", "geo", "earlier visit", "none"),
});
type Before = typeof before extends fc.Arbitrary<infer T> ? T : never;

/** One placed in this visit. */
const placedHere = before.filter(
  (b) => b.placed === "room" || b.placed === "geo",
);
/** A stored code corrects about a third of the visits drawn, and a facing
 *  counts for some kinds only: enough runs that each case comes up often. */
const RUNS = { numRuns: 400 };

const VIEWPOINT = {
  position: [0, 1.6, 8],
  rotation: [0, 0, 0, 1],
  hfovDeg: 56,
  distanceM: 6,
};

/** The item and its placement as they stood. */
function itemOf(b: Before): {
  object: TourObject;
  placement: VisitPlacement | undefined;
} {
  const geo = mintQrGeoPose({
    worldNuePosition: { x: b.at[0], y: 400 + b.at[1], z: b.at[2] },
    worldNueRotation: [...b.own],
    zero: ZERO,
  });
  const local: NuePose = { position: b.at, rotation: b.drawn };
  return {
    object: {
      id: "it",
      kind: b.row.kind,
      view: b.row.view,
      createdAtIso: NOW,
      geo,
      ...(b.row.viewpoint ? { viewpoint: VIEWPOINT } : {}),
    } as unknown as TourObject,
    placement:
      b.placed === "none"
        ? undefined
        : {
            visit: b.placed === "earlier visit" ? VISIT - 1 : VISIT,
            local,
            facing: b.placed === "geo" ? "geo" : "room",
          },
  };
}

function write(r: Room, b: Before, change: ArPoseChange) {
  const item = itemOf(b);
  const written = writeArPose({ ...r.settle, ...item, change });
  if (written === null) throw new Error("refused");
  return { ...item, written };
}

/** The settle of a visit that ends right after the edit. */
function settledAfter(
  r: Room,
  object: TourObject,
  placement: VisitPlacement,
): TourObject {
  const plan = planVisitSettle({
    ...r.settle,
    placed: [{ object, placement }],
    alignmentInfo: INFO,
    nowIso: NOW,
  });
  return plan!.objects[0]!.object;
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
        fc.pre(b.row.turns);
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

  it("an item with no placement in this visit turns and lifts at its geo, and still has none", () => {
    // Why: it stands at its geo in AR, not at an odometry pose; giving it
    // one would hand it to the settle, which would move it by whatever the
    // GPS says today.
    fc.assert(
      fc.property(
        room,
        before,
        signed(400),
        signed(5),
        (r, b, turnDeg, liftM) => {
          fc.pre(b.placed === "none" || b.placed === "earlier visit");
          const lift = write(r, b, { liftM });
          const { geo } = lift.object;
          expect(lift.written.placement).toBeNull();
          expect(lift.written.object).toEqual({
            ...lift.object,
            geo: { ...geo, alt: geo.alt + liftM },
          });
          fc.pre(b.row.turns);
          const { written } = write(r, b, { turnDeg });
          expect(written.placement).toBeNull();
          const { lat, lon, alt } = written.object.geo;
          expect([lat, lon, alt]).toEqual([geo.lat, geo.lon, geo.alt]);
          expect(
            bearingGap(
              headingOfGeo(written.object.geo),
              headingOfGeo(geo) + turnDeg,
            ),
          ).toBeLessThan(1e-6);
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
