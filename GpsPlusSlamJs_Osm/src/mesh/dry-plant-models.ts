/**
 * The plants and stones of dry country as small models: low bushes, dry grass,
 * stones, agaves and cacti, each of a few dozen triangles.
 *
 * Real sizes in metres, foot at 0. A copy is stretched a little, turned and
 * tinted, so that two that stand together are not twins.
 *
 * @see dry-plant-models.ts.md
 */

import { shade, type NearDetailBuilder, type Point3 } from "./near-details.js";
import {
  COPY_TINT,
  type NearModelBuilder,
  type NearModelId,
} from "./near-models.js";
import type { Rgb } from "./feature-colours.js";
import { mixedBits } from "./stable-jitter.js";

/** In the order of `dry-plants.ts`' choice: the plain ones first. */
export const DRY_PLANT_KINDS = [
  "bush",
  "tuft",
  "stone",
  "agave",
  "pear",
  "barrel",
  "column",
] as const;
export type DryPlantKind = (typeof DRY_PLANT_KINDS)[number];

/** Blooms and ribs: what does not take the copy's own tint. */
const FRUIT: Rgb = 0xa8465a;
const BARREL_TOP: Rgb = 0xc9b25a;

const TURN = 2 * Math.PI;

/** A number in -1..1 that is the same at every build. */
const wobble = (i: number, salt: number): number =>
  2 * mixedBits(Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(salt, 0x85ebca6b)) - 1;

/** A ring of `n` points about the vertical through `c`. */
function ring(
  c: Point3,
  n: number,
  radius: (i: number) => number,
  start = 0,
): Point3[] {
  return Array.from({ length: n }, (_, i) => {
    const angle = start + (i / n) * TURN;
    return {
      x: c.x + radius(i) * Math.cos(angle),
      y: c.y + radius(i) * Math.sin(angle),
      h: c.h,
    };
  });
}

/** The faces between two rings of equally many points, the lower one first. */
function wall(
  out: NearDetailBuilder,
  low: readonly Point3[],
  high: readonly Point3[],
  rgb: Rgb,
): void {
  low.forEach((p, i) => {
    const j = (i + 1) % low.length;
    out.face([p, low[j]!, high[j]!], rgb);
    out.face([p, high[j]!, high[i]!], rgb);
  });
}

/** The faces from a ring up to a tip. */
function cap(
  out: NearDetailBuilder,
  low: readonly Point3[],
  tip: Point3,
  rgb: Rgb,
): void {
  low.forEach((p, i) => out.face([p, low[(i + 1) % low.length]!, tip], rgb));
}

/** A lump, widest above its foot: a bush or, lower and harder, a stone. */
function lump(
  out: NearDetailBuilder,
  at: Point3,
  n: number,
  [radius, height]: readonly [number, number],
  [waist, rough]: readonly [number, number],
  salt: number,
): void {
  const r = (i: number, k: number): number =>
    radius * (1 + rough * wobble(i, salt + k));
  const foot = ring(at, n, (i) => waist * r(i, 0));
  const middle = ring(at, n, (i) => r(i, 1), 0.3).map((p, i) => ({
    ...p,
    h: at.h + height * (0.5 + 0.35 * rough * wobble(i, salt + 2)),
  }));
  wall(out, foot, middle, COPY_TINT);
  const tip = {
    x: at.x + 0.25 * radius * wobble(1, salt + 3),
    y: at.y + 0.25 * radius * wobble(2, salt + 3),
    h: at.h + height,
  };
  cap(out, middle, tip, COPY_TINT);
}

/** A thin leaf seen from both sides, from its foot over its bend to its tip. */
function leaf(
  out: NearDetailBuilder,
  foot: Point3,
  angle: number,
  [reach, height, width]: readonly [number, number, number],
  rgb: Rgb,
): void {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const at = (along: number, across: number, h: number): Point3 => ({
    x: foot.x + c * along - s * across,
    y: foot.y + s * along + c * across,
    h: foot.h + h,
  });
  const [left, right] = [-1, 1].map((side) =>
    at(reach * 0.35, (side * width) / 2, height * 0.5),
  ) as [Point3, Point3];
  const [low, tip] = [at(0.03, 0, 0), at(reach, 0, height)];
  for (const corners of [
    [low, left, right],
    [left, tip, right],
  ]) {
    out.face(corners, rgb);
    out.face([...corners].reverse(), rgb);
  }
}

/** A flat pad of a prickly pear, standing on `foot` and leaning a little. */
function pad(
  out: NearDetailBuilder,
  foot: Point3,
  angle: number,
  [height, lean]: readonly [number, number],
): Point3 {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const at = (across: number, up: number): Point3 => ({
    x: foot.x + c * across * height - s * lean * up * height,
    y: foot.y + s * across * height + c * lean * up * height,
    h: foot.h + up * height,
  });
  const edge = [
    at(0.06, 0),
    at(0.36, 0.45),
    at(0.24, 0.92),
    at(-0.24, 0.92),
    at(-0.36, 0.45),
  ];
  out.face(edge, COPY_TINT);
  out.face([...edge].reverse(), COPY_TINT);
  return at(0.1, 0.9);
}

/** A round stem through `points`, each with its radius, with a blunt end. */
function stem(
  out: NearDetailBuilder,
  n: number,
  points: readonly (readonly [Point3, number])[],
): void {
  const rings = points.map(([c, radius]) => ring(c, n, () => radius));
  for (let k = 1; k < rings.length; k += 1) {
    wall(out, rings[k - 1]!, rings[k]!, COPY_TINT);
  }
  const [last, radius] = points.at(-1)!;
  cap(out, rings.at(-1)!, { ...last, h: last.h + 0.8 * radius }, COPY_TINT);
}

const O: Point3 = { x: 0, y: 0, h: 0 };

/**
 * Forked twigs from one foot, each with two uneven tips: a ragged outline that
 * light shows through. A solid clump of so few faces is a rock.
 */
function drawBush(out: NearDetailBuilder, salt: number): void {
  const count = 20;
  for (let i = 0; i < count; i += 1) {
    // FROM FLAT TO UPRIGHT, each a golden angle on from the last.
    const tilt = 0.25 + 1.2 * ((i + 0.5) / count);
    const angle = i * 2.4 + 0.5 * wobble(i, salt);
    const at = (along: number, across: number): Point3 => ({
      x: along * Math.cos(tilt) * Math.cos(angle) - across * Math.sin(angle),
      y: along * Math.cos(tilt) * Math.sin(angle) + across * Math.cos(angle),
      h: 0.9 * along * Math.sin(tilt),
    });
    const long = 0.9 + 0.2 * wobble(i, salt + 1);
    const short = long * (0.72 + 0.16 * wobble(i, salt + 2));
    const side = i % 2 === 0 ? 1 : -1;
    const twig = [at(0.04, 0), at(long, 0.15 * side), at(short, -0.19 * side)];
    out.face(twig, COPY_TINT);
    out.face([...twig].reverse(), COPY_TINT);
  }
}

function drawTuft(out: NearDetailBuilder, salt: number): void {
  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * TURN + 0.35 * wobble(i, salt);
    const height = 0.36 + 0.14 * wobble(i, salt + 1);
    const reach = 0.2 + 0.1 * wobble(i, salt + 2);
    leaf(out, O, angle, [reach, height, 0.075], COPY_TINT);
  }
}

function drawAgave(out: NearDetailBuilder): void {
  for (let i = 0; i < 8; i += 1) {
    // THE OUTER LEAVES LIE, the inner ones stand.
    const isInner = i >= 5;
    const angle = isInner ? (i / 3) * TURN : (i / 5) * TURN + 0.4;
    leaf(
      out,
      O,
      angle,
      isInner ? [0.25, 0.75, 0.16] : [0.62, 0.42, 0.2],
      COPY_TINT,
    );
  }
}

function drawPear(out: NearDetailBuilder): void {
  const first = pad(out, O, 0.2, [0.5, 0.12]);
  const beside = pad(out, { x: 0.28, y: 0.1, h: 0 }, 1.3, [0.44, -0.25]);
  pad(out, { x: -0.25, y: -0.12, h: 0 }, 2.2, [0.42, 0.3]);
  const second = pad(out, first, 0.9, [0.4, -0.2]);
  pad(out, { ...first, x: first.x - 0.18 }, 2.6, [0.34, 0.35]);
  pad(out, beside, 0.1, [0.34, 0.1]);
  cap(
    out,
    ring(second, 3, () => 0.05),
    { ...second, h: second.h + 0.1 },
    FRUIT,
  );
}

function drawBarrel(out: NearDetailBuilder): void {
  const at = (h: number): Point3 => ({ ...O, h });
  const rings = [
    ring(at(0), 6, () => 0.22),
    ring(at(0.3), 6, () => 0.32),
    ring(at(0.56), 6, () => 0.2),
  ] as const;
  wall(out, rings[0], rings[1], COPY_TINT);
  wall(out, rings[1], rings[2], COPY_TINT);
  cap(out, rings[2], at(0.62), BARREL_TOP);
}

/** A tall cactus with `arms`: how high each begins, its side and its length. */
function drawColumn(
  out: NearDetailBuilder,
  arms: readonly (readonly [h: number, angle: number, length: number])[],
): void {
  // RIBS: every other point lies deeper, so that the sides catch the light.
  const ribbed = (h: number, radius: number): Point3[] =>
    ring({ ...O, h }, 10, (i) => radius * (i % 2 === 0 ? 1 : 0.68));
  const top = ribbed(3.8, 0.19);
  wall(out, ribbed(0, 0.23), top, COPY_TINT);
  cap(out, top, { ...O, h: 4 }, COPY_TINT);
  for (const [h, angle, length] of arms) {
    const at = (away: number, up: number): Point3 => ({
      x: away * Math.cos(angle),
      y: away * Math.sin(angle),
      h: h + up,
    });
    stem(out, 3, [
      [at(0.12, -0.1), 0.09],
      [at(0.55, 0.16), 0.13],
      [at(0.6, length), 0.1],
    ]);
  }
}

/** How far the large and the small ones are seen, and how many at most. */
const LARGE = { reachM: 260, most: 1000, castsShadow: true } as const;
const SMALL = { reachM: 90, most: 600 } as const;

/** The shapes of each kind, added to `models`. */
export function addDryPlantModels(
  models: NearModelBuilder,
): Readonly<Record<DryPlantKind, readonly NearModelId[]>> {
  const large = models.kind("dry plants", LARGE);
  const small = models.kind("dry grass and stones", SMALL);
  return {
    bush: [1, 20].map((salt) => large((out) => drawBush(out, salt))),
    tuft: [1, 20].map((salt) => small((out) => drawTuft(out, salt))),
    stone: [3, 30].map((salt) =>
      small((out) => lump(out, O, 5, [0.3, 0.26], [0.95, 0.3], salt)),
    ),
    agave: [large(drawAgave)],
    pear: [large(drawPear)],
    barrel: [small(drawBarrel)],
    column: [
      large((out) => drawColumn(out, [])),
      large((out) => drawColumn(out, [[1.7, 0.4, 1.5]])),
      large((out) =>
        drawColumn(out, [
          [1.9, 0.2, 1.6],
          [1.5, 3.5, 1.1],
        ]),
      ),
    ],
  };
}

/** The tones a copy of each kind takes one of. */
export const DRY_PLANT_TONES: Readonly<Record<DryPlantKind, readonly Rgb[]>> = {
  bush: [0xa09d68, 0x8d945c, 0xada477, 0x868d5f, 0x9a8f70],
  tuft: [0xcdb877, 0xbfa668, 0xd6c78c, 0xb3a06a],
  stone: [0xa99b87, 0x94887a, 0xb8a78e, 0xa58f78],
  agave: [0x7f9480, 0x8b9c84, 0x76896f],
  pear: [0x7f9159, 0x8b985f, 0x748652],
  barrel: [0x74834f, 0x808a58],
  column: [0x6f8152, 0x7a8a5b, 0x667a4e],
};

/** One tone a shade lighter or darker, `t` in 0..1. */
export const toneOf = (kind: DryPlantKind, pick: number, t: number): Rgb => {
  const tones = DRY_PLANT_TONES[kind];
  return shade(tones[Math.floor(pick * tones.length)]!, 0.9 + 0.2 * t);
};
