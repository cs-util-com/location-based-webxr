/**
 * Why these tests matter: the settle rebuilds an AR-placed object's geo
 * from its odometry pose, and with it its facing. Which views turn is the
 * placement rows' to say (`placement-rows.ts`), not the settle's own
 * guess: a settle that wrote the identity for every short text made a pin
 * or a sign turned in the editor, then moved in AR, lose its turn, and it
 * turned the facing views of other kinds by an alignment nothing draws.
 * And where a turning view's facing comes from is its placement's to say:
 * the room (its odometry rotation) or the compass (its own geo). Swept
 * over every kind and view of `BLOCK_PLACEMENT`, any alignment and objects
 * 0.5 to 50 m from the zero:
 * - a turning view facing the room keeps its heading through a settle with
 *   the alignment it was placed through, and turns by exactly the yaw
 *   between two alignments otherwise;
 * - one facing a compass heading keeps its rotation and its heading bit
 *   for bit through any alignment, and stands where the room says;
 * - a facing view ends with the identity, whatever its placement says;
 * - an object placed through the placement rule (`intoOdometry`), then
 *   settled through the same alignment, has the geo it was minted with.
 */
import fc from "fast-check";
import { Matrix4, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { mintQrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-geo-pose-minting";
import type { TourBlockKind } from "gps-plus-slam-app-framework/ar/tour-kinds";
import type { TourObject } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { createSlamAppStore } from "gps-plus-slam-app-framework/state";
import { NullStorageBackend } from "gps-plus-slam-app-framework/storage";

import { mintPin } from "./content-placement.js";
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
import { planMove, type FacingSource } from "./visit-settle.js";

// The geodesy is licence-gated; building a store activates it.
createSlamAppStore({ storageBackend: new NullStorageBackend() });

const ZERO = { lat: 47.5, lon: 8.7 };
const NOW = "2026-12-21T10:00:00.000Z";

type Q = [number, number, number, number];

/** A kind in a view, whether turning it shows, and what else it carries. */
type RowCase = readonly [TourBlockKind, string, boolean, object];

const VIEWPOINT = {
  position: [0, 1.6, 8],
  rotation: [0, 0, 0, 1],
  hfovDeg: 56,
  distanceM: 6,
};

/** Every (kind, view) of the block table; one lined up from its viewpoint
 *  with a viewpoint and without, where it is a plane that turns. */
const ROWS: readonly RowCase[] = (
  Object.entries(BLOCK_PLACEMENT) as [
    TourBlockKind,
    Record<string, ViewPlacement>,
  ][]
).flatMap(([kind, views]) =>
  Object.entries(views).flatMap(([view, row]): RowCase[] =>
    row.linedUp === true
      ? [
          [kind, view, row.turns, { viewpoint: VIEWPOINT }],
          [kind, view, true, {}],
        ]
      : [[kind, view, row.turns, {}]],
  ),
);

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

/** An object of `kind` in `view` standing at `geo`: the settle reads only
 *  its kind, its view, its viewpoint and its geo. */
function objectOf(
  kind: TourBlockKind,
  view: string,
  geo: TourObject["geo"],
  extra: object = {},
): TourObject {
  return {
    id: "it",
    kind,
    view,
    createdAtIso: NOW,
    geo,
    ...extra,
  } as unknown as TourObject;
}

/** The object settled from `local` through `alignment` (no code seen:
 *  the plain visit alignment). */
function settled(
  object: TourObject,
  local: NuePose,
  alignment: number[],
  facing: FacingSource = "room",
): TourObject {
  const moved = planMove({
    visit: 1,
    alignment,
    zero: ZERO,
    mintedLevel: null,
    measurement: null,
    sighting: null,
    object,
    local,
    facing,
  });
  if (moved === null) throw new Error("the settle refused");
  return moved.object;
}

/** The smallest turn between two bearings, degrees. */
function bearingGap(a: number, b: number): number {
  return Math.abs(((((a - b) % 360) + 540) % 360) - 180);
}

const row = fc.constantFrom(...ROWS);
const yaw = fc.double({ min: -180, max: 180, noNaN: true });
/** A world spot 0.5 to 50 m from the zero, up to 5 m up or down. */
const spot = fc
  .tuple(
    fc.double({ min: 0.5, max: 50, noNaN: true }),
    fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
    fc.double({ min: -5, max: 5, noNaN: true }),
  )
  .map(([r, a, up]) => [r * Math.cos(a), up, r * Math.sin(a)] as const);
/** A facing: a heading, tilted up to 60 degrees about east. */
const facing = fc
  .tuple(yaw, fc.double({ min: -60, max: 60, noNaN: true }))
  .map(([h, tilt]): Q => {
    const q = new Quaternion(...yawQ(-h)).multiply(
      new Quaternion().setFromAxisAngle(
        new Vector3(0, 0, 1),
        (tilt * Math.PI) / 180,
      ),
    );
    return [q.x, q.y, q.z, q.w];
  });
const offset = fc.tuple(
  fc.double({ min: -100, max: 100, noNaN: true }),
  fc.double({ min: 380, max: 420, noNaN: true }),
  fc.double({ min: -100, max: 100, noNaN: true }),
);

/** `world` minted, then brought into odometry through `alignment`. */
function placedThrough(world: NuePose, alignment: number[]) {
  const geo = mintQrGeoPose({
    worldNuePosition: {
      x: world.position[0],
      y: world.position[1],
      z: world.position[2],
    },
    worldNueRotation: [...world.rotation],
    zero: ZERO,
  });
  const local = intoOdometry(world, alignment);
  if (local === null) throw new Error("no odometry pose");
  return { geo, local };
}

describe("the settle's one turning rule, over every kind and view", () => {
  it("keeps a turning view's heading through a settle with the same alignment, and gives a facing view the identity", () => {
    fc.assert(
      fc.property(
        row,
        spot,
        facing,
        yaw,
        offset,
        ([kind, view, turns, extra], at, rotation, alignYaw, t) => {
          const alignment = alignmentOf(alignYaw, t);
          const world = { position: at, rotation } as NuePose;
          const { geo, local } = placedThrough(world, alignment);
          const object = objectOf(kind, view, geo, extra);
          const after = settled(object, local, alignment);
          // A turning view keeps its heading; a facing view's rotation is
          // the identity (w = +-1). One assertion carries both.
          const r = after.geo.rotation ?? [0, 0, 0, 1];
          const miss = turns
            ? bearingGap(headingOfGeo(after.geo), headingOfGeo(geo)) / 1e-6
            : Math.abs(Math.abs(r[3]) - 1) / 5e-13;
          expect(
            miss,
            `${kind}.${view} (turns: ${String(turns)})`,
          ).toBeLessThan(1);
        },
      ),
    );
  });

  it("turns a turning view by exactly the yaw between two alignments", () => {
    fc.assert(
      fc.property(
        row.filter(([, , turns]) => turns),
        spot,
        facing,
        yaw,
        yaw,
        offset,
        ([kind, view, , extra], at, rotation, yaw1, yaw2, t) => {
          const a1 = alignmentOf(yaw1, t);
          const a2 = alignmentOf(yaw2, t);
          const world = { position: at, rotation } as NuePose;
          const { geo, local } = placedThrough(world, a1);
          const object = objectOf(kind, view, geo, extra);
          const after = settled(object, local, a2);
          // A turn of +y about up moves a bearing by -y (north towards
          // west): the heading follows the alignment's yaw back.
          const expected = headingOfGeo(geo) - (yaw2 - yaw1);
          expect(bearingGap(headingOfGeo(after.geo), expected)).toBeLessThan(
            1e-6,
          );
        },
      ),
    );
  });

  it("settles a new pin, placed through the placement rule, to the geo it was minted with", () => {
    fc.assert(
      fc.property(spot, yaw, offset, (at, alignYaw, t) => {
        const alignment = alignmentOf(alignYaw, t);
        // Today's pin: the reticle's world spot, minted with no turn.
        const pin = mintPin({
          id: "p",
          label: "p",
          worldNuePosition: { x: at[0], y: at[1], z: at[2] },
          zero: ZERO,
          nowIso: NOW,
        })!;
        const local = intoOdometry(
          { position: at, rotation: [0, 0, 0, 1] },
          alignment,
        )!;
        const after = settled(pin, local, alignment);
        expect(after.geo.lat).toBeCloseTo(pin.geo.lat, 10);
        expect(after.geo.lon).toBeCloseTo(pin.geo.lon, 10);
        expect(after.geo.alt).toBeCloseTo(pin.geo.alt, 6);
        expect(
          bearingGap(headingOfGeo(after.geo), headingOfGeo(pin.geo)),
        ).toBeLessThan(1e-6);
        expect(Math.abs((after.geo.rotation ?? [0, 0, 0, 1])[3])).toBeCloseTo(
          1,
          12,
        );
      }),
    );
  });

  it("keeps a compass heading bit for bit through any alignment, for a turning view; a facing view still gets the identity", () => {
    // Why: a new pin's north and a moved item's heading say nothing about
    // the room, so the odometry rotation beside them (what the preview is
    // drawn with, here any rotation at all) must not reach the geo. A
    // hosted item may carry a heading and no rotation: kept so.
    fc.assert(
      fc.property(
        row,
        spot,
        facing,
        facing,
        yaw,
        offset,
        fc.boolean(),
        (
          [kind, view, turns, extra],
          at,
          own,
          drawn,
          alignYaw,
          t,
          headingOnly,
        ) => {
          const alignment = alignmentOf(alignYaw, t);
          const { geo: full } = placedThrough(
            { position: at, rotation: own },
            alignment,
          );
          const geo: TourObject["geo"] = headingOnly
            ? {
                lat: full.lat,
                lon: full.lon,
                alt: full.alt,
                headingDeg: headingOfGeo(full),
              }
            : full;
          const local: NuePose = { position: [3, 1, -2], rotation: drawn };
          const object = objectOf(kind, view, geo, extra);
          const after = settled(object, local, alignment, "geo").geo;
          const rigid = settled(object, local, alignment).geo;
          expect([after.lat, after.lon, after.alt]).toEqual([
            rigid.lat,
            rigid.lon,
            rigid.alt,
          ]);
          const { rotation, headingDeg } = turns ? geo : rigid;
          expect(after.rotation).toEqual(rotation);
          expect(after.headingDeg).toEqual(headingDeg);
        },
      ),
    );
  });

  it("settles a photo placed at its camera pose to the geo it was minted with", () => {
    fc.assert(
      fc.property(spot, facing, yaw, offset, (at, rotation, alignYaw, t) => {
        const alignment = alignmentOf(alignYaw, t);
        const camera = { position: at, rotation } as NuePose;
        const { geo, local } = placedThrough(camera, alignment);
        const after = settled(
          objectOf("picture", "plane", geo),
          local,
          alignment,
        );
        expect(after.geo.lat).toBeCloseTo(geo.lat, 10);
        expect(after.geo.lon).toBeCloseTo(geo.lon, 10);
        const r = after.geo.rotation!;
        const w = throughAlignment(local, alignment)!.rotation;
        // The same rotation (q or -q).
        const dot = r.reduce((s, v, i) => s + v * w[i]!, 0);
        expect(Math.abs(dot)).toBeCloseTo(1, 9);
      }),
    );
  });
});
