/**
 * The paint of a vehicle and the clothes of who rides, from its seed: mostly
 * white, grey and black, as on any street, with a few colours between.
 *
 * @see vehicle-colours.ts.md
 */

import { mixedBits } from "./stable-jitter.js";
import type { VehicleArea, VehicleKind } from "./vehicle-kinds.js";

type Rgb = readonly [number, number, number];

/** Paints with their shares, which add up to 1. */
type Paints = readonly (readonly [rgb: number, share: number])[];

const CAR: Paints = [
  [0xe9eaea, 0.25],
  [0xb3b7bb, 0.15],
  [0x75797e, 0.17],
  [0x26282c, 0.19],
  [0x2b4569, 0.08],
  [0x8c2622, 0.07],
  [0x4f6f8f, 0.03],
  [0x53604a, 0.02],
  [0xb9a98a, 0.02],
  [0xc4602c, 0.02],
];
const VAN: Paints = [
  [0xeceded, 0.68],
  [0x9b9fa3, 0.14],
  [0x2e3136, 0.08],
  [0x2f5688, 0.05],
  [0xd0a52e, 0.05],
];
/** Light colours are usual where the sun is strong. */
const LIGHT: Paints = [
  [0xefefec, 0.46],
  [0xbfc2c4, 0.2],
  [0x85888b, 0.12],
  [0x2b2d31, 0.1],
  [0x8c2622, 0.06],
  [0x34557d, 0.06],
];
const CLOTHES: Paints = [
  [0x2e3742, 0.2],
  [0x8f2f2b, 0.1],
  [0x3f6b53, 0.1],
  [0xd9d6cc, 0.16],
  [0x3d6ea0, 0.14],
  [0xd2913b, 0.08],
  [0x6b4a66, 0.08],
  [0x77797b, 0.14],
];
const TROUSERS: Paints = [
  [0x27303f, 0.4],
  [0x1f2022, 0.25],
  [0x6e6552, 0.2],
  [0x8b8d8f, 0.15],
];
/** The buses of a town all wear one livery. */
const LIVERIES: readonly (readonly [body: number, foot: number])[] = [
  [0xe8e8e4, 0xa62b26],
  [0xe3b53a, 0x3d3f42],
  [0xe9e9e6, 0x2f6ea3],
  [0xe7e8e4, 0x3c8052],
  [0xb5322c, 0xd9d9d4],
  [0x3d78a8, 0xe5e5e0],
];
const TAXI = 0xe7b12c;

const AREAS_IN_THE_SUN: ReadonlySet<VehicleArea> = new Set([
  "middleEast",
  "southAsia",
  "southEastAsia",
  "africa",
  "japan",
]);

function pick(paints: Paints, share: number): number {
  let left = share;
  for (const [rgb, part] of paints) {
    left -= part;
    if (left < 0) return rgb;
  }
  return paints[0]![0];
}

const toRgb = (hex: number, tone: number): Rgb => [
  Math.min(1, (((hex >> 16) & 255) / 255) * tone),
  Math.min(1, (((hex >> 8) & 255) / 255) * tone),
  Math.min(1, ((hex & 255) / 255) * tone),
];

/**
 * The first and second colour, sRGB from 0 to 1, for a seed from 0 to 1.
 * `livery` (0 to 1) is the town's, for its buses.
 */
export function vehicleColours(
  kind: VehicleKind,
  seed: number,
  area: VehicleArea,
  livery: number,
): readonly [first: Rgb, second: Rgb] {
  const draw = (n: number): number =>
    mixedBits(Math.floor(seed * 2 ** 30) + n * 7919);
  const tone = 0.93 + 0.14 * draw(1);
  const of = (first: number, second: number) =>
    [toRgb(first, tone), toRgb(second, tone)] as const;
  switch (kind) {
    case "bicycle":
      return of(pick(CLOTHES, draw(2)), pick(TROUSERS, draw(3)));
    case "bus": {
      const [body, foot] = LIVERIES[Math.floor(livery * LIVERIES.length)]!;
      return of(body, foot);
    }
    case "rickshaw":
      return draw(2) < 0.7 ? of(0x2f7d4a, 0xd8ab2f) : of(0xd8ab2f, 0x26282a);
    case "truck":
      return of(
        pick(VAN, draw(2)),
        draw(3) < 0.75 ? 0xe6e6e3 : pick(CAR, draw(4)),
      );
    case "van":
      return of(pick(VAN, draw(2)), DARK);
    default:
      return of(carPaint(kind, area, draw), DARK);
  }
}

/** The paint of a passenger car. */
function carPaint(
  kind: VehicleKind,
  area: VehicleArea,
  draw: (n: number) => number,
): number {
  if (area === "northAmerica" && kind !== "pickup" && draw(5) < 0.1) {
    return TAXI;
  }
  return pick(AREAS_IN_THE_SUN.has(area) ? LIGHT : CAR, draw(2));
}

const DARK = 0x26282c;
