/** Trials `cars` (parked along the kerb) and `carpark` (bays, lines, cars). */
import type { OsmTags } from "../../model/osm-feature.js";
import { containsPoint } from "../../spatial/point-in-ring.js";
import type { EnuPoint } from "../enu.js";
import { enuPolygons, polygonAreaM2 } from "../ground-tint.js";
import { freeStretches, marksOf } from "../lane-lines.js";
import type { NearDetailBuilder, Point3 } from "../near-details.js";
import { mixedUnit } from "../stable-jitter.js";
import { walkLine } from "../stair-steps.js";
import { keepsLeft, left, Lines, P, step, type TryKit } from "./kit.js";

const REACH_M = 260;
const PAINT = 0xffffff;
const GLASS = 0x2b333b;
const RUBBER = 0x1c1c1e;

/** White, silver, greys, black, then blue, red, and a few others. */
const COLOURS = [
  0xe9e9e6, 0xe9e9e6, 0xe4e4e0, 0xb9bcc0, 0xb9bcc0, 0x7d8186, 0x7d8186,
  0x55595e, 0x35373b, 0x2c2d31, 0x2c2d31, 0x3c5474, 0x52708f, 0x8d2f2b,
  0xa33a30, 0x5d6b58, 0xc9b994,
] as const;

type Profile = readonly (readonly [
  y: number,
  h: number,
  half: number,
  glass?: 1,
])[];

/** From the tail to the nose: the top line of the body, and how wide it is. */
const SEDAN: Profile = [
  [-2.2, 0.32, 0.8],
  [-2.22, 0.7, 0.84],
  [-2.1, 0.93, 0.8],
  [-1.55, 0.98, 0.8],
  [-0.95, 1.4, 0.6, 1],
  [-0.3, 1.46, 0.62],
  [0.3, 1.42, 0.61],
  [1.05, 0.99, 0.79, 1],
  [1.95, 0.82, 0.78],
  [2.2, 0.6, 0.76],
  [2.2, 0.3, 0.74],
];
const HATCH: Profile = [
  [-1.95, 0.34, 0.8],
  [-2.0, 0.75, 0.85],
  [-1.9, 1.0, 0.82],
  [-1.55, 1.5, 0.64, 1],
  [-0.6, 1.58, 0.66],
  [0.25, 1.53, 0.65],
  [0.98, 1.06, 0.82, 1],
  [1.75, 0.9, 0.81],
  [2.02, 0.65, 0.78],
  [2.02, 0.3, 0.76],
];
const VAN: Profile = [
  [-2.5, 0.35, 0.92],
  [-2.52, 1.1, 0.95],
  [-2.45, 1.95, 0.88],
  [0.8, 2.0, 0.88],
  [1.15, 1.9, 0.86],
  [1.85, 1.2, 0.92, 1],
  [2.4, 1.02, 0.9],
  [2.55, 0.7, 0.88],
  [2.55, 0.3, 0.86],
];

function car(profile: Profile, beltM: number, van = false) {
  return (b: NearDetailBuilder): void => {
    const half = Math.max(...profile.map((p) => p[2]));
    const y0 = profile[0]![0];
    const y1 = profile.at(-1)![0];
    // The dark ground under it: without that a car floats.
    b.face(
      [
        P(-half - 0.12, y0 - 0.15, 0.035),
        P(half + 0.12, y0 - 0.15, 0.035),
        P(half + 0.12, y1 + 0.15, 0.035),
        P(-half - 0.12, y1 + 0.15, 0.035),
      ],
      0x3f4043,
    );
    for (let i = 1; i < profile.length; i += 1) {
      const [ya, ha, wa] = profile[i - 1]!;
      const [yb, hb, wb, glass] = profile[i]!;
      b.face(
        [P(-wa, ya, ha), P(wa, ya, ha), P(wb, yb, hb), P(-wb, yb, hb)],
        glass === 1 ? GLASS : PAINT,
      );
      // Each side: the panel under the belt line, and the glass over it.
      for (const s of [1, -1]) {
        const quad = (p: readonly Point3[], rgb: number) =>
          b.face(s === 1 ? p : [...p].reverse(), rgb);
        const [la, lb] = [Math.min(ha, beltM), Math.min(hb, beltM)];
        quad(
          [
            P(s * half * 0.97, ya, 0.3),
            P(s * half * 0.97, yb, 0.3),
            P(s * (hb > beltM ? half : wb), yb, lb),
            P(s * (ha > beltM ? half : wa), ya, la),
          ],
          PAINT,
        );
        if (ha > beltM || hb > beltM) {
          const window = !van || ya > 0.1;
          quad(
            [
              P(s * half, ya, la),
              P(s * half, yb, lb),
              P(s * wb, yb, hb),
              P(s * wa, ya, ha),
            ],
            window ? GLASS : PAINT,
          );
        }
      }
    }
    for (const y of [y0 + 0.82, y1 - 0.84]) {
      for (const s of [1, -1]) {
        const ring = Array.from({ length: 8 }, (_, k) => {
          const a = (k * Math.PI) / 4 + Math.PI / 8;
          return P(
            s * (half + 0.015),
            y + Math.cos(a) * 0.33,
            0.33 + Math.sin(a) * 0.33,
          );
        });
        b.face(s === 1 ? ring : ring.reverse(), RUBBER);
        const hub = Array.from({ length: 6 }, (_, k) => {
          const a = (k * Math.PI) / 3;
          return P(
            s * (half + 0.025),
            y + Math.cos(a) * 0.18,
            0.33 + Math.sin(a) * 0.18,
          );
        });
        b.face(s === 1 ? hub : hub.reverse(), 0x9a9da1);
      }
    }
    for (const s of [1, -1]) {
      const x = s * half * 0.68;
      b.face(
        [
          P(x + 0.17, y1 + 0.02, 0.5),
          P(x - 0.17, y1 + 0.02, 0.5),
          P(x - 0.17, y1 + 0.01, 0.68),
          P(x + 0.17, y1 + 0.01, 0.68),
        ],
        0xf6f3df,
      );
      b.face(
        [
          P(x - 0.17, y0 - 0.05, 0.62),
          P(x + 0.17, y0 - 0.05, 0.62),
          P(x + 0.17, y0 - 0.05, 0.82),
          P(x - 0.17, y0 - 0.05, 0.82),
        ],
        0xa3231e,
      );
    }
  };
}

const MODELS = [
  ["car-sedan", car(SEDAN, 0.98)],
  ["car-hatch", car(HATCH, 1.05)],
  ["car-van", car(VAN, 1.2, true)],
] as const;

export function putCar(
  kit: TryKit,
  key: string,
  p: EnuPoint,
  d: EnuPoint,
): void {
  const roll = mixedUnit(key, "form");
  const [name, model] = MODELS[roll < 0.42 ? 0 : roll < 0.92 ? 1 : 2]!;
  const k = 0.96 + mixedUnit(key, "size") * 0.08;
  const tint =
    name === "car-van" && mixedUnit(key, "white") < 0.7
      ? 0xe9e9e6
      : COLOURS[Math.floor(mixedUnit(key, "colour") * COLOURS.length)]!;
  kit.put(name, REACH_M, model, p, d, { tint, size: [k, k, k] });
}

/** What the map says of one side: none, along, across, or silent. */
function sideOf(
  tags: OsmTags,
  side: "left" | "right",
): "no" | "parallel" | "perpendicular" | undefined {
  const at =
    tags[`parking:${side}`] ??
    tags["parking:both"] ??
    tags[`parking:lane:${side}`] ??
    tags["parking:lane:both"];
  if (at === undefined) return undefined;
  if (["no", "separate", "no_parking", "no_stopping", "fire_lane"].includes(at))
    return "no";
  const o =
    tags[`parking:${side}:orientation`] ??
    tags["parking:both:orientation"] ??
    at;
  return o === "perpendicular" || o === "diagonal"
    ? "perpendicular"
    : "parallel";
}

/** How full the kerb of a street is that says nothing of parking. */
const GUESS: Readonly<Record<string, number>> = {
  residential: 0.62,
  living_street: 0.45,
  unclassified: 0.5,
  tertiary: 0.42,
  secondary: 0.25,
};

export function addParkedCars(kit: TryKit): void {
  const { frame } = kit.options;
  const isLeft = keepsLeft(frame.origin);
  const crossings = new Set(
    kit.nodes
      .filter(({ tags }) =>
        ["crossing", "bus_stop", "traffic_signals"].includes(
          tags["highway"] ?? "",
        ),
      )
      .map(
        ({ position: { lat, lng } }) => `${lat.toFixed(7)},${lng.toFixed(7)}`,
      ),
  );
  const tracks = new Lines<number>();
  for (const way of kit.ways)
    if (way.tags["railway"] === "tram") tracks.add(kit.line(way), way.id);
  for (const road of kit.roads) {
    const {
      feature: { tags, id },
      points,
      widthM,
    } = road;
    if (tags["bridge"] !== undefined && tags["bridge"] !== "no") continue;
    if (!points.some((p) => kit.has(p))) continue;
    const walk = walkLine(points);
    const marks = marksOf(road, kit.junctions, frame);
    const free = freeStretches(marks.lengthM, [
      ...marks.junctions.map(
        ({ atM, halfM }) => [atM - halfM - 6, atM + halfM + 6] as const,
      ),
      ...marks.nodes
        .filter(({ key }) => crossings.has(key))
        .map(({ atM }) => [atM - 6, atM + 6] as const),
    ]);
    for (const side of ["left", "right"] as const) {
      const said = sideOf(tags, side);
      const guess = GUESS[tags["highway"] ?? ""];
      if (said === "no" || (said === undefined && guess === undefined))
        continue;
      // ONE SIDE ONLY where two rows would leave no way through.
      if (
        said === undefined &&
        widthM < 5.6 &&
        side === (isLeft ? "right" : "left")
      )
        continue;
      if (
        said === undefined &&
        tags["lanes"] !== undefined &&
        Number(tags["lanes"]) > 3
      )
        continue;
      const fill = said === undefined ? guess! : 0.82;
      const across = said === "perpendicular";
      const s = side === "left" ? 1 : -1;
      const pitch = across ? 2.6 : 5.6;
      // Half on the kerb of a narrow street.
      const t =
        s * (widthM / 2 + (across ? 1.6 : widthM < 6.5 ? -0.35 : -1.05));
      const oneWay = tags["oneway"] === "yes";
      for (const [from, to] of free) {
        const n = Math.floor((to - from) / pitch);
        const start = from + (to - from - n * pitch) / 2;
        for (let k = 0; k < n; k += 1) {
          const key = `${id},${side},${k},${Math.round(from)}`;
          if (mixedUnit(key, "there") > fill) continue;
          const shift = (mixedUnit(key, "shift") - 0.5) * (across ? 0.2 : 0.7);
          const { p, d } = walk.at(start + (k + 0.5) * pitch + shift);
          const q = step(p, left(d), t + (mixedUnit(key, "in") - 0.5) * 0.14);
          if (
            !kit.has(q) ||
            kit.house(q) !== undefined ||
            tracks.all(q, 2.1).length > 0
          )
            continue;
          // Another street's lane, or a junction the map draws without a node.
          if (
            kit.streets
              .all(q, 9)
              .some(
                (o) =>
                  o.of !== road &&
                  o.d < o.of.widthM / 2 + 1.2 &&
                  Math.abs(o.dir.x * d.x + o.dir.y * d.y) < 0.9,
              )
          )
            continue;
          if (!kit.claim("car", q, across ? 2.2 : 4.6)) continue;
          const withRoad = oneWay || (side === "left") === isLeft;
          const f = across
            ? { x: -left(d).x * s, y: -left(d).y * s }
            : withRoad
              ? d
              : { x: -d.x, y: -d.y };
          const a = (mixedUnit(key, "turn") - 0.5) * 0.05;
          putCar(kit, key, q, {
            x: f.x * Math.cos(a) - f.y * Math.sin(a),
            y: f.x * Math.sin(a) + f.y * Math.cos(a),
          });
        }
      }
    }
  }
}

const ASPHALT = 0x6e6f73;
const BAY = { w: 2.55, l: 5 } as const;

export function addCarParks(kit: TryKit): void {
  for (const feature of kit.features) {
    const { tags } = feature;
    const single = tags["amenity"] === "parking_space";
    if (feature.type === "node" || (tags["amenity"] !== "parking" && !single))
      continue;
    const kind = tags["parking"] ?? "surface";
    if (
      !["surface", "street_side", "lane", "layby"].includes(kind) ||
      tags["building"] !== undefined
    )
      continue;
    if (tags["layer"]?.startsWith("-") || tags["access"] === "no") continue;
    for (const rings of enuPolygons(feature, kit.options.frame)) {
      const outer = rings[0]!;
      if (!kit.has(outer[0]!)) continue;
      const area = polygonAreaM2(rings);
      if (area < 9 || area > 60000) continue;
      const isIn = (p: EnuPoint) =>
        containsPoint(outer, p) &&
        !rings.slice(1).some((r) => containsPoint(r, p));
      if (!single) kit.patch(rings, ASPHALT, 420, 0.012);
      // THE AISLES say how the bays lie; without any, the longest edge does.
      const aisles = kit.roads.filter(
        ({ feature: f, points }) =>
          f.tags["highway"] === "service" && points.some(isIn),
      );
      let long = [outer.at(-1)!, outer[0]!] as [EnuPoint, EnuPoint];
      const len = ([a, b]: readonly [EnuPoint, EnuPoint]) =>
        Math.hypot(b.x - a.x, b.y - a.y);
      outer.forEach((p, i) => {
        const e = [p, outer[(i + 1) % outer.length]!] as [EnuPoint, EnuPoint];
        if (len(e) > len(long)) long = e;
      });
      const L = len(long);
      const d = {
        x: (long[1].x - long[0].x) / L,
        y: (long[1].y - long[0].y) / L,
      };
      const depth = area / L;
      const id = `${feature.type}${feature.id}`;
      const bay = (
        c: EnuPoint,
        into: EnuPoint,
        w: number,
        l: number,
        key: string,
        fill: number,
        line: boolean,
      ): boolean => {
        const n = left(into);
        const corners = [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].map(([s, t]) => step(step(c, into, (s! * l) / 2), n, (t! * w) / 2));
        const inner = corners.map((q) => ({
          x: c.x + (q.x - c.x) * 0.9,
          y: c.y + (q.y - c.y) * 0.9,
        }));
        if (
          !inner.every(isIn) ||
          kit.onStreet(c, 0.8) ||
          kit.house(c) !== undefined
        )
          return false;
        if (!kit.claim("bay", c, Math.min(w, l) * 0.93)) return false;
        if (line) {
          for (const t of [-w / 2, w / 2]) {
            const [a, b] = [
              step(step(c, into, -l / 2), n, t),
              step(step(c, into, l / 2), n, t),
            ];
            kit.strip(a, b, [-0.06, 0.06], kit.options.line, 130, 0.03);
          }
        }
        if (mixedUnit(key, "there") < fill) {
          const back = mixedUnit(key, "back") < 0.3 ? -1 : 1;
          const f = w > l ? n : into;
          putCar(kit, key, c, { x: f.x * back, y: f.y * back });
        }
        return true;
      };
      const fill = 0.35 + mixedUnit(id, "fill") * 0.45;
      if (single) {
        const c = {
          x: outer.reduce((s, p) => s + p.x, 0) / outer.length,
          y: outer.reduce((s, p) => s + p.y, 0) / outer.length,
        };
        if (
          area < 25 &&
          L > 3.5 &&
          kit.claim("bay", c, 1.9) &&
          mixedUnit(id, "there") < 0.6
        )
          putCar(kit, id, c, d);
        continue;
      }
      if (depth < 3.6 && L > 5) {
        // A lay-by: cars one behind the other.
        for (let k = 0; k < Math.floor(L / 5.8); k += 1) {
          const c0 = step(long[0], d, (k + 0.5) * 5.8);
          const c = [1, -1]
            .map((s) => step(c0, left(d), (s * depth) / 2))
            .find(isIn);
          if (
            c !== undefined &&
            mixedUnit(`${id},${k}`, "there") < 0.75 &&
            kit.claim("bay", c, 4.6)
          )
            putCar(kit, `${id},${k}`, c, d);
        }
        continue;
      }
      let made = 0;
      for (const { points, feature: f, widthM } of aisles) {
        const walk = walkLine(points);
        for (let k = 0; k < Math.floor(walk.lengthM / BAY.w); k += 1) {
          const { p, d: along } = walk.at((k + 0.5) * BAY.w);
          for (const s of [1, -1]) {
            const into = { x: left(along).x * s, y: left(along).y * s };
            if (
              bay(
                step(p, into, Math.max(widthM / 2, 2.6) + 0.2 + BAY.l / 2),
                into,
                BAY.w,
                BAY.l,
                `${id},${f.id},${k},${s}`,
                fill,
                true,
              )
            )
              made += 1;
          }
        }
      }
      if (made > area / 80) continue;
      // Rows from the longest edge: two rows of bays, then an aisle.
      const inward = isIn(step(step(long[0], d, L / 2), left(d), 1))
        ? left(d)
        : { x: -left(d).x, y: -left(d).y };
      const rows = Math.ceil(300 / 8);
      for (let r = 0; r < rows; r += 1) {
        const y =
          r === 0
            ? 0.2 + BAY.l / 2
            : 0.2 +
              BAY.l +
              6 +
              (r - 1) * 5 +
              Math.floor((r - 1) / 2) * 6 +
              BAY.l / 2;
        const into = r % 2 === 0 ? { x: -inward.x, y: -inward.y } : inward;
        for (let k = -60; k < 120; k += 1) {
          const c = step(step(long[0], d, (k + 0.5) * BAY.w), inward, y);
          if (
            Math.hypot(c.x - outer[0]!.x, c.y - outer[0]!.y) > 400 ||
            !isIn(c)
          )
            continue;
          bay(c, into, BAY.w, BAY.l, `${id},${r},${k}`, fill, true);
        }
      }
    }
  }
}
