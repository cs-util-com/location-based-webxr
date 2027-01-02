/**
 * The vehicles of a street: their sizes, and which of them are common in which
 * part of the world. Coarse areas of the Earth, never a list of cities.
 *
 * @see vehicle-kinds.ts.md
 */

import type { LatLng } from "../model/osm-feature.js";

/** Every kind, in the order of its number in the buffers. */
export const VEHICLE_KINDS = [
  "hatch",
  "sedan",
  "estate",
  "suv",
  "van",
  "pickup",
  "kei",
  "rickshaw",
  "truck",
  "bus",
  "bicycle",
] as const;
export type VehicleKind = (typeof VEHICLE_KINDS)[number];

/** Length, width and height, metres. */
export const VEHICLE_SIZE_M: Readonly<
  Record<VehicleKind, readonly [length: number, width: number, height: number]>
> = {
  hatch: [4.05, 1.76, 1.48],
  sedan: [4.7, 1.8, 1.44],
  estate: [4.65, 1.8, 1.48],
  suv: [4.6, 1.88, 1.7],
  van: [5.3, 1.98, 2.15],
  pickup: [5.5, 1.96, 1.84],
  kei: [3.4, 1.48, 1.78],
  rickshaw: [2.7, 1.32, 1.72],
  truck: [7.4, 2.3, 3.05],
  bus: [11.8, 2.52, 3.05],
  bicycle: [1.75, 0.6, 1.75],
};

/** The number of a kind in the buffers. */
export const vehicleNumber = (kind: VehicleKind): number =>
  VEHICLE_KINDS.indexOf(kind);

type Mix = readonly (readonly [VehicleKind, number])[];

/** The cars of everyday life by area; the shares add up to 1. */
const MIXES = {
  europe: [
    ["hatch", 0.4],
    ["estate", 0.15],
    ["sedan", 0.11],
    ["suv", 0.22],
    ["van", 0.12],
  ],
  northAmerica: [
    ["suv", 0.38],
    ["sedan", 0.27],
    ["pickup", 0.19],
    ["hatch", 0.07],
    ["van", 0.09],
  ],
  latinAmerica: [
    ["hatch", 0.38],
    ["sedan", 0.3],
    ["suv", 0.14],
    ["pickup", 0.1],
    ["van", 0.08],
  ],
  japan: [
    ["kei", 0.36],
    ["hatch", 0.22],
    ["van", 0.17],
    ["sedan", 0.14],
    ["suv", 0.11],
  ],
  southAsia: [
    ["hatch", 0.36],
    ["rickshaw", 0.26],
    ["suv", 0.16],
    ["sedan", 0.13],
    ["van", 0.09],
  ],
  southEastAsia: [
    ["hatch", 0.28],
    ["suv", 0.24],
    ["sedan", 0.2],
    ["pickup", 0.14],
    ["van", 0.14],
  ],
  eastAsia: [
    ["sedan", 0.42],
    ["suv", 0.34],
    ["hatch", 0.1],
    ["van", 0.14],
  ],
  africa: [
    ["hatch", 0.34],
    ["van", 0.2],
    ["sedan", 0.18],
    ["suv", 0.17],
    ["pickup", 0.11],
  ],
  middleEast: [
    ["sedan", 0.4],
    ["suv", 0.35],
    ["pickup", 0.12],
    ["hatch", 0.06],
    ["van", 0.07],
  ],
  oceania: [
    ["suv", 0.32],
    ["hatch", 0.25],
    ["pickup", 0.19],
    ["sedan", 0.14],
    ["van", 0.1],
  ],
} as const satisfies Record<string, Mix>;

export type VehicleArea = keyof typeof MIXES;

type Box = readonly [south: number, west: number, north: number, east: number];

/** The first box that holds a place names its area; Europe is the rest. */
const AREAS: readonly (readonly [VehicleArea, Box])[] = [
  ["japan", [30, 129.3, 45.6, 146]],
  ["japan", [24, 122.9, 30, 131.5]],
  ["northAmerica", [25.9, -170, 84, -50]],
  ["northAmerica", [24.3, -83, 25.9, -79.8]],
  ["northAmerica", [18, -161, 23, -154]],
  ["latinAmerica", [-57, -118, 32.6, -28]],
  ["oceania", [-48, 112, -10, 180]],
  ["oceania", [-30, -180, 0, -140]],
  ["southAsia", [5.6, 60.8, 37, 92.6]],
  ["southEastAsia", [-11, 92.6, 23, 141]],
  ["eastAsia", [18, 73.5, 53.5, 135]],
  ["middleEast", [12, 34.2, 39.8, 60.8]],
  ["middleEast", [22, 24.7, 31.7, 36.9]],
  ["africa", [-35.2, -25.5, 35.9, 51.5]],
];

const isIn = ({ lat, lng }: LatLng, [s, w, n, e]: Box): boolean =>
  lat >= s && lat <= n && lng >= w && lng <= e;

/** The area a place is in, for what drives there. */
export const vehicleAreaAt = (place: LatLng): VehicleArea =>
  // The south of Europe reaches below the north of Africa.
  isIn(place, [34.5, 19, 42, 34.7]) || isIn(place, [36, -10, 44, 19])
    ? "europe"
    : (AREAS.find(([, box]) => isIn(place, box))?.[0] ?? "europe");

/** The Low Countries, Denmark and the plain between them. */
const CYCLING: Box = [50.7, 2.5, 57.8, 12.7];

/** How many cyclists ride on a kilometre of a cycle lane. */
export function cyclistsPerKm(place: LatLng): number {
  if (isIn(place, CYCLING)) return 18;
  const area = vehicleAreaAt(place);
  return area === "europe" || area === "japan" ? 9 : 5;
}

/** The everyday vehicle for a number from 0 to 1. */
export function vehicleFor(area: VehicleArea, share: number): VehicleKind {
  const mix: Mix = MIXES[area];
  let left = share;
  for (const [kind, part] of mix) {
    left -= part;
    if (left < 0) return kind;
  }
  return mix[0]![0];
}

/** Where traffic keeps left. */
const LEFT: readonly Box[] = [
  [49.8, -10.7, 61, 1.8], // Britain and Ireland
  [35.7, 14.1, 36.1, 14.6], // Malta
  [34.5, 32.2, 35.7, 34.6], // Cyprus
  [30, 129.3, 45.6, 146], // Japan
  [24, 122.9, 30, 131.5], // its southern islands
  [5.6, 68, 27, 88.2], // India, Sri Lanka
  [25, 61.6, 31, 70], // southern Pakistan
  [27, 69.5, 35.5, 80], // northern India, Pakistan
  [26.3, 80, 30.4, 88.2], // Nepal and the north of India
  [20.6, 88, 28, 92.3], // Bangladesh, Bhutan
  [22, 89.7, 28.2, 96.3], // north-eastern India
  [5.6, 97.4, 17.5, 102.1], // Thailand, west and south
  [13.3, 99, 20.4, 101], // its north
  [14.4, 101, 17.8, 104.6], // its north-east
  [-11, 95, 7, 119.3], // Malaysia, Singapore, western Indonesia
  [-11, 119.3, 2, 141], // eastern Indonesia
  [22.13, 113.83, 22.56, 114.45], // Hong Kong
  [-48, 112, -10, 180], // Australia, New Zealand
  [-35.2, 16.4, -17, 33], // southern Africa
  [-27, 30, -11, 41], // Mozambique, Malawi, Zimbabwe
  [-18, 22, -8.2, 33], // Zambia
  [-11.7, 29.6, -1, 40.5], // Tanzania
  [-4.7, 33.9, 4.6, 41.9], // Kenya
  [-1.5, 29.6, 4.2, 35], // Uganda
  [17.7, -78.4, 18.6, -76.1], // Jamaica
  [10, -61.9, 18.5, -59.4], // the south-eastern Caribbean
];

/** Whether traffic keeps to the left at a place. */
export const drivesLeft = (place: LatLng): boolean =>
  LEFT.some((box) => isIn(place, box));
