/**
 * How roads are driven on and painted in a part of the world: the side to
 * keep to, the colour of the line between the two ways, the colour of cycle
 * and bus lanes, and the length of a dash.
 *
 * COARSE OUTLINES, no list of cities: a few points along the borders, a few
 * kilometres from the real ones at most places. A wrong answer next to a border
 * is a line of the neighbour's colour there.
 *
 * ASKED WITH ONE POINT OF A ROAD (its first), so two map cells that share the
 * road give it the same paint.
 *
 * @see road-habits.ts.md
 */

import type { LatLng } from "../model/osm-feature.js";
import type { Rgb } from "./feature-colours.js";

export interface RoadHabits {
  /** Cars keep to the left. */
  readonly keepsLeft: boolean;
  /** The line between the two ways is yellow; elsewhere white. */
  readonly yellowCentre: boolean;
  /** That line is two solid ones on any road, not on wide ones alone. */
  readonly doubleCentre: boolean;
  /** A cycle lane's usual colour; undefined where it is plain asphalt. */
  readonly cycleLane: Rgb | undefined;
  /** A bus lane's usual colour; undefined where it is plain asphalt. */
  readonly busLane: Rgb | undefined;
  /** Bus lanes say BUS. */
  readonly writesBus: boolean;
  /** A dash and the gap behind it in a town, metres. */
  readonly dash: readonly [lengthM: number, gapM: number];
}

/**
 * Coloured asphalt, as it looks after some years. Roads are drawn raw, so each
 * comes out lighter on the screen than its number.
 */
export const LANE_RED: Rgb = 0x6a2c24;
export const LANE_GREEN: Rgb = 0x284e32;
export const LANE_BLUE: Rgb = 0x2b4c72;

/** Corners, longitude before latitude. */
type Outline = readonly (readonly [lng: number, lat: number])[];

const box = (
  west: number,
  south: number,
  east: number,
  north: number,
): Outline => [
  [west, south],
  [east, south],
  [east, north],
  [west, north],
];

const BRITISH_ISLES: Outline = [
  [-11, 49.7],
  [-5, 49.8],
  [-1, 50.3],
  [1, 50.75],
  [1.5, 51.05],
  [2.2, 51.6],
  [2.2, 53.5],
  [0, 61.5],
  [-11, 61.5],
];

const JAPAN: Outline = [
  [122.6, 24],
  [128.2, 32.5],
  [128.9, 34],
  [129.6, 34.8],
  [132, 36],
  [136, 38],
  [139, 42],
  [140.5, 45.8],
  [142.3, 45.8],
  [145.4, 44.4],
  [145.4, 43.8],
  [146.2, 43.3],
  [142, 34],
  [143, 24],
];

const SOUTH_ASIA: Outline = [
  [61.6, 25],
  [62.8, 27.2],
  [61, 29.8],
  [66.3, 29.9],
  [66.3, 31],
  [69.3, 31.9],
  [70, 34],
  [71.1, 34.1],
  [71.5, 36.2],
  [74.6, 37.1],
  [76, 35.9],
  [78.2, 35.5],
  [79, 32.5],
  [78.7, 31.3],
  [81, 30.2],
  [84, 29.2],
  [86, 28],
  [89.5, 28.2],
  [91.7, 27.8],
  [94, 29.2],
  [97.3, 28.3],
  [97, 27.2],
  [95.2, 26.2],
  [94.2, 23.9],
  [93.3, 23.9],
  [93.2, 22.2],
  [92.6, 21.3],
  [92.3, 20.6],
  [88, 18],
  [82, 5],
  [74, -1.5],
  [72, -1.5],
  [66, 23],
];

const THAILAND: Outline = [
  [97.5, 6.4],
  [98.6, 10],
  [99.2, 11.7],
  [98.2, 15],
  [98.5, 16.3],
  [97.7, 18.2],
  [98, 19.7],
  [99.9, 20.4],
  [100.5, 20.2],
  [100.4, 19.5],
  [101.2, 19.5],
  [101.1, 17.7],
  [102.1, 18.2],
  [102.7, 17.9],
  [103.4, 18.4],
  [104.7, 17.4],
  [104.75, 16.5],
  [105.6, 15.6],
  [105.5, 14.4],
  [103, 14.2],
  [102.4, 13.6],
  [102.9, 11.7],
  [102.5, 11.5],
  [102.2, 6.3],
  [101.1, 5.7],
];

/** Malaysia to New Zealand, without New Caledonia and Vanuatu. */
const SOUTH_SEAS: Outline = [
  [94, 7],
  [97.5, 6.4],
  [101.1, 5.7],
  [102.2, 6.3],
  [105, 5],
  [112, 5],
  [116.5, 7.6],
  [119.5, 5.3],
  [126, 5],
  [130, 4],
  [141, 3],
  [156, 0],
  [163, -5],
  [163, -12],
  [157, -20],
  [160, -30],
  [165, -33],
  [180, -33],
  [180, -48],
  [165, -54],
  [110, -45],
  [110, -20],
  [94, -5],
];

const HONG_KONG: Outline = [
  [113.82, 22.13],
  [113.85, 22.42],
  [113.95, 22.46],
  [114.02, 22.5],
  [114.06, 22.515],
  [114.12, 22.53],
  [114.16, 22.56],
  [114.35, 22.57],
  [114.5, 22.45],
  [114.5, 22.13],
];

const MACAU = box(113.525, 22.1, 113.61, 22.215);

/** From Uganda and Kenya to the Cape. */
const AFRICA_SOUTH_EAST: Outline = [
  [41.9, 3.95],
  [39.5, 3.5],
  [38, 3.7],
  [36, 4.5],
  [34, 4.2],
  [32.2, 3.6],
  [31, 3.8],
  [30.8, 3.5],
  [31.3, 2.2],
  [30, 0.9],
  [29.6, -0.2],
  [29.6, -1.4],
  [30.45, -1.1],
  [30.85, -2.4],
  [30.5, -3.5],
  [29.8, -4.4],
  [29.3, -5],
  [30.8, -8.3],
  [28.9, -8.5],
  [28.4, -9.2],
  [28.7, -10.7],
  [28.4, -11.9],
  [29.8, -12.2],
  [29.8, -13.4],
  [28.3, -12.4],
  [26.9, -11.95],
  [25.3, -11.6],
  [24, -10.9],
  [24, -13],
  [22, -13],
  [22, -16.2],
  [23.4, -17.6],
  [21.4, -17.9],
  [18.4, -17.4],
  [11.7, -17.25],
  [11.5, -29],
  [17, -35.5],
  [28, -35],
  [34, -28],
  [41, -15.5],
  [40.7, -10.4],
  [40, -5],
  [41, -1.8],
  [41, 2.8],
];

const GUYANA_SURINAME: Outline = [
  [-60, 8.6],
  [-60.7, 5.2],
  [-59.8, 4.4],
  [-59.6, 1.8],
  [-56.5, 1.9],
  [-54.5, 2.3],
  [-54, 3.6],
  [-54.45, 5],
  [-53.95, 5.8],
  [-54, 6.4],
  [-58, 8],
];

const BAHAMAS: Outline = [
  [-79.4, 23.6],
  [-75.5, 22],
  [-73.8, 20.8],
  [-71, 20.9],
  [-71, 22.5],
  [-77, 27.5],
  [-79.4, 27],
];

/** Where cars keep to the left. */
const KEEPS_LEFT: readonly Outline[] = [
  BRITISH_ISLES,
  // The Channel Islands, Malta, Cyprus.
  box(-2.8, 49.1, -2, 49.8),
  box(14.1, 35.7, 14.7, 36.1),
  box(32.2, 34.5, 34.65, 35.75),
  JAPAN,
  SOUTH_ASIA,
  // The Andamans.
  box(92.1, 6.5, 94.2, 14),
  THAILAND,
  SOUTH_SEAS,
  HONG_KONG,
  MACAU,
  AFRICA_SOUTH_EAST,
  // Mauritius, the Seychelles.
  box(57.2, -20.6, 57.9, -19.9),
  box(46, -10.5, 56.6, -3.5),
  // Fiji on both sides of 180 degrees, Tonga, Samoa, the Cook Islands, Tarawa.
  box(176.8, -20.8, 180, -15.5),
  box(-180, -20.8, -178, -15.5),
  box(-176.5, -22, -173.5, -15),
  box(-172.9, -14.1, -171.3, -13.4),
  box(-160, -22, -157, -18),
  box(172.5, 0.8, 174, 3.5),
  GUYANA_SURINAME,
  BAHAMAS,
  // Jamaica, the Caymans, Bermuda, the Falklands.
  box(-78.5, 17.6, -76.1, 18.6),
  box(-81.5, 19.2, -79.7, 19.8),
  box(-65, 32.2, -64.6, 32.4),
  box(-61.5, -53, -57.6, -50.9),
  // Trinidad, Grenada to Saint Lucia, Barbados, Dominica, Antigua, Nevis,
  // Montserrat, Anguilla, the Virgin Islands.
  box(-62, 10, -60.4, 11.4),
  box(-61.9, 11.9, -60.8, 14.15),
  box(-59.7, 13, -59.4, 13.4),
  box(-61.5, 15.2, -61.2, 15.65),
  box(-62, 16.9, -61.6, 17.75),
  box(-62.9, 17.05, -62.5, 17.45),
  box(-62.3, 16.65, -62.1, 16.85),
  box(-63.2, 18.15, -62.9, 18.3),
  box(-65.1, 17.6, -64.2, 18.8),
];

const AMERICAS: Outline = [
  [-170, 72],
  [-62, 84],
  [-62, 60],
  [-50, 55],
  [-50, 30],
  [-30, 0],
  [-50, -57],
  [-80, -57],
  [-95, 0],
  [-170, 15],
];

/** Of the Americas, where the line between the two ways is white. */
const WHITE_AMERICAS: readonly Outline[] = [
  // Chile, west of the Andes.
  [
    [-82, -17.5],
    [-69.5, -17.5],
    [-68.2, -22],
    [-68.5, -27],
    [-70, -33],
    [-71.5, -39],
    [-71.8, -50],
    [-68.6, -52.5],
    [-68.6, -56],
    [-82, -56],
  ],
  // French Guiana, Guadeloupe and Martinique.
  box(-54.6, 2, -51.5, 6),
  box(-61.9, 14.3, -60.7, 16.6),
];

/** China, Korea and Taiwan. */
const CHINA_AND_KOREA: Outline = [
  [73.5, 39.5],
  [80, 42.3],
  [80.2, 45],
  [85.5, 47.5],
  [87.3, 49.1],
  [91, 46],
  [96.5, 42.7],
  [105, 41.6],
  [112, 43.6],
  [116.7, 46.5],
  [115.7, 47.8],
  [119.8, 49.8],
  [121, 53.5],
  [126, 52.8],
  [131, 47.8],
  [135, 48.4],
  [131, 44.8],
  [130.6, 42.5],
  [131, 38],
  [129.9, 37],
  [129.7, 35.1],
  [128.3, 34],
  [125, 32.8],
  [123, 26],
  [122.2, 24.5],
  [121, 21.5],
  [108, 17.5],
  [108, 21.5],
  [105.3, 23.3],
  [101.8, 21.2],
  [97.6, 24],
  [98.7, 27.5],
  [95, 29.3],
  [86, 28],
  [79, 31],
  [76, 36],
];

const NORWAY: Outline = [
  [4, 57.7],
  [11.45, 59],
  [11.8, 59.5],
  [12.5, 60.3],
  [12.2, 61.2],
  [12.1, 63],
  [14, 64.2],
  [14.5, 66.1],
  [16.4, 67.6],
  [18.2, 68.5],
  [20.3, 69],
  [25.5, 69],
  [25.8, 69.6],
  [28, 70.1],
  [29, 69],
  [31.2, 69.6],
  [31.5, 71.5],
  [4, 62],
];

/** Where the line between the two ways is yellow. */
const YELLOW_CENTRE: readonly Outline[] = [
  AMERICAS,
  CHINA_AND_KOREA,
  THAILAND,
  // Vietnam, Laos and Cambodia, the Philippines.
  [
    [101.8, 21.2],
    [105.3, 23.4],
    [108, 21.5],
    [110, 13],
    [105, 8.3],
    [102.5, 11.5],
    [105.5, 14.4],
    [102, 18],
  ],
  box(116.9, 4.6, 127, 21.2),
  NORWAY,
];

const NORTH_AMERICA = box(-170, 24.5, -50, 72);
const AUSTRALIA = box(112, -44.5, 155, -10);
const NEW_ZEALAND = box(166, -48, 180, -33);
/** The Netherlands and Belgium. */
const LOW_COUNTRIES: Outline = [
  [2.5, 51.1],
  [3.2, 50.7],
  [4.2, 50],
  [5.8, 49.5],
  [6.1, 50.3],
  [6.1, 51.8],
  [7.1, 52.3],
  [7.1, 53.6],
  [4.5, 53.6],
];

/** What a part of the world paints its cycle and bus lanes in. */
const LANE_COLOURS: readonly (readonly [
  where: Outline,
  cycle: Rgb | undefined,
  bus: Rgb | undefined,
])[] = [
  [NORTH_AMERICA, LANE_GREEN, LANE_RED],
  [BRITISH_ISLES, undefined, LANE_RED],
  [LOW_COUNTRIES, LANE_RED, undefined],
  [NEW_ZEALAND, LANE_GREEN, LANE_GREEN],
  [AUSTRALIA, LANE_GREEN, LANE_RED],
  [JAPAN, LANE_BLUE, undefined],
  [CHINA_AND_KOREA, undefined, undefined],
];

/** Where a bus lane is written on in letters of its own. */
const OTHER_LETTERS: readonly Outline[] = [
  CHINA_AND_KOREA,
  JAPAN,
  THAILAND,
  SOUTH_ASIA,
];

/** Whether a point is in an outline: how often a line east leaves it. */
function isIn(outline: Outline, { lat, lng }: LatLng): boolean {
  let inside = false;
  outline.forEach(([x1, y1], i) => {
    const [x0, y0] = outline.at(i - 1)!;
    if (y0 > lat === y1 > lat) return;
    if (lng < x0 + ((lat - y0) / (y1 - y0)) * (x1 - x0)) inside = !inside;
  });
  return inside;
}

const isInOneOf = (outlines: readonly Outline[], p: LatLng): boolean =>
  outlines.some((outline) => isIn(outline, p));

/** Places this close share their answer, degrees: about a kilometre. */
const STEP_DEG = 0.01;
/** The last answers; a city asks for a handful of places, thousands of times. */
const KEPT = new Map<string, RoadHabits>();
const MOST_KEPT = 500;

/**
 * The habits at a place. Everywhere else: right, white, plain asphalt.
 * Asked for the middle of a small square, so the answer does not hang on
 * which road asked first.
 */
export function roadHabitsAt({ lat, lng }: LatLng): RoadHabits {
  const [i, j] = [Math.floor(lat / STEP_DEG), Math.floor(lng / STEP_DEG)];
  const key = `${String(i)},${String(j)}`;
  let habits = KEPT.get(key);
  if (habits === undefined) {
    if (KEPT.size >= MOST_KEPT) KEPT.clear();
    habits = habitsIn({ lat: (i + 0.5) * STEP_DEG, lng: (j + 0.5) * STEP_DEG });
    KEPT.set(key, habits);
  }
  return habits;
}

function habitsIn(p: LatLng): RoadHabits {
  const keepsLeft = isInOneOf(KEEPS_LEFT, p);
  // HONG KONG and Macau lie in China's outline and paint as Britain does.
  const isBritish = isInOneOf([HONG_KONG, MACAU], p);
  const isAmerican = isIn(AMERICAS, p);
  const colours = LANE_COLOURS.find(([where]) => isIn(where, p));
  const isNorthAmerican = isIn(NORTH_AMERICA, p);
  return {
    keepsLeft,
    doubleCentre: isNorthAmerican,
    yellowCentre:
      !isBritish &&
      isInOneOf(YELLOW_CENTRE, p) &&
      !(isAmerican && (keepsLeft || isInOneOf(WHITE_AMERICAS, p))),
    cycleLane: colours?.[1],
    busLane: colours?.[2],
    writesBus: isBritish || !isInOneOf(OTHER_LETTERS, p),
    dash: isNorthAmerican ? [3, 9] : [3, 6],
  };
}
