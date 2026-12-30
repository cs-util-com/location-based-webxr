/** Trials `airport`, `cranes`, `terrace`, `play`: whole places with their things. */
import { containsPoint } from "../../spatial/point-in-ring.js";
import { parseLengthMetres } from "../building-heights.js";
import type { EnuPoint } from "../enu.js";
import type { Rgb } from "../feature-colours.js";
import { enuPolygons, polygonAreaM2 } from "../ground-tint.js";
import type { NearDetailBuilder } from "../near-details.js";
import { dedupe } from "../roads.js";
import { mixedUnit } from "../stable-jitter.js";
import { walkLine } from "../stair-steps.js";
import {
  bar,
  both,
  drum,
  left,
  NORTH,
  P,
  pick,
  step,
  type TryKit,
} from "./kit.js";

const FAR_M = 1020;
const WHITE = 0xf2f1ec;

// ------------------------------------------------------------------ airport

/** The digits as strokes in a box of 1 by 2: from, to. */
const SEG = {
  a: [0, 2, 1, 2],
  b: [1, 2, 1, 1],
  c: [1, 1, 1, 0],
  d: [0, 0, 1, 0],
  e: [0, 1, 0, 0],
  f: [0, 2, 0, 1],
  g: [0, 1, 1, 1],
} as const;
const DIGITS = [
  "abcdef",
  "bc",
  "abged",
  "abgcd",
  "fgbc",
  "afgcd",
  "afgedc",
  "abc",
  "abcdefg",
  "abcdfg",
];

function plane(b: NearDetailBuilder): void {
  // An airliner of 37 m: nose to the north.
  const W = 0xffffff;
  const ring = (y: number, r: number, h: number) =>
    Array.from({ length: 10 }, (_, k) =>
      P(
        Math.cos((k * Math.PI) / 5) * r,
        y,
        h + Math.sin((k * Math.PI) / 5) * r,
      ),
    );
  const body = [
    [-19, 0.25, 5.1],
    [-15, 1.1, 4.7],
    [-9, 1.95, 4.05],
    [11, 1.95, 3.9],
    [15, 1.7, 3.8],
    [17.3, 1.0, 3.5],
    [18.4, 0.15, 3.3],
  ] as const;
  for (let i = 1; i < body.length; i += 1) {
    const [m, n] = [body[i - 1]!, body[i]!];
    const [p, q] = [ring(m[0], m[1], m[2]), ring(n[0], n[1], n[2])];
    for (let k = 0; k < 10; k += 1)
      b.face([p[k]!, p[(k + 1) % 10]!, q[(k + 1) % 10]!, q[k]!], 0xeceded);
  }
  b.face(
    [
      P(-0.95, 16.2, 4.75),
      P(0.95, 16.2, 4.75),
      P(0.7, 17.1, 4.2),
      P(-0.7, 17.1, 4.2),
    ],
    0x23282d,
  );
  for (const s of [1, -1]) {
    b.face(
      [
        P(s * 1.99, -9, 4.35),
        P(s * 1.99, 12, 4.3),
        P(s * 1.93, 12, 4.62),
        P(s * 1.93, -9, 4.67),
      ],
      0x3d464e,
    );
    const slab = (
      f: readonly (readonly [number, number, number])[],
      rgb: Rgb,
    ) => {
      b.face(
        f.map(([x, y, h]) => P(s * x, y, h)),
        rgb,
      );
      b.face(
        f.map(([x, y, h]) => P(s * x, y, h - 0.3)),
        0xb9bcc0,
      );
    };
    slab(
      [
        [1.5, 4.5, 3.0],
        [17, -5.2, 4.1],
        [17, -6.9, 4.1],
        [6, -3.2, 3.3],
        [1.5, -3.2, 3.0],
      ],
      0xd2d5d7,
    );
    slab(
      [
        [0.6, -14.6, 5.2],
        [6.3, -18.2, 5.6],
        [6.3, -19.4, 5.6],
        [0.6, -17.8, 5.2],
      ],
      0xd2d5d7,
    );
    b.face(
      [
        P(s * 17, -5.2, 4.1),
        P(s * 17, -6.9, 4.1),
        P(s * 17.4, -7.4, 5.9),
        P(s * 17.4, -6.7, 5.9),
      ],
      W,
    );
    for (let k = 0; k < 8; k += 1) {
      const c = (j: number, y: number, r: number) =>
        P(
          s * 5.6 + Math.cos((j * Math.PI) / 4) * r,
          y,
          1.9 + Math.sin((j * Math.PI) / 4) * r,
        );
      b.face(
        [
          c(k, 5.2, 1.0),
          c(k + 1, 5.2, 1.0),
          c(k + 1, 1.2, 0.75),
          c(k, 1.2, 0.75),
        ],
        W,
      );
      b.face(
        [c(k, 5.18, 0.95), c(k + 1, 5.18, 0.95), P(s * 5.6, 5.0, 1.9)],
        0x33373b,
      );
    }
    drum(b, P(s * 3.2, -1.8, 0), 0.5, 0.5, 1.1, 0x26282a, 6);
    bar(b, P(s * 3.2, -1.8, 1), P(s * 2.2, -1.8, 3), 0.25, 0x8b8f93);
  }
  both(
    b,
    [P(0, -12.5, 5.8), P(0, -17.4, 11.4), P(0, -19.3, 11.4), P(0, -18, 5.2)],
    W,
  );
  drum(b, P(0, 14, 0), 0.35, 0.35, 0.8, 0x26282a, 6);
  bar(b, P(0, 14, 0.6), P(0, 14, 2.5), 0.22, 0x8b8f93);
  b.face(
    [
      P(-2.2, -18, 0.05),
      P(2.2, -18, 0.05),
      P(2.2, 17, 0.05),
      P(-2.2, 17, 0.05),
    ],
    0x7d7e80,
  );
}

export function addAirports(kit: TryKit): void {
  const ground: Readonly<Record<string, Rgb>> = {
    apron: 0x97968f,
    helipad: 0x7b7c80,
    runway: 0x56575b,
    taxiway: 0x6b6c70,
  };
  for (const f of kit.features) {
    const kind = f.tags["aeroway"] ?? "";
    if (f.type === "node" || ground[kind] === undefined) continue;
    const isArea =
      kind === "apron" ||
      kind === "helipad" ||
      f.tags["area"] === "yes" ||
      f.type === "relation";
    if (!isArea) continue;
    for (const rings of enuPolygons(f, kit.options.frame)) {
      if (f.tags["building"] !== undefined || f.tags["location"] === "roof")
        continue;
      kit.patch(rings, ground[kind]!, FAR_M, kind === "apron" ? -0.03 : 0);
    }
  }
  for (const way of kit.ways) {
    const kind = way.tags["aeroway"];
    if (
      (kind !== "runway" && kind !== "taxiway" && kind !== "taxilane") ||
      way.tags["area"] === "yes"
    )
      continue;
    const points = dedupe(kit.line(way));
    if (points.length < 2) continue;
    const isRunway = kind === "runway";
    const raw = parseLengthMetres(way.tags["width"]);
    const w = Math.min(80, Math.max(8, raw ?? (isRunway ? 45 : 18)));
    const paved = !/grass|dirt|ground|gravel/.test(way.tags["surface"] ?? "");
    for (let i = 1; i < points.length; i += 1) {
      const [a, b] = [points[i - 1]!, points[i]!];
      // Rounded joints, by a little more length.
      const l = Math.hypot(b.x - a.x, b.y - a.y);
      const d = { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
      const more = isRunway ? 0 : w * 0.16;
      if (isRunway && paved)
        for (const t of [-w / 2 - 5, w / 2])
          kit.strip(a, b, [t, t + 5], 0x7f8084, FAR_M, 0.03, 14);
      kit.strip(
        step(a, d, -more),
        step(b, d, more),
        [-w / 2, w / 2],
        paved ? (isRunway ? ground["runway"]! : ground["taxiway"]!) : 0x93935f,
        FAR_M,
        isRunway ? 0.07 : 0.02,
        14,
      );
      if (!isRunway && paved)
        kit.strip(a, b, [-0.16, 0.16], 0xe0b43a, 480, 0.09, 14);
    }
    if (!isRunway || !paved) continue;
    const walk = walkLine(points);
    const L = walk.lengthM;
    const mark = (s0: number, s1: number, t0: number, t1: number) => {
      const [a, b] = [walk.at(s0), walk.at(s1)];
      kit.strip(
        step(a.p, left(a.d), 0),
        step(b.p, left(b.d), 0),
        [t0, t1],
        WHITE,
        FAR_M,
        0.17,
        14,
      );
    };
    for (const t of [w / 2 - 1, -w / 2 + 0.1]) mark(0, L, t, t + 0.9);
    for (let s = 75; s + 30 < L - 75; s += 50) mark(s, s + 30, -0.45, 0.45);
    const refs =
      (way.tags["ref"] ?? way.tags["name"] ?? "").match(/\d+/g) ?? [];
    const bearing =
      (Math.atan2(
        points.at(-1)!.x - points[0]!.x,
        points.at(-1)!.y - points[0]!.y,
      ) *
        180) /
      Math.PI;
    const heading = (((bearing % 360) + 360) % 360) / 10;
    for (const end of [0, 1]) {
      const own = end === 0 ? heading : (heading + 18) % 36;
      // The number of an end is the way a plane heads there.
      const num =
        refs
          .map(Number)
          .sort(
            (m, n) =>
              Math.min(Math.abs(m - own), 36 - Math.abs(m - own)) -
              Math.min(Math.abs(n - own), 36 - Math.abs(n - own)),
          )[0] ??
        (Math.round(own) || 36);
      const S = (s: number) => (end === 0 ? s : L - s);
      const m = (s0: number, s1: number, t0: number, t1: number) => {
        const flip = end === 0 ? 1 : -1;
        mark(
          Math.min(S(s0), S(s1)),
          Math.max(S(s0), S(s1)),
          Math.min(t0 * flip, t1 * flip),
          Math.max(t0 * flip, t1 * flip),
        );
      };
      const bars = Math.max(2, Math.floor((w / 2 - 3) / 3.6));
      for (let k = 0; k < bars; k += 1)
        for (const s of [1, -1])
          m(6, 36, s * (2 + k * 3.6), s * (3.8 + k * 3.6));
      if (L > 1100) for (const s of [1, -1]) m(300, 345, s * 5, s * 9);
      String(num)
        .padStart(2, "0")
        .split("")
        .forEach((digit, i) => {
          for (const seg of DIGITS[Number(digit)]!) {
            const [x0, y0, x1, y1] = SEG[seg as keyof typeof SEG];
            // 3 m wide, 9 m long, read from the threshold: left is positive.
            const X = (x: number) => (i === 0 ? 4.4 : -1.4) - x * 3;
            m(
              44 + Math.min(y0, y1) * 4.5 - 0.5,
              44 + Math.max(y0, y1) * 4.5 + 0.5,
              X(x0) + 0.4,
              X(x1) - 0.4,
            );
          }
        });
    }
  }
  const tails = [0x2c4f86, 0xb8392f, 0xf0efe9, 0x2d7c6b, 0xe1a033, 0x34405a];
  for (const way of kit.ways) {
    if (way.tags["aeroway"] !== "parking_position") continue;
    const pts = dedupe(kit.line(way));
    if (pts.length < 2 || mixedUnit(String(way.id), "plane") > 0.6) continue;
    const [a, b] = [pts.at(-2)!, pts.at(-1)!];
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    const d = { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
    const at = step(b, d, -16);
    if (
      kit.claim("plane", at, 34) &&
      kit.house(at) === undefined &&
      kit.house(b) === undefined
    )
      kit.put("plane", FAR_M, plane, at, d, {
        tint: pick(tails, String(way.id), "tail"),
      });
  }
  for (const n of kit.nodes) {
    if (
      n.tags["aeroway"] !== "gate" &&
      n.tags["aeroway"] !== "parking_position"
    )
      continue;
    const p = kit.enu(n.position);
    if (mixedUnit(String(n.id), "plane") > 0.7) continue;
    // THE STAND is the nearest free apron round the gate, nose to the building.
    stand: for (let back = 20; back < 70; back += 5) {
      for (let k = 0; k < 16; k += 1) {
        const a = (k * Math.PI) / 8;
        const d = { x: Math.sin(a), y: Math.cos(a) };
        const at = step(p, d, -back);
        const parts = [
          [0, 21],
          [0, 10],
          [0, -21],
          [18, -6],
          [-18, -6],
          [9, 0],
          [-9, 0],
          [0, 0],
        ] as const;
        const isFree = parts.every(([x, y]) => {
          const q = step(step(at, d, y), left(d), x);
          return kit.house(q) === undefined && !kit.onStreet(q, 1);
        });
        if (!isFree || !kit.claim("plane", at, 37)) continue;
        kit.put("plane", FAR_M, plane, at, d, {
          tint: pick(tails, String(n.id), "tail"),
        });
        break stand;
      }
    }
  }
  // AN APRON whose stands nobody mapped has a few planes, small ones on a small one.
  for (const f of kit.features) {
    if (f.type === "node" || f.tags["aeroway"] !== "apron") continue;
    const id = `${f.type}${f.id}`;
    for (const rings of enuPolygons(f, kit.options.frame)) {
      const outer = rings[0]!;
      const area = polygonAreaM2(rings);
      if (area < 1500) continue;
      const k = area < 25000 ? 0.42 : 1;
      const xs = outer.map((p) => p.x);
      const ys = outer.map((p) => p.y);
      const turn = mixedUnit(id, "turn") * 6.28;
      const d = { x: Math.sin(turn), y: Math.cos(turn) };
      let made = 0;
      for (
        let t = 0;
        t < 60 && made < Math.min(7, area / (k < 1 ? 1400 : 6000));
        t += 1
      ) {
        const at = {
          x:
            Math.min(...xs) +
            mixedUnit(id, `x${t}`) * (Math.max(...xs) - Math.min(...xs)),
          y:
            Math.min(...ys) +
            mixedUnit(id, `y${t}`) * (Math.max(...ys) - Math.min(...ys)),
        };
        const parts = [
          [0, 19],
          [0, -19],
          [18, -6],
          [-18, -6],
          [0, 0],
        ] as const;
        const isFree = parts.every(([x, y]) => {
          const q = step(step(at, d, y * k), left(d), x * k);
          return containsPoint(outer, q) && kit.house(q) === undefined;
        });
        if (!isFree || !kit.claim("plane", at, 40 * k)) continue;
        kit.put("plane", FAR_M, plane, at, d, {
          tint: pick(tails, `${id},${t}`, "tail"),
          size: [k, k, k],
        });
        made += 1;
      }
    }
  }
}

// ------------------------------------------------------------------ building sites

const YELLOW = 0xffffff;
function lattice(
  b: NearDetailBuilder,
  a: readonly [number, number, number],
  c: readonly [number, number, number],
  w: number,
  bays: number,
  rgb: Rgb,
): void {
  // Along the height, or along the north: the two ways a crane has.
  const up = a[2] !== c[2] && a[1] === c[1];
  const at = (t: number, i: number, j: number) =>
    up
      ? P(a[0] + (i * w) / 2, a[1] + (j * w) / 2, a[2] + (c[2] - a[2]) * t)
      : P(
          a[0] + (i * w) / 2,
          a[1] + (c[1] - a[1]) * t,
          a[2] + (c[2] - a[2]) * t + ((j + 1) * w) / 2,
        );
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const;
  corners.forEach(([i, j], k) => {
    bar(b, at(0, i, j), at(1, i, j), 0.17, rgb);
    const [i1, j1] = corners[(k + 1) % 4]!;
    for (let n = 0; n < bays; n += 1) {
      const [t0, t1] = [n / bays, (n + 1) / bays];
      bar(
        b,
        at(t0, n % 2 === 0 ? i : i1, n % 2 === 0 ? j : j1),
        at(t1, n % 2 === 0 ? i1 : i, n % 2 === 0 ? j1 : j),
        0.09,
        rgb,
      );
    }
  });
}
const CRANE_M = 40;
function craneMast(b: NearDetailBuilder): void {
  b.box(P(0, 0, 0), NORTH, [4.5, 4.5, 0.8], 0x9c9a94);
  lattice(b, [0, 0, 0.8], [0, 0, CRANE_M], 1.7, 16, YELLOW);
}
function craneTop(b: NearDetailBuilder): void {
  b.box(P(0, 0, 0), NORTH, [2, 2, 0.9], YELLOW);
  b.box(P(1.5, 0.8, -0.6), NORTH, [1.5, 1.2, 1.9], 0xdfe4e6);
  lattice(b, [0, 1, 1], [0, 40, 1], 1.15, 26, YELLOW);
  lattice(b, [0, -1, 1], [0, -13, 1], 1.15, 8, YELLOW);
  lattice(b, [0, 0, 0.9], [0, 0, 7.5], 1.1, 4, YELLOW);
  bar(b, P(0, 0, 7.5), P(0, 28, 2.2), 0.09, 0x3c4043);
  bar(b, P(0, 0, 7.5), P(0, -12, 2.2), 0.09, 0x3c4043);
  b.box(P(0, -11.4, -1.6), NORTH, [2.6, 1.9, 2.7], 0xa5a29b);
  b.box(P(0, 25, 0.6), NORTH, [1.6, 1.3, 0.4], 0x3c4043);
  for (const s of [0.35, -0.35])
    bar(b, P(s, 25, 0.6), P(s * 0.3, 25, -19), 0.06, 0x3c4043);
  b.box(P(0, 25, -20), NORTH, [0.5, 0.35, 1], 0xc94b33);
}
function office(b: NearDetailBuilder): void {
  for (const h of [0.1, 2.75]) {
    b.box(P(0, 0, h), NORTH, [6, 2.45, 2.55], YELLOW);
    for (const y of [-1.7, 1.5])
      for (const s of [1, -1])
        b.box(P(s * 1.2, y, h + 1), NORTH, [1.5, 0.12, 1], 0x36424c);
  }
}
function heap(b: NearDetailBuilder): void {
  const ring = [
    [6, 0],
    [4.2, 3.4],
    [0, 4.4],
    [-4.8, 3],
    [-6.2, -0.4],
    [-3.6, -3.8],
    [1, -4.6],
    [4.8, -3],
  ] as const;
  ring.forEach(([x, y], i) => {
    const [x1, y1] = ring[(i + 1) % 8]!;
    b.face(
      [
        P(x, y, -0.1),
        P(x1, y1, -0.1),
        P(x1 * 0.45, y1 * 0.42, 1.8),
        P(x * 0.45, y * 0.42, 1.7),
      ],
      0x9a7b57,
    );
    b.face(
      [
        P(x * 0.45, y * 0.42, 1.7),
        P(x1 * 0.45, y1 * 0.42, 1.8),
        P(0.4, 0.2, 2.5),
      ],
      0xa5875f,
    );
  });
}
function digger(b: NearDetailBuilder): void {
  for (const s of [1, -1])
    b.box(P(s * 1.05, 0, 0), NORTH, [3.6, 0.6, 0.85], 0x33363a);
  b.box(P(0, -0.3, 0.95), NORTH, [3.4, 2.5, 1.1], YELLOW);
  b.box(P(-0.7, 0.55, 1.6), NORTH, [1.6, 1, 1.35], 0x36424c);
  b.box(P(-0.7, 0.55, 2.95), NORTH, [1.65, 1.05, 0.12], YELLOW);
  bar(b, P(0.45, 1, 1.6), P(0.45, 3.8, 4.5), 0.42, YELLOW);
  bar(b, P(0.45, 3.8, 4.5), P(0.45, 6.2, 2.6), 0.32, YELLOW);
  b.box(P(0.45, 6.2, 1.3), NORTH, [1, 1.1, 1.2], 0x4c5054);
}
function panel(b: NearDetailBuilder): void {
  b.box(P(0, 0, 0.12), NORTH, [2.96, 0.05, 1.95], 0xffffff);
  b.box(P(0, -1.5, 0), NORTH, [0.7, 0.3, 0.12], 0x8d8b87);
}
/** A gantry crane at a quay: its arm reaches north, over the water. */
function quayCrane(b: NearDetailBuilder): void {
  for (const x of [-8, 8]) {
    for (const y of [-9, 9]) b.box(P(x, y, 0), NORTH, [1.4, 1.2, 38], YELLOW);
    bar(b, P(x, -9, 13), P(x, 9, 13), 1.2, YELLOW);
    bar(b, P(x, -9, 14), P(x, 9, 34), 0.6, YELLOW);
  }
  for (const y of [-9, 9])
    for (const h of [12.5, 36]) bar(b, P(-8, y, h), P(8, y, h), 1.2, YELLOW);
  for (const x of [-3, 3]) bar(b, P(x, -22, 38), P(x, 46, 38), 1, YELLOW);
  for (let y = -20; y < 46; y += 6)
    bar(b, P(-3, y, 38), P(3, y, 38), 0.4, YELLOW);
  for (const x of [-3, 3]) {
    bar(b, P(x, 9, 38), P(0, 7, 58), 0.8, YELLOW);
    bar(b, P(x, -9, 38), P(0, 7, 58), 0.8, YELLOW);
    bar(b, P(0, 7, 58), P(x, 40, 38.5), 0.3, YELLOW);
  }
  b.box(P(0, -14, 38.6), NORTH, [9, 5, 4], 0xe4e6e6);
  b.box(P(0, 24, 34.5), NORTH, [3, 2.4, 2.4], 0xdfe4e6);
}

export function addSites(kit: TryKit): void {
  const colours = [0xe3b030, 0xe3b030, 0xd7dbdc, 0xc9492f, 0x4a76a8];
  for (const f of kit.features) {
    if (
      f.type === "node" ||
      (f.tags["landuse"] !== "construction" &&
        f.tags["building"] !== "construction")
    )
      continue;
    for (const rings of enuPolygons(f, kit.options.frame)) {
      const outer = rings[0]!;
      const area = polygonAreaM2(rings);
      if (area < 250 || !kit.has(outer[0]!)) continue;
      const id = `${f.type}${f.id}`;
      const isIn = (p: EnuPoint) =>
        containsPoint(outer, p) &&
        !rings.slice(1).some((r) => containsPoint(r, p));
      const isBuilt = f.tags["building"] !== undefined;
      if (!isBuilt) kit.patch(rings, 0xa88c67, 900, -0.03);
      for (let i = 0; i < outer.length; i += 1) {
        const [a, b] = [outer[i]!, outer[(i + 1) % outer.length]!];
        const l = Math.hypot(b.x - a.x, b.y - a.y);
        const d = { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
        const n = Math.floor(l / 3);
        for (let k = 0; k < n; k += 1) {
          const p = step(a, d, ((k + 0.5) * l) / n);
          if (
            kit.house(p) !== undefined ||
            kit.onStreet(p, 0.2) ||
            !kit.claim("fence", p, 2)
          )
            continue;
          kit.put("site-fence", 260, panel, p, d, {
            tint: Math.floor(k / 4) % 5 === 0 ? 0x5f86ad : 0xdcdedd,
            size: [1, l / n / 3, 1],
          });
        }
      }
      // Free places, the same at every visit.
      const xs = outer.map((p) => p.x);
      const ys = outer.map((p) => p.y);
      const box = [
        Math.min(...xs),
        Math.max(...xs),
        Math.min(...ys),
        Math.max(...ys),
      ] as const;
      const spot = (
        salt: string,
        room: number,
        apart: number,
      ): EnuPoint | undefined => {
        for (let t = 0; t < 40; t += 1) {
          const p = {
            x: box[0] + mixedUnit(id, `${salt}x${t}`) * (box[1] - box[0]),
            y: box[2] + mixedUnit(id, `${salt}y${t}`) * (box[3] - box[2]),
          };
          const free = [
            [0, 0],
            [room, 0],
            [-room, 0],
            [0, room],
            [0, -room],
          ].every(([x, y]) => {
            const q = { x: p.x + x!, y: p.y + y! };
            return (
              isIn(q) &&
              (isBuilt || kit.house(q) === undefined) &&
              !kit.onStreet(q, 1)
            );
          });
          if (free && kit.claim("site", p, apart)) return p;
        }
        return undefined;
      };
      const isRoadworks =
        Math.max(box[1] - box[0], box[3] - box[2]) ** 2 > area * 9;
      const cranes =
        isRoadworks || area < 900
          ? 0
          : area < 7000
            ? 1
            : Math.min(4, Math.round(area / 9000) + 1);
      for (let k = 0; k < cranes; k += 1) {
        const p = spot(`crane${k}`, 2.6, 34);
        if (p === undefined) continue;
        const high = 0.75 + mixedUnit(id, `high${k}`) * 0.55;
        const a = mixedUnit(id, `turn${k}`) * 2 * Math.PI;
        const tint = pick(colours, id, `tint${k}`);
        kit.put("crane-mast", FAR_M, craneMast, p, NORTH, {
          tint,
          size: [1, high, 1],
        });
        kit.put(
          "crane-top",
          FAR_M,
          craneTop,
          p,
          { x: Math.sin(a), y: Math.cos(a) },
          {
            tint,
            up: CRANE_M * high,
            size: [1, 1, Math.min(1.15, 0.7 + Math.sqrt(area) / 220)],
          },
        );
      }
      const more = Math.min(5, Math.ceil(area / 1800));
      for (let k = 0; k < more; k += 1) {
        const at = (salt: string, room: number) => spot(`${salt}${k}`, room, 9);
        const turn = mixedUnit(id, `way${k}`) * 6.28;
        const d = { x: Math.sin(turn), y: Math.cos(turn) };
        const heapAt = at("heap", 6);
        if (heapAt)
          kit.put("site-heap", 700, heap, heapAt, d, {
            size: [1, 0.8 + mixedUnit(id, `h${k}`) * 0.6, 1],
          });
        const dig = k < 3 ? at("digger", 4) : undefined;
        if (dig)
          kit.put("site-digger", 420, digger, dig, d, { tint: 0xe0a52b });
        const off = k < 2 ? at("office", 4) : undefined;
        if (off)
          kit.put("site-office", 520, office, off, d, {
            tint: pick([0xe5e6e4, 0x4f7ba6, 0xd9a441], id, "office"),
          });
      }
    }
  }
  for (const n of kit.nodes) {
    if (n.tags["man_made"] !== "crane") continue;
    const p = kit.enu(n.position);
    const type = n.tags["crane:type"] ?? "";
    if (/tower/.test(type)) {
      kit.put("crane-mast", FAR_M, craneMast, p, NORTH, { tint: 0xe3b030 });
      kit.put("crane-top", FAR_M, craneTop, p, NORTH, {
        tint: 0xe3b030,
        up: CRANE_M,
      });
    } else
      kit.put("crane-quay", FAR_M, quayCrane, p, NORTH, {
        tint: 0x4f7396,
        size:
          /portal|gantry/.test(type) || type === ""
            ? [0.5, 0.5, 0.5]
            : [0.8, 0.8, 0.8],
      });
  }
}

// ------------------------------------------------------------------ terraces and markets

function tableSet(b: NearDetailBuilder): void {
  drum(b, P(0, 0, 0), 0.05, 0.05, 0.72, 0x4d4a46, 5);
  drum(b, P(0, 0, 0.72), 0.42, 0.42, 0.04, 0xd8cdbb, 10);
  for (let k = 0; k < 4; k += 1) {
    const a = (k * Math.PI) / 2 + 0.4;
    const d = { x: Math.cos(a), y: Math.sin(a) };
    const c = P(d.x * 0.82, d.y * 0.82, 0);
    b.box({ ...c, h: 0.43 }, d, [0.42, 0.42, 0.05], 0x8a6a4a);
    b.box(P(d.x * 1.01, d.y * 1.01, 0.48), d, [0.05, 0.42, 0.42], 0x8a6a4a);
    for (const [s, t] of [
      [0.17, 0.17],
      [-0.17, 0.17],
      [0.17, -0.17],
      [-0.17, -0.17],
    ] as const)
      b.box(
        P(c.x + d.x * s - d.y * t, c.y + d.y * s + d.x * t, 0),
        d,
        [0.04, 0.04, 0.43],
        0x5d4a37,
      );
  }
  b.face(
    Array.from({ length: 8 }, (_, k) =>
      P(
        Math.cos((k * Math.PI) / 4) * 1.15,
        Math.sin((k * Math.PI) / 4) * 1.15,
        0.03,
      ),
    ),
    0xa79d8f,
  );
}
function parasol(b: NearDetailBuilder): void {
  drum(b, P(0, 0, 0), 0.035, 0.035, 2.75, 0xe4dccd, 5);
  const at = (k: number, r: number, h: number) =>
    P(
      Math.cos((k * Math.PI) / 4 + 0.39) * r,
      Math.sin((k * Math.PI) / 4 + 0.39) * r,
      h,
    );
  for (let k = 0; k < 8; k += 1) {
    b.face(
      [at(k, 1.45, 2.22), at(k + 1, 1.45, 2.22), P(0, 0, 2.8)],
      k % 2 === 0 ? 0xffffff : 0xfdfdfd,
    );
    b.face(
      [
        at(k, 1.45, 2.04),
        at(k + 1, 1.45, 2.04),
        at(k + 1, 1.45, 2.22),
        at(k, 1.45, 2.22),
      ],
      0xffffff,
    );
  }
}
function stall(b: NearDetailBuilder): void {
  for (const [x, y] of [
    [-1.4, -1],
    [1.4, -1],
    [1.4, 1],
    [-1.4, 1],
  ] as const)
    b.box(P(x, y, 0), NORTH, [0.06, 0.06, 2.3], 0x6d6a65);
  b.box(P(0, 0.55, 0), NORTH, [0.95, 2.7, 0.85], 0x9a7a55);
  const goods = [0xc8452f, 0xe0a030, 0x5d8a3a, 0xd9762c, 0x7a3f63, 0xe6d27a];
  goods.forEach((rgb, i) =>
    b.box(
      P(-1.12 + (i % 3) * 1.12, 0.32 + Math.floor(i / 3) * 0.45, 0.85),
      NORTH,
      [0.4, 0.95, 0.14],
      rgb,
    ),
  );
  for (let k = 0; k < 6; k += 1) {
    const [x0, x1] = [-1.65 + k * 0.55, -1.1 + k * 0.55];
    const rgb = k % 2 === 0 ? 0xffffff : 0xf1ede2;
    b.face(
      [P(x0, 1.5, 2.15), P(x1, 1.5, 2.15), P(x1, 0, 2.85), P(x0, 0, 2.85)],
      rgb,
    );
    b.face(
      [P(x0, 0, 2.85), P(x1, 0, 2.85), P(x1, -1.3, 2.3), P(x0, -1.3, 2.3)],
      rgb,
    );
    b.face(
      [P(x0, 1.5, 1.9), P(x1, 1.5, 1.9), P(x1, 1.5, 2.15), P(x0, 1.5, 2.15)],
      rgb,
    );
  }
}
const CLOTH = [
  0xefe6d2, 0xefe6d2, 0xb5463a, 0x3f6b57, 0xd8b465, 0xe9e4da, 0x7d3b3b,
  0x4a6785,
];
const EATS = new Set([
  "cafe",
  "restaurant",
  "bar",
  "pub",
  "ice_cream",
  "fast_food",
  "biergarten",
]);

export function addTerraces(kit: TryKit): void {
  const set = (key: string, p: EnuPoint, d: EnuPoint, cloth: Rgb) => {
    kit.put("terrace-table", 150, tableSet, p, d);
    kit.put("terrace-parasol", 320, parasol, p, d, {
      tint: cloth,
      size: [1, 0.95 + mixedUnit(key, "high") * 0.1, 1],
    });
  };
  for (const f of kit.features) {
    const { tags } = f;
    const id = `${f.type}${f.id}`;
    const cloth = pick(CLOTH, id, "cloth");
    if (
      f.type !== "node" &&
      (tags["leisure"] === "outdoor_seating" ||
        tags["amenity"] === "biergarten" ||
        tags["amenity"] === "marketplace")
    ) {
      if (tags["building"] !== undefined || tags["indoor"] === "yes") continue;
      const isMarket = tags["amenity"] === "marketplace";
      const [a, b] = isMarket ? [4.2, 5.6] : [3.0, 3.0];
      for (const rings of enuPolygons(f, kit.options.frame)) {
        const outer = rings[0]!;
        let long = [outer.at(-1)!, outer[0]!] as [EnuPoint, EnuPoint];
        const len = (e: readonly [EnuPoint, EnuPoint]) =>
          Math.hypot(e[1].x - e[0].x, e[1].y - e[0].y);
        outer.forEach((p, i) => {
          const e = [p, outer[(i + 1) % outer.length]!] as [EnuPoint, EnuPoint];
          if (len(e) > len(long)) long = e;
        });
        const d = {
          x: (long[1].x - long[0].x) / len(long),
          y: (long[1].y - long[0].y) / len(long),
        };
        // Paved ground under it: tables and stalls do not stand on a lawn.
        if (polygonAreaM2(rings) < 30000)
          kit.patch(rings, isMarket ? 0xb5a893 : 0xb09a80, 420, -0.02);
        let made = 0;
        for (let i = -30; i < 60 && made < 160; i += 1)
          for (let j = -30; j <= 30; j += 1) {
            const p = step(
              step(
                long[0],
                d,
                (i +
                  0.5 +
                  (isMarket
                    ? (mixedUnit(`${id},${i},${j}`, "east") - 0.5) * 0.22
                    : 0)) *
                  a,
              ),
              left(d),
              (j + 0.5) * b,
            );
            if (
              !outer.length ||
              !containsPoint(outer, p) ||
              rings.slice(1).some((r) => containsPoint(r, p)) ||
              kit.house(p) !== undefined
            )
              continue;
            if (
              mixedUnit(`${id},${i},${j}`, "there") > (isMarket ? 0.72 : 0.9) ||
              !kit.claim("terrace", p, 2.6)
            )
              continue;
            made += 1;
            if (isMarket)
              kit.put(
                "market-stall",
                320,
                stall,
                p,
                j % 2 === 0 ? left(d) : { x: d.y, y: -d.x },
                {
                  tint: pick(
                    CLOTH.concat([0xc8543c, 0x4d7d5a, 0x3f6d9c]),
                    `${id},${i},${j}`,
                    "cloth",
                  ),
                },
              );
            else set(`${id},${i},${j}`, p, d, cloth);
          }
        // A small one that the grid missed.
        if (made === 0 && !isMarket) {
          const c = {
            x: outer.reduce((s, p) => s + p.x, 0) / outer.length,
            y: outer.reduce((s, p) => s + p.y, 0) / outer.length,
          };
          if (kit.claim("terrace", c, 2.4) && kit.house(c) === undefined)
            set(id, c, d, cloth);
        }
      }
      continue;
    }
    const seats = tags["outdoor_seating"];
    if (
      !EATS.has(tags["amenity"] ?? "") ||
      seats === undefined ||
      seats === "no" ||
      seats === "separate" ||
      /roof|garden|patio|veranda|balcony/.test(seats)
    )
      continue;
    let p: EnuPoint | undefined;
    if (f.type === "node") p = kit.enu(f.position);
    else {
      const o = enuPolygons(f, kit.options.frame)[0]?.[0];
      if (o)
        p = {
          x: o.reduce((s, q) => s + q.x, 0) / o.length,
          y: o.reduce((s, q) => s + q.y, 0) / o.length,
        };
    }
    if (p === undefined || !kit.has(p)) continue;
    const at = p;
    // THE WALL that has open ground in front of it and lies nearest.
    const walls = kit
      .housesNear(at)
      .flatMap((ring) =>
        ring.map((a, i) => {
          const b = ring[(i + 1) % ring.length]!;
          const l = Math.hypot(b.x - a.x, b.y - a.y);
          if (l < 2.5) return undefined;
          const d = { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
          const t = Math.min(
            l,
            Math.max(0, (at.x - a.x) * d.x + (at.y - a.y) * d.y),
          );
          const foot = step(a, d, t);
          const n = [1, -1]
            .map((s) => ({ x: left(d).x * s, y: left(d).y * s }))
            .find(
              (m) => !containsPoint(ring, step(step(a, d, l / 2), m, 0.3)),
            )!;
          return n === undefined
            ? undefined
            : { a, d, l, t, n, far: Math.hypot(foot.x - at.x, foot.y - at.y) };
        }),
      )
      .filter(
        (w) =>
          w !== undefined &&
          w.far < 16 &&
          kit.house(step(step(w.a, w.d, w.t), w.n, 3)) === undefined,
      )
      .sort((x, y) => x!.far - y!.far);
    const wall = walls
      .map((w) => ({
        w: w!,
        road:
          kit.streets.all(step(step(w!.a, w!.d, w!.t), w!.n, 2), 28)[0]?.d ??
          24,
      }))
      .sort((x, y) => x.w.far + x.road * 0.5 - y.w.far - y.road * 0.5)[0]?.w;
    if (wall === undefined) continue;
    const n = 2 + Math.floor(mixedUnit(id, "tables") * 3);
    for (let row = 0; row < 2; row += 1)
      for (let k = 0; k < n; k += 1) {
        const t = wall.t + (k - (n - 1) / 2) * 3;
        if (t < 0.5 || t > wall.l - 0.5) continue;
        const q = step(step(wall.a, wall.d, t), wall.n, 1.9 + row * 3);
        if (
          kit.house(q) !== undefined ||
          kit.onStreet(q, 1.3) ||
          (row === 1 && mixedUnit(id, "deep") < 0.5) ||
          !kit.claim("terrace", q, 2.7)
        )
          continue;
        set(`${id},${k}`, q, wall.d, cloth);
      }
  }
}

// ------------------------------------------------------------------ playgrounds

const WOOD = 0xa67c4f;
function swing(b: NearDetailBuilder): void {
  for (const x of [-1.9, 1.9])
    for (const y of [-0.9, 0.9]) bar(b, P(x, y, 0), P(x, 0, 2.3), 0.1, WOOD);
  bar(b, P(-2, 0, 2.3), P(2, 0, 2.3), 0.12, WOOD);
  [-0.85, 0.85].forEach((x, i) => {
    const y = i === 0 ? 0.35 : -0.15;
    for (const s of [0.2, -0.2])
      bar(b, P(x + s, 0, 2.25), P(x + s, y, 0.52), 0.03, 0x4c5054);
    b.box(P(x, y, 0.48), NORTH, [0.22, 0.5, 0.05], 0xffffff);
  });
}
function slide(b: NearDetailBuilder): void {
  for (const [x, y] of [
    [-0.7, -1.9],
    [0.7, -1.9],
    [0.7, -0.5],
    [-0.7, -0.5],
  ] as const)
    b.box(P(x, y, 0), NORTH, [0.13, 0.13, 2.5], WOOD);
  b.box(P(0, -1.2, 1.35), NORTH, [1.5, 1.5, 0.1], WOOD);
  for (const x of [-0.72, 0.72])
    b.box(P(x, -1.2, 1.5), NORTH, [1.4, 0.05, 0.6], 0xffffff);
  for (const s of [1, -1])
    both(
      b,
      [
        P(s * 1, -2.2, 2.4),
        P(s * 1, -0.2, 2.4),
        P(0, -0.2, 3.2),
        P(0, -2.2, 3.2),
      ],
      0xffffff,
    );
  both(
    b,
    [
      P(-0.3, -0.45, 1.42),
      P(0.3, -0.45, 1.42),
      P(0.3, 1.9, 0.35),
      P(-0.3, 1.9, 0.35),
    ],
    0xc9ced1,
  );
  both(
    b,
    [
      P(-0.3, 1.9, 0.35),
      P(0.3, 1.9, 0.35),
      P(0.3, 2.5, 0.28),
      P(-0.3, 2.5, 0.28),
    ],
    0xc9ced1,
  );
  for (const x of [-0.32, 0.32])
    both(
      b,
      [P(x, -0.45, 1.4), P(x, 1.9, 0.33), P(x, 1.9, 0.55), P(x, -0.45, 1.65)],
      0xffffff,
    );
  for (const x of [-0.28, 0.28])
    bar(b, P(x, -2.7, 0), P(x, -1.95, 1.4), 0.07, WOOD);
  for (const t of [0.2, 0.45, 0.7, 0.95])
    bar(
      b,
      P(-0.28, -2.7 + 0.75 * t, 1.4 * t),
      P(0.28, -2.7 + 0.75 * t, 1.4 * t),
      0.06,
      WOOD,
    );
}
function net(b: NearDetailBuilder): void {
  drum(b, P(0, 0, 0), 0.08, 0.08, 3.6, 0x6c7276, 6);
  const at = (k: number, t: number) =>
    P(
      Math.cos((k * Math.PI) / 3) * 2.4 * (1 - t),
      Math.sin((k * Math.PI) / 3) * 2.4 * (1 - t),
      0.1 + 3.4 * t,
    );
  for (let k = 0; k < 6; k += 1) {
    bar(b, at(k, 0), at(k, 1), 0.05, 0xffffff);
    for (const t of [0.18, 0.36, 0.54, 0.72])
      bar(b, at(k, t), at(k + 1, t), 0.04, 0xffffff);
  }
}
function seesaw(b: NearDetailBuilder): void {
  b.box(P(0, 0, 0), NORTH, [0.3, 0.3, 0.55], 0x6c7276);
  bar(b, P(0, -1.6, 0.35), P(0, 1.6, 0.85), 0.16, 0xffffff);
  for (const [y, h] of [
    [-1.15, 0.45],
    [1.15, 0.8],
  ] as const)
    bar(b, P(-0.25, y, h + 0.2), P(0.25, y, h + 0.2), 0.05, 0x6c7276);
}
function sandpit(b: NearDetailBuilder): void {
  b.box(P(0, 0, 0), NORTH, [3.8, 3.8, 0.16], 0xe2cc98);
  for (const [x, y, d] of [
    [2, 0, NORTH],
    [-2, 0, NORTH],
    [0, 2, { x: 1, y: 0 }],
    [0, -2, { x: 1, y: 0 }],
  ] as const)
    b.box(P(x, y, 0), d, [4.25, 0.28, 0.3], WOOD);
}
const PLAY = { swing, slide, climbingframe: net, seesaw, sandpit } as const;
type Play = keyof typeof PLAY;
const PAINTS = [0xc9503f, 0xe0a93a, 0x4a84b0, 0x5b9a63];

export function addPlaygrounds(kit: TryKit): void {
  const put = (kind: Play, p: EnuPoint, d: EnuPoint, key: string) =>
    kit.put(`play-${kind}`, 220, PLAY[kind], p, d, {
      tint: pick(PAINTS, key, "paint"),
    });
  for (const n of kit.nodes) {
    const raw = n.tags["playground"] ?? "";
    const kind =
      (
        {
          basketswing: "swing",
          structure: "slide",
          playhouse: "slide",
          climbingwall: "climbingframe",
          balancebeam: "seesaw",
          springy: "seesaw",
        } as Record<string, Play>
      )[raw] ?? (raw in PLAY ? (raw as Play) : undefined);
    const p = kit.enu(n.position);
    if (kind === undefined || !kit.claim("play", p, 2.5)) continue;
    const a = mixedUnit(String(n.id), "turn") * 6.28;
    put(kind, p, { x: Math.sin(a), y: Math.cos(a) }, String(n.id));
  }
  for (const f of kit.features) {
    if (
      f.type === "node" ||
      f.tags["leisure"] !== "playground" ||
      f.tags["indoor"] === "yes" ||
      f.tags["building"] !== undefined
    )
      continue;
    for (const rings of enuPolygons(f, kit.options.frame)) {
      const outer = rings[0]!;
      const area = polygonAreaM2(rings);
      if (area < 25 || !kit.has(outer[0]!)) continue;
      const id = `${f.type}${f.id}`;
      if (area < 2500)
        kit.patch(
          rings,
          pick([0xd9c290, 0xd9c290, 0xb98a6c, 0xc2a57a], id, "ground"),
          420,
          0.004,
        );
      const xs = outer.map((p) => p.x);
      const ys = outer.map((p) => p.y);
      const order: Play[] = [
        "slide",
        "swing",
        "sandpit",
        "climbingframe",
        "seesaw",
        "swing",
        "slide",
        "seesaw",
      ];
      const want = Math.min(12, Math.max(1, Math.round(area / 65)));
      let made = 0;
      for (let t = 0; t < 90 && made < want; t += 1) {
        const p = {
          x:
            Math.min(...xs) +
            mixedUnit(id, `x${t}`) * (Math.max(...xs) - Math.min(...xs)),
          y:
            Math.min(...ys) +
            mixedUnit(id, `y${t}`) * (Math.max(...ys) - Math.min(...ys)),
        };
        const room = area < 80 ? 1.2 : 2.3;
        if (
          ![
            [0, 0],
            [room, 0],
            [-room, 0],
            [0, room],
            [0, -room],
          ].every(
            ([x, y]) =>
              containsPoint(outer, { x: p.x + x!, y: p.y + y! }) &&
              !kit.onStreet(p, 1) &&
              kit.house(p) === undefined,
          )
        )
          continue;
        if (!kit.claim("play", p, area < 80 ? 3.2 : 5)) continue;
        const a = mixedUnit(id, `turn${t}`) * 6.28;
        put(
          order[made % order.length]!,
          p,
          { x: Math.sin(a), y: Math.cos(a) },
          `${id},${made}`,
        );
        made += 1;
      }
    }
  }
}
