/**
 * The white lines, goals, nets and hoops of the sports grounds a map knows:
 * football, tennis and basketball, in the ground's own direction and size.
 * Any other sport, and a ground that is no rectangle, keeps its colour only.
 *
 * @see sports-marks.ts.md
 */

import type { LatLng, OsmFeature, OsmTags } from "../model/osm-feature.js";
import { isBelowSurface } from "../model/below-surface.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import type { Rgb } from "./feature-colours.js";
import {
  enuPolygons,
  polygonAreaM2,
  sportsOf,
  type EnuBox,
} from "./ground-tint.js";
import {
  isInBox,
  type NearDetailBuilder,
  type Point3,
} from "./near-details.js";

/** How far the lines and what stands on them are seen, metres. */
const MARKS_REACH_M = 180;

/** The lines lie this far over the ground, metres. */
const LIFT_M = 0.05;

/** The longest piece of a line, metres, so that it follows the ground. */
const PIECE_M = 4;

/** A ground fills at least this much of its rectangle, or it is none. */
const MIN_FILL = 0.88;

/**
 * Edges whose fill differs by less than this share fit equally well, and the
 * first one counts: the last digits of a ring follow the scene's origin.
 */
const SAME_FILL = 1e-6;

/** White, and the grey of posts and nets. */
const POST_RGB: Rgb = 0xe8e8e4;
const NET_RGB: Rgb = 0x3d4a4a;
const POLE_RGB: Rgb = 0x5a6068;
const HOOP_RGB: Rgb = 0xd06a30;

export interface SportsMarksOptions {
  readonly frame: EnuFrame;
  readonly groundHeightM?: (position: LatLng) => number;
  /** Only grounds whose middle lies in it. */
  readonly box: EnuBox;
  /** The colour of the lines. */
  readonly line: Rgb;
}

/** A rectangle: its middle, its long axis (a unit vector) and its sides. */
export interface FittedRect {
  readonly centre: EnuPoint;
  readonly u: EnuPoint;
  readonly length: number;
  readonly width: number;
  /** The share of it that the ring covers. */
  readonly fill: number;
}

/** The smallest rectangle around a ring along one of its edges. */
export function fitRect(ring: readonly EnuPoint[]): FittedRect | undefined {
  const area = polygonAreaM2([ring]);
  let best: FittedRect | undefined;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 1) return;
    const u = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    let [s0, s1, t0, t1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const p of ring) {
      const s = p.x * u.x + p.y * u.y;
      const t = -p.x * u.y + p.y * u.x;
      [s0, s1] = [Math.min(s0, s), Math.max(s1, s)];
      [t0, t1] = [Math.min(t0, t), Math.max(t1, t)];
    }
    const [along, across] = [s1 - s0, t1 - t0];
    const fill = area / (along * across);
    if (!(fill > (best?.fill ?? 0) * (1 + SAME_FILL))) return;
    const [s, t] = [(s0 + s1) / 2, (t0 + t1) / 2];
    const centre = { x: u.x * s - u.y * t, y: u.y * s + u.x * t };
    best =
      along >= across
        ? { centre, u, length: along, width: across, fill }
        : {
            centre,
            u: { x: -u.y, y: u.x },
            length: across,
            width: along,
            fill,
          };
  });
  return best;
}

/** Draws in the metres of one field: `s` along it, `t` to its left. */
class Pen {
  private readonly out: NearDetailBuilder;
  private readonly options: SportsMarksOptions;
  private readonly centre: EnuPoint;
  private readonly u: EnuPoint;
  private readonly scale: number;
  private readonly lineM: number;

  constructor(
    out: NearDetailBuilder,
    options: SportsMarksOptions,
    at: { readonly centre: EnuPoint; readonly u: EnuPoint },
    scale: number,
    lineM: number,
  ) {
    this.out = out;
    this.options = options;
    this.centre = at.centre;
    this.u = at.u;
    this.scale = scale;
    this.lineM = lineM;
  }

  /** A place on the field, `h` metres over the ground there. */
  point(s: number, t: number, h: number): Point3 {
    const { centre, u, scale, options } = this;
    const x = centre.x + (u.x * s - u.y * t) * scale;
    const y = centre.y + (u.y * s + u.x * t) * scale;
    const ground = options.groundHeightM?.(options.frame.toLatLng({ x, y }));
    return { x, y, h: (ground ?? 0) + h };
  }

  line(from: readonly [number, number], to: readonly [number, number]): void {
    const [ds, dt] = [to[0] - from[0], to[1] - from[1]];
    const length = Math.hypot(ds, dt);
    if (!(length > 0)) return;
    const half = this.lineM / 2 / this.scale;
    const [ns, nt] = [(-dt / length) * half, (ds / length) * half];
    // PAST BOTH ENDS by half its width, so that corners are closed.
    const over = half / length;
    const pieces = Math.max(1, Math.ceil((length * this.scale) / PIECE_M));
    const at = (k: number, side: 1 | -1): Point3 => {
      const f = (k / pieces) * (1 + 2 * over) - over;
      return this.point(
        from[0] + ds * f + ns * side,
        from[1] + dt * f + nt * side,
        LIFT_M,
      );
    };
    for (let k = 0; k < pieces; k += 1) {
      const face = [at(k, -1), at(k + 1, -1), at(k + 1, 1), at(k, 1)];
      this.out.face(face, this.options.line);
    }
  }

  path(points: readonly (readonly [number, number])[]): void {
    points.slice(1).forEach((p, i) => this.line(points[i]!, p));
  }

  rect(s0: number, t0: number, s1: number, t1: number): void {
    this.path([
      [s0, t0],
      [s1, t0],
      [s1, t1],
      [s0, t1],
      [s0, t0],
    ]);
  }

  /** An arc from angle `a0` to `a1`, radians from the field's own direction. */
  arc(s: number, t: number, r: number, a0: number, a1: number): void {
    const n = Math.max(3, Math.ceil((Math.abs(a1 - a0) / Math.PI) * 10));
    this.path(
      Array.from({ length: n + 1 }, (_, k) => {
        const a = a0 + ((a1 - a0) * k) / n;
        return [s + r * Math.cos(a), t + r * Math.sin(a)] as const;
      }),
    );
  }

  /** An upright bar with a square section, in metres that are never scaled. */
  bar(
    s: number,
    t: number,
    fromM: number,
    toM: number,
    thick: number,
    rgb: Rgb,
  ) {
    const base = this.point(s, t, fromM);
    this.out.box(base, this.u, [thick, thick, toM - fromM], rgb);
  }

  /** A panel across the field, seen from both sides, over the ground at its middle. */
  panel(
    s: number,
    [t0, t1]: readonly [number, number],
    [h0, h1]: readonly [number, number],
    rgb: Rgb,
  ): void {
    const { h } = this.point(s, (t0 + t1) / 2, 0);
    const corners = (
      [
        [t0, h0],
        [t1, h0],
        [t1, h1],
        [t0, h1],
      ] as const
    ).map(([t, up]) => ({ ...this.point(s, t, 0), h: h + up }));
    this.out.face(corners, rgb);
    this.out.face([...corners].reverse(), rgb);
  }
}

/** How a sport is drawn into a rectangle; false where it does not fit. */
type Sport = (
  rect: FittedRect,
  pen: (
    s: number,
    t: number,
    turned: boolean,
    scale: number,
    lineM: number,
  ) => Pen,
) => boolean;

/** A goal at `s`, open towards the middle of the field. */
function goal(pen: Pen, s: number, widthM: number, heightM: number): void {
  const back = s + Math.sign(s) * Math.min(2, heightM * 0.8);
  for (const t of [-widthM / 2, widthM / 2]) {
    pen.bar(s, t, 0, heightM, 0.12, POST_RGB);
    pen.bar(back, t, 0, 0.9, 0.06, POLE_RGB);
  }
  pen.panel(s, [-widthM / 2, widthM / 2], [heightM - 0.12, heightM], POST_RGB);
}

const football: Sport = ({ length, width }, pen) => {
  const [l, w] = [length - 2, width - 2];
  if (l < 24 || w < 12 || l > 130 || w > 95 || l / w > 2.6) return false;
  const p = pen(0, 0, false, 1, 0.16);
  const [s1, t1] = [l / 2, w / 2];
  p.rect(-s1, -t1, s1, t1);
  p.line([0, -t1], [0, t1]);
  const k = Math.min(1, l / 100, w / 60);
  p.arc(0, 0, 9.15 * k, 0, 2 * Math.PI);
  const goalM = Math.min(7.32, Math.max(3, 7.32 * k));
  for (const end of [-1, 1]) {
    const s = end * s1;
    const boxTo = (depth: number, half: number): void =>
      p.path([
        [s, -half * k],
        [s - end * depth * k, -half * k],
        [s - end * depth * k, half * k],
        [s, half * k],
      ]);
    boxTo(16.5, 20.15);
    // A SMALL GROUND has one box, as a mini pitch does.
    if (k > 0.6) boxTo(5.5, 9.16);
    goal(p, s, goalM, k > 0.6 ? 2.44 : 2);
  }
  return true;
};

/** A tennis court with the room round it, metres. */
const TENNIS = { length: 23.77, width: 10.97, pitchM: 14.5, room: 1.5 };

/** How many courts lie in a ground, which way, and how large they are. */
function tennisCourts({ length, width }: FittedRect) {
  const fits = (along: number, across: number): number =>
    along >= TENNIS.length + TENNIS.room && along < 48
      ? Math.floor(across / TENNIS.pitchM)
      : 0;
  // SEVERAL COURTS are often mapped as one ground, side by side.
  const [alongIt, acrossIt] = [fits(length, width), fits(width, length)];
  const count = Math.max(alongIt, acrossIt);
  if (count > 0) return { count, turned: acrossIt > alongIt, scale: 1 };
  const scale = Math.min(
    1,
    length / (TENNIS.length + 1),
    width / (TENNIS.width + 1),
  );
  const isCourt = scale >= 0.75 && length <= 60;
  return { count: isCourt ? 1 : 0, turned: false, scale };
}

const tennis: Sport = (rect, pen) => {
  const { count, turned, scale } = tennisCourts(rect);
  if (count === 0 || count > 12) return false;
  const spacing = (turned ? rect.length : rect.width) / count;
  for (let i = 0; i < count; i += 1) {
    const off = (i - (count - 1) / 2) * spacing;
    const p = pen(turned ? off : 0, turned ? 0 : off, turned, scale, 0.1);
    const [s1, t1] = [TENNIS.length / 2, TENNIS.width / 2];
    p.rect(-s1, -t1, s1, t1);
    for (const t of [-4.115, 4.115]) p.line([-s1, t], [s1, t]);
    for (const s of [-6.4, 6.4]) p.line([s, -4.115], [s, 4.115]);
    p.line([-6.4, 0], [6.4, 0]);
    for (const t of [-6.4, 6.4]) p.bar(0, t, 0, 1.07, 0.09, POLE_RGB);
    p.panel(0, [-6.4, 6.4], [0.05, 0.9], NET_RGB);
    p.panel(0, [-6.4, 6.4], [0.9, 0.98], POST_RGB);
  }
  return true;
};

/** One end of a basketball court: `s` its base line, `end` which end it is. */
function basket(p: Pen, s: number, end: number, side: number): void {
  p.path([
    [s, -2.45],
    [s - end * 5.8, -2.45],
    [s - end * 5.8, 2.45],
    [s, 2.45],
  ]);
  const hoop = s - end * 1.575;
  const reach = Math.min(6.75, side - 0.4);
  const middle = end > 0 ? Math.PI : 0;
  p.arc(hoop, 0, reach, middle - Math.PI / 2, middle + Math.PI / 2);
  for (const t of [-reach, reach]) p.line([hoop, t], [s, t]);
  p.bar(s, 0, 0, 3.6, 0.16, POLE_RGB);
  const board = s - end * 1.2;
  p.panel(board, [-0.9, 0.9], [2.9, 3.95], POST_RGB);
  p.panel(s - end * 0.6, [-0.05, 0.05], [3.2, 3.4], POLE_RGB);
  p.panel(board - end * 0.4, [-0.23, 0.23], [3.0, 3.07], HOOP_RGB);
}

const basketball: Sport = ({ length, width }, pen) => {
  if (length > 45 || width > 30) return false;
  const whole = Math.min(1, (length - 0.6) / 28, (width - 0.6) / 15);
  const isHalf = whole < 0.62;
  // A HALF COURT: one hoop, and as wide as it is long.
  const scale = isHalf
    ? Math.min(1, (length - 0.4) / 15, (width - 0.4) / 14)
    : whole;
  if (scale < 0.55) return false;
  const p = pen(0, 0, false, scale, 0.09);
  const s1 = isHalf ? 7 : 14;
  const side = Math.min(7.5, (width - 0.4) / 2 / scale);
  p.rect(-s1, -side, s1, side);
  basket(p, s1, 1, side);
  if (isHalf) return true;
  basket(p, -s1, -1, side);
  p.line([0, -side], [0, side]);
  p.arc(0, 0, 1.8, 0, 2 * Math.PI);
  return true;
};

const SPORTS: ReadonlyMap<string, Sport> = new Map([
  ["soccer", football],
  ["football", football],
  ["futsal", football],
  ["tennis", tennis],
  ["basketball", basketball],
  ["streetball", basketball],
]);

/** ON A ROOF OR IN A HALL the ground's height says nothing of the field. */
const isIndoorsOrRaised = (tags: OsmTags): boolean =>
  tags["indoor"] === "yes" ||
  tags["building"] !== undefined ||
  Number(tags["layer"]) > 0 ||
  ["roof", "rooftop"].includes(tags["location"] ?? "");

/** The sport whose lines a ground gets, or undefined for none. */
function sportOf(feature: OsmFeature): Sport | undefined {
  const { tags } = feature;
  if (feature.type === "node" || tags["leisure"] !== "pitch") return undefined;
  if (isBelowSurface(feature) || isIndoorsOrRaised(tags)) return undefined;
  return sportsOf(tags)
    .map((name) => SPORTS.get(name))
    .find((one) => one !== undefined);
}

/**
 * Adds the lines and what stands on them for every fitting ground among
 * `features`; answers how many it drew.
 */
export function addSportsMarks(
  out: NearDetailBuilder,
  features: Iterable<OsmFeature>,
  options: SportsMarksOptions,
): number {
  let drawn = 0;
  for (const feature of features) {
    const sport = sportOf(feature);
    if (sport === undefined) continue;
    for (const [ring] of enuPolygons(feature, options.frame)) {
      const rect = fitRect(ring ?? []);
      if (rect === undefined || rect.fill < MIN_FILL) continue;
      const { centre, u } = rect;
      if (!isInBox(options.box, centre)) continue;
      out.at(centre, MARKS_REACH_M);
      const isDrawn = sport(rect, (s, t, turned, scale, lineM) => {
        const at = {
          x: centre.x + u.x * s - u.y * t,
          y: centre.y + u.y * s + u.x * t,
        };
        const along = turned ? { x: -u.y, y: u.x } : u;
        return new Pen(out, options, { centre: at, u: along }, scale, lineM);
      });
      if (isDrawn) drawn += 1;
    }
  }
  return drawn;
}
