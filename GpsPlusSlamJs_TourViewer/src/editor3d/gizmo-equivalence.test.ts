/**
 * Why these tests matter: the gizmo's handles moved from the kind of the
 * selection (a station; an item, with dots when it is a model) to its
 * placement row. A creator who knew the old gizmo must find the same
 * ring, the same dots and the same knob on everything, at every zoom -
 * except where the row says otherwise ON PURPOSE: what always faces the
 * camera or the viewer (a pin's label, a reading sign's plate, a sound)
 * shows no knob and no stalk, since its turn never shows. The old layout
 * and the old drag rules are frozen here as they were, as the oracle.
 */
import { describe, expect, it } from "vitest";
import type { QrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-gps-vote";

import {
  BLOCK_PLACEMENT,
  CONTAINER_PLACEMENT,
  STATION_PLACEMENT,
  type PlaceExtent,
  type ViewPlacement,
} from "../placement/placement-rows.js";
import type { Placeable } from "../placement/placeables.js";
import { gizmoSubjectOf as subjectOf, type GesturePreview } from "./gesture.js";
import {
  GIZMO,
  draggedRadiusM,
  draggedSizeM,
  gizmoLayout,
  viewHeightAtOneM,
  type GizmoLayout,
  type GroundSpot,
  type WorldPoint,
} from "./gizmo-maths.js";
import { headingOfGeo } from "./pose-edits.js";
import { gestureTargetOf, type TourTarget } from "./tour-gesture.js";

// --- the frozen oracle: the layout and drag rules before the rows -------

interface OldSubject {
  readonly kind: "station" | "item";
  readonly centre: WorldPoint;
  readonly headingDeg: number;
  readonly radiusM: number | null;
  readonly sizeM: number | null;
  readonly locked?: boolean;
}

const RAD = Math.PI / 180;

function along(centre: GroundSpot, deg: number, distanceM: number): GroundSpot {
  return {
    x: centre.x + Math.sin(deg * RAD) * distanceM,
    z: centre.z - Math.cos(deg * RAD) * distanceM,
  };
}

function oldLayout(subject: OldSubject, metresPerPx: number): GizmoLayout {
  const station = subject.kind === "station";
  const model = !station && subject.sizeM !== null;
  const radius = station
    ? (subject.radiusM ?? 2)
    : Math.max(
        model
          ? GIZMO.modelRingPerSizeM * (subject.sizeM ?? 0)
          : GIZMO.itemRingMinM,
        GIZMO.itemRingPx * metresPerPx,
      );
  const moveM = station
    ? Math.max(GIZMO.stationMoveMinM, GIZMO.stationMovePx * metresPerPx)
    : radius;
  const heading = subject.headingDeg;
  const dots =
    station || model
      ? [0, 1, 2, 3].map((i) =>
          along(subject.centre, heading + 45 + i * 90, radius),
        )
      : [];
  const reach = radius + GIZMO.knobGapPx * metresPerPx;
  return {
    centre: subject.centre,
    posable: !(station && subject.locked === true),
    headingDeg: heading,
    ringM: station ? null : radius,
    moveM,
    // The old gizmo had one object under it: no grips but its disc.
    bodyGrips: false,
    dots,
    knob: along(subject.centre, heading, reach),
    // The old gizmo had no bend knob (nothing bent).
    bendKnob: null,
    // Nor a point handle (nothing pointed).
    pointKnob: null,
    bar: {
      fromM: radius,
      lengthM: reach - radius,
      widthM: Math.max(GIZMO.barMinM, GIZMO.barPx * metresPerPx),
    },
  };
}

function oldRadiusM(distanceM: number, fine: boolean): number {
  const r = fine
    ? Math.round(distanceM * 10) / 10
    : Math.round(distanceM * 2) / 2;
  return Math.min(300, Math.max(2, r));
}

function threeDigits(m: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(1e-6, m))) - 2);
  return Number((Math.round(m / p) * p).toPrecision(3));
}

function oldSizeM(sizeM: number, startM: number, distanceM: number): number {
  const scaled = (sizeM * Math.max(distanceM, 1e-3)) / startM;
  return Math.min(500, Math.max(0.05, threeDigits(scaled)));
}

// --- the subjects ---------------------------------------------------------

const CENTRE = { x: 12, y: 520, z: -7 };
const GEO = (headingDeg: number) => ({
  lat: 48.1,
  lon: 11.5,
  alt: 521.5,
  headingDeg,
});

/** A placeable of `row` with its dots at `value`. */
function placeable(
  ref: Placeable["ref"],
  row: ViewPlacement,
  headingDeg: number,
  value: number,
  locked = false,
): Placeable {
  const extent: PlaceExtent | null =
    row.extent === undefined ? null : { ...row.extent, value };
  return {
    ref,
    selection: ref.id,
    stationId: "st",
    folderPath: [],
    geo: GEO(headingDeg),
    local: null,
    inStation: null,
    inheritedScale: 1,
    turns: row.turns,
    lifts: row.lifts,
    extent,
    locked,
    members: [],
    group: false,
  };
}

/** The gizmo's subject for a target whose pose is the tour's. */
const gizmoSubjectOf = (
  target: TourTarget,
  now: GesturePreview<QrGeoPose>,
  centre: WorldPoint,
  spanM?: number,
) => subjectOf(target, now, centre, { headingOf: headingOfGeo }, spanM);

/** The new layout, as the editing builds it at rest. */
function newLayout(p: Placeable, metresPerPx: number): GizmoLayout {
  const target = gestureTargetOf(p, CENTRE);
  const now = { pose: target.pose, value: target.extent?.value ?? null };
  return gizmoLayout(gizmoSubjectOf(target, now, CENTRE), metresPerPx);
}

/** The metres a pixel covers at `distanceM` from a 50 degree lens on a
 *  view `viewportPx` high. */
const mppAt = (distanceM: number, viewportPx: number) =>
  (distanceM * viewHeightAtOneM(50)) / viewportPx;

/** Every posed (kind, view) of the table with its row. */
const POSED = Object.entries(BLOCK_PLACEMENT).flatMap(([kind, views]) =>
  Object.entries(views as Readonly<Record<string, ViewPlacement>>)
    .filter(([, row]) => row.posed)
    .map(([view, row]) => ({ kind, view, row })),
);

// Swept: camera distances 5, 50 and 300 m (the editor's range) on a
// phone's and a desktop's view height; headings 0, 37 and 270 degrees;
// a model's size, a picture's width and a station's radius at their
// bounds and between. A picture's width dots are drawn as the frozen
// layout drew a model's size: the same rule for every size extent.
const DISTANCES = [5, 50, 300];
const VIEWPORTS = [390, 900];
const HEADINGS = [0, 37, 270];

describe("the gizmo through the placement rows against the frozen layout", () => {
  it("is the same for every turning item and model, at every zoom", () => {
    let compared = 0;
    for (const { kind, view, row } of POSED) {
      if (!row.turns) continue;
      // A ground arrow is new ON PURPOSE: its dots ring its one scale and
      // it has a bend knob, which the old gizmo never had (held instead by
      // gizmo-maths.test.ts and gesture.test.ts).
      if (row.extent?.kind === "scale") continue;
      const sizes =
        kind === "model"
          ? [0.05, 2.4, 40, 500]
          : kind === "picture"
            ? [0.05, 1, 50]
            : [1];
      for (const sizeM of sizes) {
        for (const headingDeg of HEADINGS) {
          const p = placeable(
            { kind: "block", id: "b" },
            row,
            headingDeg,
            sizeM,
          );
          const old: OldSubject = {
            kind: "item",
            centre: CENTRE,
            headingDeg,
            radiusM: null,
            sizeM: row.extent?.kind === "size" ? sizeM : null,
          };
          for (const d of DISTANCES) {
            for (const px of VIEWPORTS) {
              const mpp = mppAt(d, px);
              expect(
                newLayout(p, mpp),
                `${kind}.${view} at ${String(d)} m`,
              ).toEqual(oldLayout(old, mpp));
              compared++;
            }
          }
        }
      }
    }
    // Every turning row was compared (lectern, picture, five model views,
    // the character's pop-up stage).
    expect(compared).toBeGreaterThan(0);
  });

  it("is the same for what faces the camera, less its knob and stalk", () => {
    const facing = POSED.filter(({ row }) => !row.turns);
    expect(facing.map(({ kind, view }) => `${kind}.${view}`).sort()).toEqual([
      "audio.spot",
      "audio.zone",
      "character.bubble",
      "character.portrait",
      "character.speak",
      "character.two-stations",
      "longText.reading",
      "picture.finder",
      "picture.sharpen",
      "picture.thenNow",
      "picture.viewer",
      "picture.window",
      "shortText.edgeHint",
    ]);
    for (const { kind, view, row } of facing) {
      for (const headingDeg of HEADINGS) {
        const p = placeable({ kind: "block", id: "b" }, row, headingDeg, 1);
        const old: OldSubject = {
          kind: "item",
          centre: CENTRE,
          headingDeg,
          radiusM: null,
          sizeM: null,
        };
        for (const d of DISTANCES) {
          const mpp = mppAt(d, 900);
          expect(newLayout(p, mpp), `${kind}.${view}`).toEqual({
            ...oldLayout(old, mpp),
            knob: null,
            bar: null,
          });
        }
      }
    }
  });

  it("is the same for a station, locked or not, at every radius and zoom", () => {
    for (const radiusM of [2, 25, 300]) {
      for (const locked of [false, true]) {
        for (const headingDeg of HEADINGS) {
          const p = placeable(
            { kind: "station", id: "st" },
            STATION_PLACEMENT,
            headingDeg,
            radiusM,
            locked,
          );
          const old: OldSubject = {
            kind: "station",
            centre: CENTRE,
            headingDeg,
            radiusM,
            sizeM: null,
            locked,
          };
          for (const d of DISTANCES) {
            for (const px of VIEWPORTS) {
              const mpp = mppAt(d, px);
              expect(newLayout(p, mpp)).toEqual(oldLayout(old, mpp));
            }
          }
        }
      }
    }
  });

  // Why: a picture's width is written like a model's size (the session's
  // `setExtent`), so its gizmo carries the dots of its row - the one
  // place the new gizmo draws more than the frozen one did.
  it("gives a picture the dots of its width", () => {
    const p = placeable(
      { kind: "block", id: "pic" },
      BLOCK_PLACEMENT.picture.plane,
      0,
      3,
    );
    expect(gestureTargetOf(p, CENTRE).extent).toEqual(p.extent);
    expect(gestureTargetOf(p, CENTRE).extent?.field).toBe("widthM");
    expect(newLayout(p, mppAt(50, 900)).dots).toHaveLength(4);
  });
});

describe("the dots' drag rules through the rows against the frozen rules", () => {
  const radius = STATION_PLACEMENT.extent;
  const size = BLOCK_PLACEMENT.model.placed.extent;

  it("drags a station's radius exactly as before", () => {
    if (radius === undefined) throw new Error("a station has dots");
    for (let d = 0; d <= 400; d += 0.37) {
      for (const fine of [false, true]) {
        expect(draggedRadiusM(d, fine, radius)).toBe(oldRadiusM(d, fine));
      }
    }
  });

  it("drags a model's size exactly as before", () => {
    if (size === undefined) throw new Error("a model has dots");
    for (const sizeM of [0.05, 1, 2.4, 40, 500]) {
      for (const startM of [0.2, 1, 7.5]) {
        for (let d = 0; d <= 60; d += 0.53) {
          expect(draggedSizeM(sizeM, startM, d, size)).toBe(
            oldSizeM(sizeM, startM, d),
          );
        }
      }
    }
  });
});

// Why: a plain folder is the one placeable that moves other placeables
// with it; its gizmo must read that from the placeable (`group`), never
// from its kind, and an item or a station must keep the gizmo frozen
// above.
describe("a group's gizmo, from its placeable", () => {
  const folder: Placeable = {
    ...placeable({ kind: "folder", id: "f" }, CONTAINER_PLACEMENT, 30, 1),
    members: ["a", "b"],
    group: true,
  };

  it("carries its members to the gesture and rings them in the gizmo", () => {
    const target = gestureTargetOf(folder, CENTRE);
    expect(target.members).toEqual(["a", "b"]);
    const now = { pose: target.pose, value: 1 };
    const l = gizmoLayout(gizmoSubjectOf(target, now, CENTRE, 4), 0.01);
    expect(l.ringM).toBeCloseTo(4.2, 9);
    expect(l.bodyGrips).toBe(true);
    expect(l.moveM).toBeCloseTo(GIZMO.groupMovePx * 0.01, 9);
    // Before its members are drawn: the floor ring, still a group's.
    const bare = gizmoLayout(gizmoSubjectOf(target, now, CENTRE), 0.01);
    expect(bare.ringM).toBeCloseTo(0.8, 9);
    expect(bare.bodyGrips).toBe(true);
  });

  it("gives an item no members, so a span handed in changes nothing", () => {
    const item = placeable(
      { kind: "block", id: "pin" },
      BLOCK_PLACEMENT.shortText.pin,
      0,
      1,
    );
    const target = gestureTargetOf(item, CENTRE);
    expect(target.members).toBeUndefined();
    const now = { pose: target.pose, value: null };
    expect(gizmoLayout(gizmoSubjectOf(target, now, CENTRE, 4), 0.01)).toEqual(
      gizmoLayout(gizmoSubjectOf(target, now, CENTRE), 0.01),
    );
  });
});
