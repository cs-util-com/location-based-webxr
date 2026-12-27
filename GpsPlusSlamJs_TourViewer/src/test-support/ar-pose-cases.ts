/**
 * Test-only: the cases every test of an AR pose edit is asked over: each
 * kind and view of the placement table, a room with and without a stored
 * code, this visit's alignment turned 0 to 180 degrees from the code's,
 * and items of this visit, of an earlier one and of the opened file.
 */
import fc from "fast-check";
import { mintQrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-geo-pose-minting";
import {
  mintQrLevelFromWorld,
  type MintAlignmentInfo,
} from "gps-plus-slam-app-framework/ar/qr/qr-mint-level";
import type { TourBlockKind } from "gps-plus-slam-app-framework/ar/tour-kinds";
import type { TourObject } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { WEBXR_TO_NUE } from "gps-plus-slam-app-framework/ar/webxr-nue-basis";
import { createSlamAppStore } from "gps-plus-slam-app-framework/state";
import { NullStorageBackend } from "gps-plus-slam-app-framework/storage";
import { Matrix4, Quaternion, Vector3 } from "three";

import { objectPoseNue } from "../content-placement.js";
import {
  BLOCK_PLACEMENT,
  type ViewPlacement,
} from "../placement/placement-rows.js";
import { throughAlignment, type NuePose } from "../visit-anchoring.js";
import {
  CORRECTION_MAX_YAW_DEG,
  planVisitSettle,
  type SettleAlignmentInput,
  type VisitPlacement,
} from "../visit-settle.js";

// The geodesy is licence-gated; building a store activates it.
createSlamAppStore({ storageBackend: new NullStorageBackend() });

export const ZERO = { lat: 47.5, lon: 8.7 };
const NOW = "2026-12-22T10:00:00.000Z";
export const VISIT = 3;
const INFO: MintAlignmentInfo = {
  hasMatrix: true,
  sampleCount: 40,
  gpsAccuracyM: 5,
};

type Q = [number, number, number, number];
export interface Row {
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
export const ROWS: readonly Row[] = (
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
export const POSED = ROWS.filter((r) => r.posed);

export function yawQ(deg: number): Q {
  const half = (deg * Math.PI) / 360;
  return [0, Math.sin(half), 0, Math.cos(half)];
}

export function alignmentOf(yawDeg: number, t: readonly number[]): number[] {
  return new Matrix4()
    .compose(
      new Vector3(t[0], t[1], t[2]),
      new Quaternion(...yawQ(yawDeg)),
      new Vector3(1, 1, 1),
    )
    .toArray();
}

export function bearingGap(a: number, b: number): number {
  return Math.abs(((((a - b) % 360) + 540) % 360) - 180);
}

/** Where a geo stands, in metres of the zero's frame. */
export function worldOf(geo: TourObject["geo"]): Vector3 {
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

export const signed = (deg: number) =>
  fc.double({ min: -deg, max: deg, noNaN: true });
/** Two alignments of the same room: the one the stored code stands in,
 *  and this visit's, turned 0 to 180 degrees from it and off by metres.
 *  `trueOfRoom` is the one the settle must choose: the code's where
 *  `corrected`. */
export const room = fc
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
    return { trueOfRoom: corrected ? truth : visit, corrected, settle };
  });
export type Room = typeof room extends fc.Arbitrary<infer T> ? T : never;

/** A spot 0.5 to 50 m from the odometry origin. */
export const spot = fc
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
/** Where the item's pose comes from before the edit. "turned": this visit
 *  turned it and left it at its geo. */
export const before = fc.record({
  row: fc.constantFrom(...POSED),
  at: spot,
  own: facing,
  drawn: facing,
  placed: fc.constantFrom("room", "geo", "turned", "earlier visit", "none"),
});
export type Before = typeof before extends fc.Arbitrary<infer T> ? T : never;

/** One that stands at a spot of this visit's odometry. */
export const placedHere = before.filter(
  (b) => b.placed === "room" || b.placed === "geo",
);
/** A stored code corrects about a third of the visits drawn, and a facing
 *  counts for some kinds only: enough runs that each case comes up often. */
export const RUNS = { numRuns: 400 };

const VIEWPOINT = {
  position: [0, 1.6, 8],
  rotation: [0, 0, 0, 1],
  hfovDeg: 56,
  distanceM: 6,
};

/** The item and its placement as they stood. */
export function itemOf(b: Before): {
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
            ...(b.placed === "geo"
              ? { facing: "geo" }
              : b.placed === "turned"
                ? { facing: "room", place: "geo" }
                : { facing: "room" }),
          },
  };
}

/** The settle of a visit that ends right after the edit. */
export function settledAfter(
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
