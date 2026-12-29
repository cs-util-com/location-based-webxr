/**
 * Steps on every mapped flight of stairs: treads with a dark front near the
 * camera, and a few dark stripes across the path farther out.
 *
 * ON THE PATH THAT IS DRAWN, not on the ground: the ribbon bridges the
 * ground's dips, so its own heights are asked. A tread lies level with the
 * higher end of its piece of the ribbon, and a riser closes the lower end, so
 * no step floats and none sinks in, on whatever slope the ground has.
 *
 * @see stair-steps.ts.md
 */

import type { OsmFeature, OsmTags } from "../model/osm-feature.js";
import type { EnuPoint } from "./enu.js";
import type { Rgb } from "./feature-colours.js";
import {
  isInBox,
  shade,
  WIDEST_DETAIL_M,
  type NearDetailBuilder,
  type Point3,
} from "./near-details.js";
import type { EnuBox } from "./ground-tint.js";
import { roadGroundIndex } from "./road-surface.js";
import {
  buildRoads,
  dedupe,
  roadWidthM,
  type BuildRoadsOptions,
} from "./roads.js";

/** How far steps are seen, metres: farther out a step is under a pixel. */
const STEPS_REACH_M = 120;
/** How far the stripes are seen, metres. */
const STRIPES_REACH_M = 320;

/** The length of a step where the map counts none, metres. */
const STEP_M = 0.33;
/** A counted step outside these lengths is a wrong count, metres. */
const STEP_LIMITS_M = [0.2, 1.5] as const;

/** A tread's height over the path, metres, over the stripes. */
const TREAD_LIFT_M = 0.02;
const STRIPE_LIFT_M = 0.01;

/** The dark front of a tread where the ground is too flat for a riser, metres. */
const EDGE_M = 0.07;
/** From this height on a riser is seen by itself, metres. */
const RISER_FROM_M = 0.04;

/** The distance of the stripes, metres, and how wide they are. */
const STRIPE_EVERY_M = 1.6;
const STRIPE_M = 0.3;

/** How dark a riser and a stripe are beside the path. */
const RISER_SHADE = 0.58;
const STRIPE_SHADE = 0.78;

export interface StairStepsOptions extends BuildRoadsOptions {
  /** Only flights whose middle lies in it. */
  readonly box: EnuBox;
  /** Metres the page draws its paths over the ground. */
  readonly roadLiftM: number;
  readonly colourOf: (tags: OsmTags) => Rgb;
}

/** How many steps a flight of this length has. */
export function stepCount(tags: OsmTags, lengthM: number): number {
  const raw = tags["step_count"]?.trim() ?? "";
  const counted = /^\d+$/.test(raw) ? Number(raw) : 0;
  const [least, most] = STEP_LIMITS_M;
  const each = lengthM / counted;
  return counted > 0 && each >= least && each <= most
    ? counted
    : Math.max(1, Math.round(lengthM / STEP_M));
}

/** A line's points at a distance along it, with its direction there. */
export function walkLine(points: readonly EnuPoint[]): {
  readonly lengthM: number;
  at(alongM: number): { readonly p: EnuPoint; readonly d: EnuPoint };
} {
  const starts = [0];
  points.slice(1).forEach((b, i) => {
    const a = points[i]!;
    starts.push(starts[i]! + Math.hypot(b.x - a.x, b.y - a.y));
  });
  const lengthM = starts.at(-1)!;
  return {
    lengthM,
    at(alongM) {
      let i = 0;
      while (i + 2 < points.length && starts[i + 1]! < alongM) i += 1;
      const [a, b] = [points[i]!, points[i + 1]!];
      const length = starts[i + 1]! - starts[i]!;
      const d = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
      const m = Math.min(length, Math.max(0, alongM - starts[i]!));
      return { p: { x: a.x + d.x * m, y: a.y + d.y * m }, d };
    },
  };
}

/** Whether a way is a flight of stairs; a moving one has steps of its own. */
const isFlight = (
  feature: OsmFeature,
): feature is OsmFeature & { type: "way" } =>
  feature.type === "way" &&
  feature.tags["highway"] === "steps" &&
  feature.tags["conveying"] === undefined;

/** Adds the steps of the flights among `features`; answers how many flights. */
export function addStairSteps(
  out: NearDetailBuilder,
  features: Iterable<OsmFeature>,
  options: StairStepsOptions,
): number {
  const { box, frame } = options;
  let flights = 0;
  for (const feature of features) {
    if (!isFlight(feature)) continue;
    const widthM = roadWidthM(feature.tags);
    if (widthM > WIDEST_DETAIL_M) continue;
    const points = dedupe(feature.geometry.map((p) => frame.toEnu(p)));
    // INSIDE THE EDGE by a hair: a point on it can fall outside the ribbon.
    const half = widthM / 2 - 0.02;
    if (points.length < 2 || !(half > 0.1)) continue;
    const line = walkLine(points);
    if (!isInBox(box, line.at(line.lengthM / 2).p)) continue;
    const across = pathEdges(feature, line, half, options);
    const rgb = options.colourOf(feature.tags);
    const count = stepCount(feature.tags, line.lengthM);
    addFlight(out, across, line.lengthM, count, rgb);
    addStripes(out, across, line.lengthM, rgb);
    flights += 1;
  }
  return flights;
}

/** The path's two edges at a distance along it, with its height there. */
function pathEdges(
  feature: OsmFeature,
  line: ReturnType<typeof walkLine>,
  half: number,
  options: StairStepsOptions,
): Across {
  const ribbons = buildRoads([feature], options);
  const path = roadGroundIndex(ribbons);
  const liftM = options.roadLiftM + (ribbons[0]?.liftM ?? 0);
  return (alongM) => {
    const { p } = line.at(alongM);
    // ROUND A BEND the steps fan out, or their inner ends would overlap.
    const [a, b] = [line.at(alongM - half).d, line.at(alongM + half).d];
    const sum = Math.hypot(a.x + b.x, a.y + b.y);
    const d = sum < 0.1 ? b : { x: (a.x + b.x) / sum, y: (a.y + b.y) / sum };
    const [left, right] = ([1, -1] as const).map((side) => {
      const at = { x: p.x - d.y * half * side, y: p.y + d.x * half * side };
      const h = path.highestAt(at) ?? path.highestAt(p);
      return h === undefined ? undefined : { ...at, h: h + liftM };
    });
    return left && right ? [left, right] : undefined;
  };
}

type Across = (alongM: number) => readonly [Point3, Point3] | undefined;

const raised = (p: Point3, h: number): Point3 => ({ ...p, h });

function addFlight(
  out: NearDetailBuilder,
  across: Across,
  lengthM: number,
  count: number,
  rgb: Rgb,
): void {
  const dark = shade(rgb, RISER_SHADE);
  let before = across(0);
  for (let k = 0; k < count; k += 1) {
    const after = across((lengthM * (k + 1)) / count);
    const [from, to] = [before, after];
    before = after;
    if (from === undefined || to === undefined) continue;
    const climbs = to[0].h + to[1].h >= from[0].h + from[1].h;
    // Seen up the stairs: the front edge, then the back one, left and right.
    const [fl, fr] = climbs ? from : ([to[1], to[0]] as const);
    const [bl, br] = climbs ? to : ([from[1], from[0]] as const);
    const left = Math.max(fl.h, bl.h) + TREAD_LIFT_M;
    const right = Math.max(fr.h, br.h) + TREAD_LIFT_M;
    out.at(fl, STEPS_REACH_M);
    const tread = [
      raised(fr, right),
      raised(br, right),
      raised(bl, left),
      raised(fl, left),
    ] as const;
    out.face(tread, rgb);
    if ((left + right - fl.h - fr.h) / 2 - TREAD_LIFT_M >= RISER_FROM_M) {
      out.face([fl, fr, tread[0], tread[3]], dark);
      out.face([fr, br, tread[1], tread[0]], dark);
      out.face([bl, fl, tread[3], tread[2]], dark);
      continue;
    }
    // TOO FLAT FOR A RISER: the ground's heights are 12 m apart, so a short
    // flight can lie on a plane. A dark front still says that it is stairs.
    const depth = Math.hypot(br.x - fr.x, br.y - fr.y);
    const share = Math.min(1, EDGE_M / Math.max(depth, 0.01));
    const inward = (a: Point3, b: Point3, h: number): Point3 => ({
      x: a.x + (b.x - a.x) * share,
      y: a.y + (b.y - a.y) * share,
      h: h + 0.004,
    });
    out.face(
      [
        raised(fr, right + 0.004),
        inward(fr, br, right),
        inward(fl, bl, left),
        raised(fl, left + 0.004),
      ],
      dark,
    );
  }
}

/** Dark stripes flat on the path: under the steps near by, alone farther out. */
function addStripes(
  out: NearDetailBuilder,
  across: Across,
  lengthM: number,
  rgb: Rgb,
): void {
  const count = Math.floor(lengthM / STRIPE_EVERY_M);
  const dark = shade(rgb, STRIPE_SHADE);
  for (let k = 0; k < count; k += 1) {
    const from = (lengthM * (k + 0.5)) / count - STRIPE_M / 2;
    const [a, b] = [across(from), across(from + STRIPE_M)];
    if (a === undefined || b === undefined) continue;
    const up = (p: Point3): Point3 => raised(p, p.h + STRIPE_LIFT_M);
    out.at(a[0], STRIPES_REACH_M);
    out.face([up(a[1]), up(b[1]), up(b[0]), up(a[0])], dark);
  }
}
