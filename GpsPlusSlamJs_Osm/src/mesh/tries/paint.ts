/** Trials `paint` (every line on the road) and `kerb` (raised kerb stones). */
import type { OsmTags } from "../../model/osm-feature.js";
import type { EnuPoint } from "../enu.js";
import type { Rgb } from "../feature-colours.js";
import {
  addLaneLines,
  brushOf,
  freeStretches,
  lanesOf,
  marksOf,
  type Marks,
  type Road,
  type Stretch,
} from "../lane-lines.js";
import type { Point3 } from "../near-details.js";
import { roadGroundIndex, type RoadGround } from "../road-surface.js";
import { buildRoads, dedupe, roadMarkingLiftM } from "../roads.js";
import { mixedUnit } from "../stable-jitter.js";
import { walkLine } from "../stair-steps.js";
import {
  keepsLeft,
  left,
  Lines,
  step,
  type TryKit,
  type TryOptions,
} from "./kit.js";

const BIG = new Set([
  "motorway",
  "trunk",
  "primary",
  "secondary",
  "motorway_link",
  "trunk_link",
  "primary_link",
  "secondary_link",
]);
const STREETS = new Set([
  "primary",
  "primary_link",
  "secondary",
  "secondary_link",
  "tertiary",
  "tertiary_link",
  "unclassified",
  "residential",
  "living_street",
  "busway",
]);

const cutAt = (marks: Marks, moreM: number): Stretch[] =>
  freeStretches(
    marks.lengthM,
    marks.junctions.map(
      ({ atM, halfM }) => [atM - halfM - moreM, atM + halfM + moreM] as const,
    ),
  );

const isAmerican = ({ lat, lng }: { lat: number; lng: number }) =>
  lng < -30 && lng > -170 && lat > -60;

/** Shapes on the road in metres: along the way of travel, and left of it. */
type Flat = readonly (readonly [s: number, t: number])[];
const STEM: Flat = [
  [0, 0.09],
  [0, -0.09],
  [2.6, -0.09],
  [2.6, 0.09],
];
const HEAD: Flat = [
  [2.6, 0.34],
  [2.6, -0.34],
  [4, 0],
];
const turned = (side: 1 | -1): Flat[] => [
  [
    [0, 0.09],
    [0, -0.09],
    [1.9, -0.09],
    [1.9, 0.09],
  ],
  side === 1
    ? [
        [1.7, -0.09],
        [2.15, -0.09],
        [2.5, 0.5],
        [2.05, 0.5],
      ]
    : [
        [1.7, 0.09],
        [2.05, -0.5],
        [2.5, -0.5],
        [2.15, 0.09],
      ],
  [
    [1.75, 0.45 * side],
    [2.95, 0.45 * side],
    [2.6, 1.0 * side],
  ],
];
const ARROWS: Readonly<Record<string, readonly Flat[]>> = {
  through: [STEM, HEAD],
  left: turned(1),
  slight_left: turned(1),
  sharp_left: turned(1),
  right: turned(-1),
  slight_right: turned(-1),
  sharp_right: turned(-1),
};

/** Where a cycle or bus lane lies across the road: from, to, its colour. */
interface Tinted {
  readonly from: number;
  readonly to: number;
  readonly rgb: Rgb;
  readonly bike: boolean;
}

function cycleColour(tags: OsmTags, side: string, american: boolean): Rgb {
  const said =
    tags[`cycleway:${side}:surface:colour`] ??
    tags["cycleway:surface:colour"] ??
    tags["cycleway:both:surface:colour"];
  if (said === "red") return 0x9c574b;
  if (said === "green") return 0x5d8f69;
  if (said === "blue") return 0x55799c;
  return american ? 0x5d8f69 : 0x9c574b;
}

/** What the cycle lanes take of the road, on its left and its right. */
const aside = (
  found: readonly Tinted[],
  widthM: number,
): readonly [number, number] => {
  const take = (left: boolean) =>
    found
      .filter((f) => f.bike && f.from > 0 === left)
      .reduce(
        (m, f) =>
          Math.max(m, widthM / 2 - Math.min(Math.abs(f.from), Math.abs(f.to))),
        0,
      );
  return [take(true), take(false)];
};

function tintedLanes(
  tags: OsmTags,
  widthM: number,
  isLeft: boolean,
  american: boolean,
): Tinted[] {
  const found: Tinted[] = [];
  const oneWay = tags["oneway"] === "yes";
  for (const side of ["left", "right"] as const) {
    const at =
      tags[`cycleway:${side}`] ??
      tags["cycleway:both"] ??
      (side === (isLeft ? "left" : "right") || !oneWay
        ? tags["cycleway"]
        : undefined);
    if (at !== "lane" && at !== "opposite_lane") continue;
    const s = side === "left" ? 1 : -1;
    const [a, b] = [s * (widthM / 2 - 0.15), s * (widthM / 2 - 1.65)];
    found.push({
      from: Math.min(a, b),
      to: Math.max(a, b),
      rgb: cycleColour(tags, side, american),
      bike: true,
    });
  }
  let bus = (tags["bus:lanes"] ?? tags["psv:lanes"])?.split("|");
  if (bus !== undefined && oneWay) {
    const [l, r] = aside(found, widthM);
    // The list may count the cycle lane too: it is no lane for this.
    const count = Number(tags["lanes"] ?? bus.length);
    if (bus.length === count + 1) bus = r > 0 ? bus.slice(0, -1) : bus.slice(1);
    const w = (widthM - l - r) / bus.length;
    bus.forEach((one, i) => {
      if (one !== "designated") return;
      found.push({
        from: widthM / 2 - l - (i + 1) * w + 0.12,
        to: widthM / 2 - l - i * w - 0.12,
        rgb: american ? 0x8a4e46 : 0x85605a,
        bike: false,
      });
    });
  }
  return found;
}

export function addRoadPaint(kit: TryKit, ground: TryOptions): void {
  const { frame } = ground;
  const isLeft = keepsLeft(frame.origin);
  const american = isAmerican(frame.origin);
  const asideOf = ({ feature: { tags }, widthM }: Road) =>
    aside(tintedLanes(tags, widthM, isLeft, american), widthM);
  addLaneLines(kit.out, kit.features, { ...ground, asideOf });
  for (const road of kit.roads) {
    const { tags } = road.feature;
    if (
      !road.points.some((p) => kit.has(p)) ||
      (!STREETS.has(tags["highway"] ?? "") && !BIG.has(tags["highway"] ?? ""))
    )
      continue;
    if (
      tags["lane_markings"] === "no" ||
      (tags["surface"] ?? "asphalt").match(
        /sett|cobble|gravel|dirt|ground|unpaved/,
      )
    )
      continue;
    const lanes = lanesOf(tags);
    const big = BIG.has(tags["highway"] ?? "");
    const tinted = tintedLanes(tags, road.widthM, isLeft, american);
    const turns = (["", ":forward", ":backward"] as const).flatMap((way) => {
      const raw = tags[`turn:lanes${way}`];
      return raw === undefined ? [] : [{ way, lanes: raw.split("|") }];
    });
    if (!big && tinted.length === 0 && turns.length === 0) continue;
    const surface = roadGroundIndex(buildRoads([road.feature], ground));
    const marks = marksOf(road, kit.junctions, frame);
    const half = road.widthM / 2;
    // THE COLOUR lies under the lines: a hair lower than their paint.
    const inPieces = (
      stretch: Stretch,
      make: (piece: Stretch) => void,
    ): void => {
      const n = Math.max(1, Math.ceil((stretch[1] - stretch[0]) / 6));
      const m = (stretch[1] - stretch[0]) / n;
      for (let k = 0; k < n; k += 1)
        make([stretch[0] + k * m, stretch[0] + (k + 1) * m]);
    };
    const line = brushOf(road, surface, {
      ...ground,
      roadLiftM: ground.roadLiftM + 0.006,
    });
    for (const { from, to, rgb, bike } of tinted) {
      const fill = brushOf(road, surface, { ...ground, line: rgb });
      for (const stretch of cutAt(marks, 0.5)) {
        inPieces(stretch, (piece) => {
          fill(kit.out, piece, [from, to]);
          if (!bike) return;
          const inner = Math.abs(from) < Math.abs(to) ? from : to;
          line(kit.out, piece, [inner - 0.06, inner + 0.06]);
        });
      }
    }
    if (big && lanes !== undefined && lanes.count > 1) {
      const [l, r] = aside(tinted, road.widthM);
      for (const stretch of cutAt(marks, 1.5)) {
        inPieces(stretch, (piece) => {
          for (const t of [half - (l || 0.22), -half + (r || 0.22)])
            line(kit.out, piece, [t - 0.07, t + 0.07]);
          if (
            american &&
            lanes.forward !== lanes.count &&
            lanes.count % 2 === 0
          ) {
            const yellow = brushOf(road, surface, {
              ...ground,
              roadLiftM: ground.roadLiftM + 0.008,
              line: 0xe3b23c,
            });
            for (const t of [-0.15, 0.15])
              yellow(kit.out, piece, [t - 0.06, t + 0.06]);
          }
        });
      }
    }
    addArrows(
      kit,
      road,
      surface,
      marks,
      turns,
      isLeft,
      ground,
      aside(tinted, road.widthM),
    );
  }
  addWalkLines(kit, ground);
}

function addArrows(
  kit: TryKit,
  road: Road,
  surface: RoadGround,
  marks: Marks,
  turns: readonly { way: string; lanes: readonly string[] }[],
  isLeft: boolean,
  ground: TryOptions,
  [l, r]: readonly [number, number],
): void {
  const {
    points,
    widthM,
    feature: { tags },
  } = road;
  const walk = walkLine(points);
  const liftM = ground.roadLiftM + roadMarkingLiftM() + 0.004;
  for (const { way, lanes } of turns) {
    const back = way === ":backward";
    const own =
      way === ""
        ? widthM - l - r
        : (widthM * lanes.length) /
          Math.max(lanes.length + 1, Number(tags["lanes"] ?? lanes.length * 2));
    const w = own / lanes.length;
    // The edge its first lane from the left begins at, seen along its travel.
    const leftEdge =
      way === "" ? widthM / 2 - l : isLeft ? widthM / 2 : own - widthM / 2;
    for (const [from, to] of cutAt(marks, 3)) {
      const len = to - from;
      if (len < 9) continue;
      for (const before of [9, 32, 60]) {
        if (len < before + 2) continue;
        // No arrow on a crossing.
        const spot = back ? from + before - 2 : to - before + 5;
        const walked = marks.nodes.some(
          ({ key, atM }) => Math.abs(atM - spot) < 6 && kit.crossings.has(key),
        );
        if (walked) continue;
        lanes.forEach((lane, i) => {
          const t = leftEdge - (i + 0.5) * w;
          for (const turn of lane.split(";")) {
            for (const shape of ARROWS[turn] ?? []) {
              const corners = shape.map(([s, u]) => {
                const along = back
                  ? from + before - s - 3
                  : to - before + s + 3;
                const across = back ? -(t + u) : t + u;
                const { p, d } = walk.at(along);
                const q = step(p, left(d), across);
                const h = surface.highestAt(q) ?? surface.highestAt(p);
                return h === undefined ? undefined : { ...q, h: h + liftM };
              });
              if (corners.includes(undefined)) continue;
              const c = corners as Point3[];
              const ccw =
                c.reduce((sum, a, k) => {
                  const b = c[(k + 1) % c.length]!;
                  return (
                    sum +
                    (a.x - c[0]!.x) * (b.y - c[0]!.y) -
                    (b.x - c[0]!.x) * (a.y - c[0]!.y)
                  );
                }, 0) > 0;
              kit.out
                .at(c[0]!, 130, true)
                .face(ccw ? c : [...c].reverse(), ground.line);
            }
          }
        });
      }
    }
  }
}

/** Two lines across the road at a crossing that is marked, but is no zebra. */
function addWalkLines(kit: TryKit, ground: TryOptions): void {
  for (const way of kit.ways) {
    const m = way.tags["crossing:markings"] ?? "";
    if (
      !/^(lines|yes|dashes|dots|surface)/.test(m) ||
      way.tags["highway"] === undefined
    )
      continue;
    const points = dedupe(kit.line(way));
    if (points.length < 2 || !kit.has(points[0]!)) continue;
    const walk = walkLine(points);
    const n = Math.ceil(walk.lengthM / 1);
    for (let k = 0; k < n; k += 1) {
      if (!m.startsWith("lines") && m !== "yes" && k % 2 === 1) continue;
      const [a, b] = [
        walk.at((walk.lengthM * k) / n),
        walk.at((walk.lengthM * (k + 1)) / n),
      ];
      if (!kit.onStreet(a.p) || !kit.onStreet(b.p)) continue;
      for (const t of [1.5, -1.5])
        kit.strip(
          step(a.p, left(a.d), t),
          step(b.p, left(a.d), t),
          [-0.13, 0.13],
          ground.line,
          150,
          roadMarkingLiftM() + 0.004,
        );
    }
  }
}

const KERB = 0xb9b7b1;
const KERB_FACE = 0x85837d;
const GUTTER = 0x5a5b5e;

export function addKerbs(kit: TryKit): void {
  const { frame } = kit.options;
  const lowered = new Lines<number>();
  for (const w of kit.ways)
    if (
      w.tags["footway"] === "crossing" ||
      w.tags["path"] === "crossing" ||
      w.tags["cycleway"] === "crossing"
    )
      lowered.add(kit.line(w), w.id);
  const drives = new Lines<number>();
  for (const w of kit.ways)
    if (w.tags["highway"] === "service") drives.add(kit.line(w), w.id);
  for (const road of kit.roads) {
    const {
      feature: { tags, id },
      widthM,
      points,
    } = road;
    if (
      !STREETS.has(tags["highway"] ?? "") ||
      (tags["bridge"] ?? "no") !== "no"
    )
      continue;
    if (!points.some((p) => kit.has(p))) continue;
    // A KERB ONLY IN A TOWN: a house near by, or a pavement that is mapped.
    const mid = walkLine(points);
    const isTown =
      Object.keys(tags).some(
        (k) => k.startsWith("sidewalk") && tags[k] !== "no",
      ) || kit.housesNear(mid.at(mid.lengthM / 2).p).length > 1;
    if (!isTown) continue;
    const marks = marksOf(road, kit.junctions, frame);
    for (const [from, to] of cutAt(marks, 1.2)) {
      const n = Math.max(1, Math.round((to - from) / 5));
      const m = (to - from) / n;
      for (const s of [1, -1]) {
        for (let k = 0; k < n; k += 1) {
          const [a, b] = [mid.at(from + k * m), mid.at(from + (k + 1) * m)];
          const at = (e: typeof a, t: number, up: number): Point3 => {
            const p: EnuPoint = step(e.p, left(e.d), s * t);
            return { ...p, h: kit.h(p) + up };
          };
          const c = step(a.p, left(a.d), (s * widthM) / 2);
          if (
            kit.streets
              .all(c, 10)
              .some((o) => o.of !== road && o.d < o.of.widthM / 2 + 0.1)
          )
            continue;
          const low =
            lowered.all(c, 2.4).length > 0 || drives.all(c, 2.6).length > 0;
          const up = low ? 0.035 : 0.13;
          const tone = 0.95 + mixedUnit(`${id},${k},${s}`, "kerb") * 0.1;
          const shade = (rgb: Rgb): Rgb =>
            [16, 8, 0].reduce(
              (sum, bit) =>
                sum |
                (Math.min(255, Math.round(((rgb >> bit) & 255) * tone)) << bit),
              0,
            );
          const quad = (q: Point3[], rgb: Rgb) =>
            kit.out
              .at(q[0]!, 120, true)
              .face(s === 1 ? q : [...q].reverse(), rgb);
          const [i, o, g] = [
            widthM / 2 - 0.02,
            widthM / 2 + 0.16,
            widthM / 2 - 0.32,
          ];
          quad(
            [at(a, g, 0.03), at(b, g, 0.03), at(b, i, 0.03), at(a, i, 0.03)],
            GUTTER,
          );
          quad(
            [at(a, i, 0), at(b, i, 0), at(b, i, up), at(a, i, up)],
            shade(KERB_FACE),
          );
          quad(
            [at(a, i, up), at(b, i, up), at(b, o, up), at(a, o, up)],
            shade(KERB),
          );
          quad(
            [at(b, o, 0), at(a, o, 0), at(a, o, up), at(b, o, up)],
            shade(KERB_FACE),
          );
        }
      }
    }
  }
}
