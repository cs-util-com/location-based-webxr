/** Trials `wires` (over trams and trains) and `power` (lines on towers and poles). */
import { isBelowSurface } from "../../model/below-surface.js";
import type { EnuPoint } from "../enu.js";
import { dedupe } from "../roads.js";
import { isRailTrack } from "../rail-tracks.js";
import type { NearDetailBuilder, Point3 } from "../near-details.js";
import { walkLine } from "../stair-steps.js";
import {
  bar,
  drum,
  left,
  Lines,
  P,
  step,
  type TryKit,
  type TryOptions,
  type Way,
} from "./kit.js";

const WIRE = 0x33373b;
const MAST = 0x6d7478;
const TRAM_M = 5.6;
const RAIL_M = 5.5;

const mast = (b: NearDetailBuilder) =>
  drum(b, P(0, 0, -0.3), 0.13, 0.08, 1.3, MAST, 6);

export function addTrackWires(kit: TryKit, ground: TryOptions): void {
  const { frame, groundHeightM, heightFor } = ground;
  const tracks = kit.ways.filter((w) => {
    if (!isRailTrack(w)) return false;
    const e = w.tags["electrified"];
    return e === undefined
      ? w.tags["railway"] === "tram"
      : /contact_line|^yes$/.test(e);
  });
  const lines = new Lines<Way>();
  for (const w of kit.ways) if (isRailTrack(w)) lines.add(kit.line(w), w);
  for (const way of tracks) {
    const points = dedupe(kit.line(way));
    if (points.length < 2 || !points.some((p) => kit.has(p))) continue;
    const isTram = way.tags["railway"] !== "rail";
    const isBridge = (way.tags["bridge"] ?? "no") !== "no";
    const own = isBridge ? heightFor?.(way) : undefined;
    const h = (p: EnuPoint) =>
      ((own ?? groundHeightM)?.(frame.toLatLng(p)) || 0) + ground.roadLiftM;
    const walk = walkLine(points);
    const spanM = isTram ? 32 : 48;
    const n = Math.max(1, Math.round(walk.lengthM / spanM));
    const upM = isTram ? TRAM_M : RAIL_M;
    const at = (k: number): Point3 => {
      const { p } = walk.at((walk.lengthM * k) / n);
      return { ...p, h: h(p) + upM };
    };
    for (let k = 0; k < n; k += 1) {
      const [m0, m1] = [(walk.lengthM * k) / n, (walk.lengthM * (k + 1)) / n];
      // The wire keeps to the track in a bend: short chords, as it is pulled.
      const parts = Math.max(1, Math.round((m1 - m0) / 8));
      const top: Point3[] = [];
      for (let i = 0; i <= parts; i += 1) {
        const t = i / parts;
        const { p } = walk.at(m0 + (m1 - m0) * t);
        top.push({ ...p, h: at(k).h + (at(k + 1).h - at(k).h) * t });
      }
      for (let i = 0; i < parts; i += 1) {
        kit.wire(top[i]!, top[i + 1]!, 0, 0.035, WIRE, 170);
        if (isTram) continue;
        const sag = (u: number) => 1.25 - 0.85 * 4 * u * (1 - u);
        const [a, b] = [i, i + 1].map((j) => ({
          ...top[j]!,
          h: top[j]!.h + sag(j / parts),
        })) as [Point3, Point3];
        kit.wire(a, b, 0, 0.035, WIRE, 170);
        if (i > 0)
          kit.wire(top[i]!, { ...a, x: a.x + 0.01 }, 0, 0.02, WIRE, 90);
      }
      hang(kit, lines, walk.at(m0 + 0.01), at(k), isTram, h);
    }
  }
}

/** What holds the wire at one point: a mast beside the tracks, and its arm. */
function hang(
  kit: TryKit,
  lines: Lines<Way>,
  { p, d }: { p: EnuPoint; d: EnuPoint },
  wire: Point3,
  isTram: boolean,
  h: (p: EnuPoint) => number,
): void {
  const first = isTram ? 1.9 : 2.7;
  const isFree = (q: EnuPoint) =>
    lines.all(q, isTram ? 1.7 : 2.4).length === 0 &&
    kit.house(q) === undefined &&
    !kit.onStreet(q, 0.35);
  let found: { q: EnuPoint; t: number } | undefined;
  for (let t = first; t < 17 && found === undefined; t += 0.7) {
    for (const s of [1, -1]) {
      const q = step(p, left(d), s * t);
      if (isFree(q)) {
        found = { q, t };
        break;
      }
    }
  }
  if (found === undefined) return;
  const { t } = found;
  let { q } = found;
  // THE TRACK BESIDE IT hangs on the same mast.
  const key = `mast`;
  const near = kit.nearMast(q, 7);
  if (near !== undefined) q = near;
  else {
    kit.claim(key, q, 1);
    kit.masts(q);
    kit.put(isTram ? "mast-tram" : "mast-rail", 420, mast, q, d, {
      size: [isTram ? 1 : 1.5, isTram ? 7 : 7.6, isTram ? 1 : 1.5],
      up: h(q) - kit.h(q),
    });
  }
  const topH = h(q) + (isTram ? 6.8 : 7.4);
  const reach = Math.hypot(q.x - wire.x, q.y - wire.y);
  if (reach > 20) return;
  const from = { ...q, h: topH };
  if (t < 6.5) {
    kit.wire(
      from,
      { ...wire, h: wire.h + 0.5 },
      0,
      isTram ? 0.06 : 0.08,
      MAST,
      230,
    );
    kit.wire(
      { ...q, h: topH - 1 },
      { ...wire, h: wire.h + 0.05 },
      0,
      0.05,
      MAST,
      230,
    );
  } else kit.wire(from, { ...wire, h: wire.h + 0.04 }, 0.35, 0.04, WIRE, 190);
}

/** One metre of a tower: scaled to its height. */
function tower(b: NearDetailBuilder): void {
  const steel = 0x848c90;
  const w = (t: number) => (t < 0.62 ? 3.1 - t * 3.6 : 0.87 - (t - 0.62) * 1.7);
  const H = 32;
  const levels = [0, 0.2, 0.37, 0.5, 0.62, 0.74, 0.86, 1];
  for (let i = 1; i < levels.length; i += 1) {
    const [a, c] = [levels[i - 1]!, levels[i]!];
    const [wa, wc] = [w(a), Math.max(0.12, w(c))];
    const corner = (k: number, r: number, t: number) =>
      P([-1, 1, 1, -1][k % 4]! * r, [-1, -1, 1, 1][k % 4]! * r, t * H);
    for (let k = 0; k < 4; k += 1) {
      bar(b, corner(k, wa, a), corner(k, wc, c), 0.2, steel);
      bar(b, corner(k, wa, a), corner(k + 1, wc, c), 0.11, steel);
      bar(b, corner(k + 1, wa, a), corner(k, wc, c), 0.11, steel);
    }
  }
  for (const [t, r] of ARMS) {
    for (const s of [1, -1]) {
      bar(b, P(0, 0.35, t * H), P(s * r, 0, t * H + 0.1), 0.16, steel);
      bar(b, P(0, -0.35, t * H), P(s * r, 0, t * H + 0.1), 0.16, steel);
      bar(b, P(0, 0, t * H + 1.5), P(s * r, 0, t * H + 0.1), 0.12, steel);
      drum(b, P(s * r, 0, t * H - 1.6), 0.13, 0.13, 1.7, 0x5e4a42, 5);
    }
  }
}
const ARMS = [
  [0.62, 6],
  [0.76, 7.4],
  [0.9, 5],
] as const;

function pole(b: NearDetailBuilder): void {
  drum(b, P(0, 0, -0.3), 0.17, 0.11, 10.3, 0x7a6753, 7);
  b.box(P(0, 0, 9.2), { x: 1, y: 0 }, [2.4, 0.12, 0.14], 0x6b5a48);
  for (const x of [-1.05, 0.35, 1.05])
    drum(b, P(x, 0, 9.34), 0.05, 0.05, 0.22, 0xd9d6cc, 5);
}

export function addPowerLines(kit: TryKit): void {
  const onLine = new Set<string>();
  const key = (p: EnuPoint) => `${Math.round(p.x)},${Math.round(p.y)}`;
  const north = { x: 0, y: 1 };
  for (const way of kit.ways) {
    const kind = way.tags["power"];
    if (
      (kind !== "line" && kind !== "minor_line") ||
      isBelowSurface(way) ||
      way.tags["location"] === "underground"
    )
      continue;
    const points = dedupe(kit.line(way));
    if (points.length < 2) continue;
    const big =
      kind === "line" &&
      Number.parseInt(way.tags["voltage"] ?? "110000", 10) >= 60000;
    const up =
      Number.parseInt(way.tags["voltage"] ?? "110000", 10) > 200000
        ? 1.35
        : 0.85;
    const dirs = points.map((p, i) => {
      const [a, b] = [
        points[Math.max(0, i - 1)]!,
        points[Math.min(points.length - 1, i + 1)]!,
      ];
      const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      return { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
    });
    points.forEach((p, i) => {
      onLine.add(key(p));
      if (!kit.claim("power", p, 2)) return;
      if (big)
        kit.put("tower", 1020, tower, p, dirs[i]!, { size: [up, up, up] });
      else kit.put("pole", 420, pole, p, dirs[i]!);
    });
    const spots = big
      ? ARMS.flatMap(([t, r]) =>
          [r, -r].map((x) => [x * up, (t * 32 - 1.6) * up] as const),
        ).concat([[0, 32 * up]])
      : ([
          [-1.05, 9.5],
          [0.35, 9.5],
          [1.05, 9.5],
        ] as const);
    for (let i = 1; i < points.length; i += 1) {
      const [a, b] = [points[i - 1]!, points[i]!];
      if (!kit.has(a) && !kit.has(b)) continue;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      for (const [x, h] of spots) {
        const end = (p: EnuPoint, d: EnuPoint) => {
          const q = step(p, left(d), -x);
          return { ...q, h: kit.h(p) + h };
        };
        kit.wire(
          end(a, dirs[i - 1]!),
          end(b, dirs[i]!),
          Math.min(len * 0.03, 9),
          big ? 0.09 : 0.04,
          0x4b5054,
          big ? 620 : 200,
          big ? 10 : 5,
        );
      }
    }
  }
  for (const { tags, position } of kit.nodes) {
    const p = kit.enu(position);
    if (onLine.has(key(p))) continue;
    if (
      (tags["power"] === "pole" || tags["man_made"] === "utility_pole") &&
      kit.claim("power", p, 2)
    )
      kit.put("pole", 420, pole, p, kit.streets.all(p, 20)[0]?.dir ?? north);
    if (tags["power"] === "tower" && kit.claim("power", p, 2))
      kit.put("tower", 1020, tower, p, north, { size: [0.85, 0.85, 0.85] });
  }
}
