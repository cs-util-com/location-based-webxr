/**
 * What the front of a building looks like: a table of front types and the
 * choice of one for a building from its tags, size, place and neighbours.
 *
 * DATA, NOT CODE. A front type is one row (floor height, bay, window size,
 * glazing, rhythm); a new kind of house is a new row. The code only filters
 * the rows by use, age, floors and how the building stands, then picks one by
 * weight, seeded from the building's key: the same building has the same front
 * on every visit and its neighbour a different one.
 *
 * BLANK IS AN ANSWER. A garage, a shed, a roof on posts, a hall the map says
 * nothing about or a tower of unknown use gets no windows rather than wrong
 * ones.
 *
 * @see front-rules.ts.md
 */

import type { OsmTags } from "../model/osm-feature.js";
import type { FrontRegion } from "./front-regions.js";
import { mixedUnit as unit } from "./stable-jitter.js";

/**
 * How a window is made, as the renderer draws it. The values are packed
 * (4 bits).
 */
export const GLAZING = {
  /** One pane in a frame. */
  plain: 0,
  /** Two leaves with a small light over them. */
  casement: 1,
  /** An upper and a lower half that slide. */
  sash: 2,
  /** A wide pane and a narrow leaf beside it. */
  uneven: 3,
  /** Two wide panes behind each other, thin dark metal. */
  slider: 4,
  /** A band of glass with thin posts; the panes touch. */
  ribbon: 5,
  /** Many small panes in steel bars. */
  grid: 6,
  /** A round head. */
  arched: 7,
  /** A shop's large panes. */
  shop: 8,
  /** Glass from floor to floor between piers, a dark plate at each floor. */
  strip: 9,
  /** An opening without glass: a parking deck. */
  open: 10,
  /** Small panes in wooden bars, as in old cottages. */
  cottage: 11,
  /** A gate of a hall: a closed leaf, no glass. */
  gate: 12,
} as const;
export type Glazing = keyof typeof GLAZING;

/** The colours of a window's frame, in packed order (3 bits). */
export const FRAME_COLOURS = [
  "white",
  "cream",
  "wood",
  "green",
  "anthracite",
  "black",
  "aluminium",
  "stone",
] as const;
export type FrameColour = (typeof FRAME_COLOURS)[number];

/** Who switches the light on. The values are packed (2 bits). */
export const FRONT_LIGHT = { home: 0, work: 1, shop: 2, dark: 3 } as const;

/** What a building is used for, as far as a front shows it. */
export type FrontUse =
  | "house"
  | "flats"
  | "office"
  | "shop"
  | "hall"
  | "church"
  | "public"
  | "hotel"
  | "station"
  | "parking"
  | "blank";

/** Building periods that changed how a front looks. */
export type FrontEra = "old" | "interwar" | "postwar" | "new";

type Range = readonly [min: number, max: number];

interface FrontType {
  readonly id: string;
  readonly uses: readonly FrontUse[];
  /** The periods it was built in; every other one excludes it. */
  readonly eras: readonly FrontEra[];
  readonly floors: Range;
  /** `row`: touches a neighbour; `free`: stands alone. Absent: either. */
  readonly stands?: "row" | "free";
  /** The regions it belongs to; five times as likely there as elsewhere. */
  readonly home?: readonly FrontRegion[];
  /** With `home`: never elsewhere. */
  readonly onlyHome?: boolean;
  /** Regions it is never seen in. */
  readonly not?: readonly FrontRegion[];
  readonly weight: number;
  /** Metres from floor to floor. */
  readonly floorM: number;
  /** The ground floor's height as a multiple of the others'. */
  readonly groundRatio: number;
  /** Metres from window axis to window axis. */
  readonly bayM: Range;
  /** Of one window; a group of them stands close together. */
  readonly widthM: Range;
  readonly heightM: Range;
  /** Metres from the floor to the window. */
  readonly sillM: number;
  readonly glazing: readonly Glazing[];
  readonly frames: readonly FrameColour[];
  /** Windows per bay, one picked per building. Default one. */
  readonly group?: readonly (1 | 2 | 3)[];
  /** Chance that every second or third bay has a smaller window. */
  readonly mixed?: number;
  /** Chance that the middle of a street front has its windows in pairs. */
  readonly axis?: number;
  /** Chance of a stair with its windows between the floors. */
  readonly stairs?: number;
  /** Odd floors stand aside by this share of a bay. */
  readonly stagger?: number;
  /** The share of bays without a window. */
  readonly gaps?: number;
  /** What the top floor does: lower windows, or none. */
  readonly top?: "low" | "bare";
  /** Metres the glass lies back. */
  readonly deepM?: number;
  /** Chance that the ground floor is a shop. */
  readonly shops?: number;
  /** No windows above the ground floor. */
  readonly onlyGround?: boolean;
  readonly gates?: boolean;
  /**
   * Chance that the narrow ends have no windows: slabs of flats, houses in a
   * row and sheds mostly have a bare end wall.
   */
  readonly bareEnds?: number;
}

const ANY: readonly FrontEra[] = ["old", "interwar", "postwar", "new"];
const TRADITIONAL: readonly FrontEra[] = ["old", "interwar"];
const MODERN: readonly FrontEra[] = ["postwar", "new"];

// prettier-ignore
const FRONT_TYPES: readonly FrontType[] = [
  // Houses: few, separate windows; the older the taller.
  { id: "cottage", uses: ["house"], eras: ["old"], floors: [1, 2], stands: "free", home: ["europe", "britain"], weight: 3, floorM: 2.6, groundRatio: 1, bayM: [2.9, 4.3], widthM: [0.8, 1.1], heightM: [0.95, 1.25], sillM: 0.9, glazing: ["cottage", "casement"], frames: ["white", "wood", "green"], gaps: 0.18, deepM: 0.22, bareEnds: 0.2 },
  { id: "terrace-sash", uses: ["house"], eras: TRADITIONAL, floors: [2, 4], stands: "row", home: ["britain", "america"], onlyHome: true, weight: 6, floorM: 2.95, groundRatio: 1.08, bayM: [2.2, 3.1], widthM: [0.9, 1.1], heightM: [1.5, 1.85], sillM: 0.72, glazing: ["sash"], frames: ["white", "white", "black", "cream"], group: [1, 1, 2], top: "low", bareEnds: 0.6 },
  { id: "terrace", uses: ["house"], eras: TRADITIONAL, floors: [2, 4], stands: "row", not: ["eastasia"], weight: 3, floorM: 2.9, groundRatio: 1.05, bayM: [2.1, 3.2], widthM: [0.9, 1.2], heightM: [1.35, 1.75], sillM: 0.78, glazing: ["casement", "sash"], frames: ["white", "wood", "cream", "green"], mixed: 0.25, top: "low", shops: 0.1, deepM: 0.18, bareEnds: 0.6 },
  { id: "villa", uses: ["house"], eras: TRADITIONAL, floors: [2, 3], stands: "free", weight: 2, floorM: 3.1, groundRatio: 1.05, bayM: [3, 4.4], widthM: [0.95, 1.2], heightM: [1.6, 1.95], sillM: 0.72, glazing: ["casement", "sash"], frames: ["white", "cream", "green"], group: [1, 2], axis: 0.5, top: "low", deepM: 0.16 },
  { id: "bungalow", uses: ["house"], eras: ["interwar", "postwar"], floors: [1, 2], stands: "free", home: ["america", "tropic"], weight: 3, floorM: 2.7, groundRatio: 1, bayM: [3.6, 5.2], widthM: [0.85, 1.1], heightM: [1.1, 1.4], sillM: 0.85, glazing: ["sash", "slider"], frames: ["white", "aluminium"], group: [1, 2, 3], mixed: 0.7, deepM: 0.06 },
  { id: "house-postwar", uses: ["house"], eras: ["postwar", "interwar"], floors: [1, 3], not: ["eastasia"], weight: 4, floorM: 2.7, groundRatio: 1, bayM: [3.4, 5], widthM: [1.3, 2.3], heightM: [1.15, 1.35], sillM: 0.9, glazing: ["uneven", "casement"], frames: ["white", "wood", "white"], mixed: 0.75, deepM: 0.12, bareEnds: 0.2 },
  { id: "house-new", uses: ["house"], eras: ["new"], floors: [1, 4], weight: 3, floorM: 2.85, groundRatio: 1, bayM: [3, 4.8], widthM: [0.95, 2.4], heightM: [1.5, 2.2], sillM: 0.25, glazing: ["plain", "uneven"], frames: ["anthracite", "white", "anthracite", "black"], mixed: 0.7, stagger: 0.16, deepM: 0.12 },
  { id: "house-japan", uses: ["house"], eras: ANY, floors: [1, 4], home: ["eastasia"], onlyHome: true, weight: 9, floorM: 2.75, groundRatio: 1, bayM: [2.5, 3.8], widthM: [1.1, 1.75], heightM: [0.95, 1.25], sillM: 0.95, glazing: ["slider", "slider", "plain"], frames: ["aluminium", "anthracite", "aluminium", "white"], mixed: 0.9, gaps: 0.18, deepM: 0.05, shops: 0.06, bareEnds: 0.3 },
  { id: "house-south", uses: ["house"], eras: ANY, floors: [1, 4], home: ["south", "tropic"], onlyHome: true, weight: 6, floorM: 2.95, groundRatio: 1, bayM: [3, 5], widthM: [0.85, 1.2], heightM: [1.05, 1.4], sillM: 0.95, glazing: ["casement", "slider", "plain"], frames: ["wood", "aluminium", "green", "white"], mixed: 0.5, gaps: 0.22, deepM: 0.24, shops: 0.12, bareEnds: 0.4 },
  // Blocks of flats.
  { id: "old-town", uses: ["flats"], eras: ["old"], floors: [2, 6], stands: "row", home: ["europe"], not: ["eastasia", "america"], weight: 2.5, floorM: 2.8, groundRatio: 1.18, bayM: [1.8, 2.7], widthM: [0.8, 1.05], heightM: [1.25, 1.6], sillM: 0.75, glazing: ["casement", "cottage"], frames: ["white", "wood", "green", "cream"], mixed: 0.15, gaps: 0.05, top: "low", deepM: 0.24, shops: 0.35, bareEnds: 0.6 },
  { id: "tenement", uses: ["flats"], eras: ["old"], floors: [3, 7], home: ["europe"], not: ["eastasia", "tropic"], weight: 5, floorM: 3.5, groundRatio: 1.12, bayM: [2.5, 3.4], widthM: [1.05, 1.25], heightM: [1.85, 2.2], sillM: 0.68, glazing: ["casement"], frames: ["white", "white", "wood", "cream"], axis: 0.45, top: "low", deepM: 0.2, shops: 0.4, bareEnds: 0.6 },
  { id: "tenement-sash", uses: ["flats"], eras: TRADITIONAL, floors: [3, 8], home: ["america", "britain"], onlyHome: true, weight: 7, floorM: 3.2, groundRatio: 1.15, bayM: [2.2, 3.3], widthM: [0.9, 1.15], heightM: [1.65, 1.95], sillM: 0.7, glazing: ["sash"], frames: ["white", "black", "anthracite", "cream"], group: [1, 1, 2], axis: 0.3, deepM: 0.14, shops: 0.4, bareEnds: 0.7 },
  { id: "french-window", uses: ["flats"], eras: ["old"], floors: [3, 8], stands: "row", home: ["south"], not: ["eastasia", "america", "britain"], weight: 3, floorM: 3.3, groundRatio: 1.3, bayM: [2.3, 3.5], widthM: [0.95, 1.2], heightM: [2.2, 2.5], sillM: 0.1, glazing: ["casement"], frames: ["white", "wood", "cream", "green"], top: "low", deepM: 0.3, shops: 0.5, bareEnds: 0.6 },
  { id: "flats-interwar", uses: ["flats"], eras: ["interwar"], floors: [3, 12], weight: 4, floorM: 3, groundRatio: 1.08, bayM: [3.1, 4.4], widthM: [0.8, 0.95], heightM: [1.35, 1.55], sillM: 0.85, glazing: ["casement", "sash", "grid"], frames: ["white", "cream", "black"], group: [2, 3, 2], stairs: 0.5, mixed: 0.25, deepM: 0.12, shops: 0.2, bareEnds: 0.3 },
  { id: "slab", uses: ["flats"], eras: ["postwar"], floors: [2, 12], weight: 4, floorM: 2.8, groundRatio: 1, bayM: [3.2, 4.4], widthM: [1.6, 2.5], heightM: [1.3, 1.45], sillM: 0.88, glazing: ["uneven", "casement", "slider"], frames: ["white", "white", "aluminium", "wood"], mixed: 0.7, stairs: 0.6, deepM: 0.1, shops: 0.08, bareEnds: 0.7 },
  { id: "infill", uses: ["flats"], eras: ["postwar"], floors: [3, 9], stands: "row", weight: 3, floorM: 2.9, groundRatio: 1.2, bayM: [2.8, 3.9], widthM: [1.7, 2.6], heightM: [1.35, 1.6], sillM: 0.82, glazing: ["uneven", "plain", "slider"], frames: ["white", "aluminium", "anthracite", "wood"], mixed: 0.5, deepM: 0.1, shops: 0.45, bareEnds: 0.7 },
  { id: "flats-south", uses: ["flats"], eras: MODERN, floors: [3, 40], home: ["south", "tropic"], onlyHome: true, weight: 5, floorM: 3, groundRatio: 1.25, bayM: [3.3, 4.8], widthM: [1.2, 1.9], heightM: [1.2, 2.1], sillM: 0.5, glazing: ["slider", "casement"], frames: ["aluminium", "white", "wood"], mixed: 0.8, deepM: 0.2, shops: 0.5, bareEnds: 0.5 },
  { id: "mansion-japan", uses: ["flats"], eras: MODERN, floors: [3, 45], home: ["eastasia"], onlyHome: true, weight: 9, floorM: 2.95, groundRatio: 1.2, bayM: [3.2, 6], widthM: [1.7, 2.6], heightM: [1.7, 2], sillM: 0.12, glazing: ["slider"], frames: ["aluminium", "anthracite", "aluminium"], mixed: 0.55, deepM: 0.35, shops: 0.3, bareEnds: 0.5 },
  { id: "flats-new", uses: ["flats"], eras: ["new"], floors: [2, 20], weight: 5, floorM: 3, groundRatio: 1.12, bayM: [2.9, 4.6], widthM: [0.95, 1.9], heightM: [2, 2.3], sillM: 0.12, glazing: ["plain", "uneven"], frames: ["anthracite", "anthracite", "white", "wood", "black"], mixed: 0.6, stagger: 0.2, deepM: 0.16, shops: 0.15, bareEnds: 0.2 },
  { id: "tower-flats", uses: ["flats"], eras: ["postwar"], floors: [12, 80], weight: 3, floorM: 2.85, groundRatio: 1.4, bayM: [3.2, 4.6], widthM: [1.8, 2.8], heightM: [1.4, 1.6], sillM: 0.8, glazing: ["uneven", "slider"], frames: ["aluminium", "white", "anthracite"], mixed: 0.7, top: "bare", deepM: 0.1, bareEnds: 0.6 },
  { id: "tower-flats-brick", uses: ["flats", "hotel"], eras: TRADITIONAL, floors: [8, 60], home: ["america"], not: ["eastasia", "europe"], weight: 5, floorM: 3, groundRatio: 1.5, bayM: [3.2, 4.6], widthM: [0.85, 1.05], heightM: [1.5, 1.7], sillM: 0.75, glazing: ["sash", "casement"], frames: ["black", "white", "anthracite"], group: [2, 1, 3], mixed: 0.55, top: "bare", deepM: 0.12, shops: 0.5, bareEnds: 0.3 },
  { id: "tower-new", uses: ["flats", "hotel"], eras: ["new"], floors: [14, 120], weight: 4, floorM: 3.1, groundRatio: 1.7, bayM: [1.5, 2.3], widthM: [1.4, 2.1], heightM: [2.1, 2.5], sillM: 0.35, glazing: ["ribbon"], frames: ["anthracite", "aluminium", "black"], deepM: 0.06, top: "bare", bareEnds: 0.25 },
  // Offices.
  { id: "office-stone", uses: ["office"], eras: TRADITIONAL, floors: [2, 10], weight: 4, floorM: 3.9, groundRatio: 1.3, bayM: [3.3, 4.8], widthM: [1.1, 1.35], heightM: [2.1, 2.5], sillM: 0.78, glazing: ["casement", "sash", "grid"], frames: ["white", "wood", "black", "green"], group: [1, 2, 3], axis: 0.4, top: "low", deepM: 0.3, shops: 0.35 },
  { id: "office-piers", uses: ["office"], eras: ["interwar"], floors: [8, 110], home: ["america"], weight: 5, floorM: 3.7, groundRatio: 1.8, bayM: [2.2, 3.1], widthM: [1.15, 1.6], heightM: [2, 2.3], sillM: 0.85, glazing: ["strip"], frames: ["anthracite", "green", "black", "stone"], top: "bare", deepM: 0.3, shops: 0.5 },
  { id: "office-strip", uses: ["office"], eras: ["postwar"], floors: [5, 90], weight: 3, floorM: 3.7, groundRatio: 1.6, bayM: [1.6, 3], widthM: [1, 2.1], heightM: [2.1, 2.5], sillM: 0.8, glazing: ["strip"], frames: ["black", "anthracite", "aluminium", "stone"], top: "bare", deepM: 0.26 },
  { id: "office-wide", uses: ["office"], eras: MODERN, floors: [1, 14], weight: 2.5, floorM: 3.6, groundRatio: 1.15, bayM: [3.6, 5.6], widthM: [2.6, 4.4], heightM: [1.6, 2.1], sillM: 0.85, glazing: ["slider", "uneven"], frames: ["aluminium", "anthracite", "black"], deepM: 0.16, shops: 0.2, bareEnds: 0.4 },
  { id: "office-ribbon", uses: ["office"], eras: MODERN, floors: [2, 40], weight: 5, floorM: 3.6, groundRatio: 1.2, bayM: [1.2, 2.2], widthM: [1.2, 2.2], heightM: [1.5, 2.1], sillM: 0.9, glazing: ["ribbon"], frames: ["aluminium", "anthracite", "black", "white"], deepM: 0.1, shops: 0.2, bareEnds: 0.5 },
  { id: "office-glass", uses: ["office"], eras: ["new"], floors: [3, 140], weight: 4, floorM: 3.9, groundRatio: 1.35, bayM: [1.4, 2.8], widthM: [1.4, 2.8], heightM: [2.9, 3.3], sillM: 0.35, glazing: ["ribbon"], frames: ["anthracite", "aluminium"], deepM: 0.04, top: "bare" },
  // Shops.
  { id: "big-box", uses: ["shop"], eras: MODERN, floors: [1, 2], weight: 4, floorM: 5, groundRatio: 1, bayM: [5, 7], widthM: [2, 3], heightM: [2, 2.6], sillM: 0.1, glazing: ["plain"], frames: ["aluminium", "anthracite"], onlyGround: true, shops: 1, bareEnds: 1 },
  { id: "high-street", uses: ["shop"], eras: ANY, floors: [1, 5], stands: "row", weight: 4, floorM: 3.1, groundRatio: 1.25, bayM: [2.4, 3.6], widthM: [1, 1.5], heightM: [1.4, 1.8], sillM: 0.8, glazing: ["casement", "sash", "uneven"], frames: ["white", "black", "wood", "cream"], mixed: 0.2, top: "low", shops: 1, bareEnds: 0.7 },
  { id: "store", uses: ["shop"], eras: ANY, floors: [2, 10], weight: 3, floorM: 4.2, groundRatio: 1.15, bayM: [4.2, 6.5], widthM: [2.6, 4.8], heightM: [1.9, 2.6], sillM: 0.85, glazing: ["grid", "uneven", "plain"], frames: ["black", "anthracite", "aluminium"], deepM: 0.24, shops: 1, bareEnds: 0.6 },
  // Halls: gates and light from above, few windows.
  { id: "works", uses: ["hall"], eras: TRADITIONAL, floors: [1, 6], weight: 4, floorM: 4.3, groundRatio: 1.05, bayM: [3.8, 5.6], widthM: [2.2, 3.4], heightM: [2.2, 2.9], sillM: 1.1, glazing: ["grid"], frames: ["black", "green", "anthracite", "white"], gaps: 0.06, deepM: 0.24, bareEnds: 0.3 },
  { id: "hall-strip", uses: ["hall"], eras: MODERN, floors: [1, 3], weight: 3, floorM: 7, groundRatio: 1, bayM: [2.2, 4], widthM: [2.2, 4], heightM: [0.9, 1.3], sillM: 4.6, glazing: ["ribbon"], frames: ["aluminium", "white"], deepM: 0.05, bareEnds: 0.6 },
  { id: "hall-gates", uses: ["hall"], eras: MODERN, floors: [1, 4], weight: 4, floorM: 7, groundRatio: 1, bayM: [7, 13], widthM: [3, 4.2], heightM: [3.4, 4.2], sillM: 0, glazing: ["gate"], frames: ["aluminium", "white", "anthracite"], gates: true, onlyGround: true, gaps: 0.3, bareEnds: 0.7 },
  // Worship: a few tall windows.
  { id: "nave", uses: ["church"], eras: ANY, floors: [1, 9], weight: 1, floorM: 11, groundRatio: 1, bayM: [4.2, 6.4], widthM: [1.2, 1.9], heightM: [4.5, 6], sillM: 3, glazing: ["arched"], frames: ["stone", "black"], deepM: 0.45, bareEnds: 0.4 },
  // Schools, hospitals, town halls.
  { id: "school-old", uses: ["public"], eras: TRADITIONAL, floors: [1, 6], weight: 3, floorM: 4.1, groundRatio: 1.05, bayM: [4.2, 5.8], widthM: [1.05, 1.3], heightM: [2.1, 2.6], sillM: 0.9, glazing: ["casement", "sash", "grid"], frames: ["white", "green", "wood"], group: [2, 3], axis: 0.3, deepM: 0.24, bareEnds: 0.3 },
  { id: "civic", uses: ["public", "hotel"], eras: ["old"], floors: [1, 7], weight: 3, floorM: 4.3, groundRatio: 1.12, bayM: [3.1, 4.3], widthM: [1.2, 1.45], heightM: [2.2, 2.7], sillM: 0.78, glazing: ["casement", "arched", "casement"], frames: ["white", "wood", "cream"], axis: 0.7, top: "low", deepM: 0.32 },
  { id: "school-modern", uses: ["public"], eras: MODERN, floors: [1, 5], weight: 3, floorM: 3.6, groundRatio: 1, bayM: [1.5, 2.6], widthM: [1.5, 2.6], heightM: [1.7, 2.1], sillM: 0.9, glazing: ["ribbon"], frames: ["white", "aluminium", "anthracite"], deepM: 0.12, bareEnds: 0.7 },
  { id: "ward", uses: ["public"], eras: MODERN, floors: [1, 25], weight: 3, floorM: 3.7, groundRatio: 1.05, bayM: [3.5, 5.2], widthM: [1.9, 3.1], heightM: [1.6, 1.9], sillM: 0.9, glazing: ["uneven", "slider"], frames: ["white", "aluminium", "anthracite"], mixed: 0.5, stairs: 0.4, deepM: 0.12, bareEnds: 0.5 },
  { id: "hotel", uses: ["hotel"], eras: MODERN, floors: [2, 45], weight: 3, floorM: 3.1, groundRatio: 1.45, bayM: [3.5, 4.6], widthM: [1.5, 2.6], heightM: [1.5, 2], sillM: 0.6, glazing: ["plain", "slider"], frames: ["anthracite", "aluminium", "black"], top: "bare", deepM: 0.14, shops: 0.35, bareEnds: 0.5 },
  // Stations: large round-headed openings, or a modern band.
  { id: "station-old", uses: ["station"], eras: TRADITIONAL, floors: [1, 5], weight: 3, floorM: 5.2, groundRatio: 1.1, bayM: [3.8, 5.4], widthM: [1.8, 2.4], heightM: [3, 3.6], sillM: 0.7, glazing: ["arched"], frames: ["green", "white", "black"], deepM: 0.35 },
  { id: "station-new", uses: ["station"], eras: MODERN, floors: [1, 8], weight: 3, floorM: 4.5, groundRatio: 1.1, bayM: [2, 3], widthM: [2, 3], heightM: [2.6, 3.2], sillM: 0.6, glazing: ["ribbon"], frames: ["anthracite", "aluminium"], deepM: 0.1 },
  { id: "parking-deck", uses: ["parking"], eras: ANY, floors: [2, 20], weight: 1, floorM: 3, groundRatio: 1, bayM: [5, 8], widthM: [4.5, 7.2], heightM: [1.1, 1.5], sillM: 1.1, glazing: ["open"], frames: ["stone"], deepM: 0.6 },
];

/**
 * The type of a wall that bends like a tower's: windows in flat rows look
 * wrong around it, a band of glass does not. An old round one stays bare: nothing says what it
 * had.
 */
const CURVED_MODERN = FRONT_TYPES.find((t) => t.id === "office-ribbon")!;

/** How many front types there are, for a consumer that reports them. */
export const FRONT_TYPE_COUNT = FRONT_TYPES.length;

/** What `building=<value>` says about the use; anything else is a guess. */
// prettier-ignore
const USE_OF_BUILDING: Readonly<Record<string, FrontUse>> = {
  house: "house", detached: "house", semidetached_house: "house", terrace: "house", bungalow: "house", farm: "house", villa: "house", cabin: "house", houseboat: "house", static_caravan: "house",
  apartments: "flats", residential: "flats", dormitory: "flats", tenement: "flats", palace: "public", pavilion: "public", embassy: "public", religious: "church",
  office: "office", commercial: "office", government: "public", bank: "office",
  retail: "shop", supermarket: "shop", mall: "shop", shop: "shop",
  industrial: "hall", warehouse: "hall", factory: "hall", manufacture: "hall", hangar: "hall", sports_hall: "hall", barn: "hall", stable: "hall", farm_auxiliary: "blank", cowshed: "blank",
  church: "church", cathedral: "church", chapel: "church", basilica: "church", monastery: "church", mosque: "church", synagogue: "church", temple: "blank", shrine: "blank", pagoda: "blank",
  school: "public", university: "public", college: "public", kindergarten: "public", hospital: "public", civic: "public", public: "public", museum: "public", library: "public", townhall: "public", theatre: "public", fire_station: "public", sports_centre: "hall", castle: "public",
  hotel: "hotel", hostel: "hotel",
  train_station: "station", transportation: "station",
  parking: "parking",
  garage: "blank", garages: "blank", shed: "blank", hut: "blank", roof: "blank", carport: "blank", greenhouse: "blank", ruins: "blank", service: "blank", bunker: "blank", container: "blank", tent: "blank", kiosk: "blank", toilets: "blank", construction: "blank", stadium: "blank", grandstand: "blank", bridge: "blank", viaduct: "blank", gatehouse: "blank", city_gate: "blank", wall: "blank", ship: "blank", silo: "blank", storage_tank: "blank", digester: "blank", water_tower: "blank", transformer_tower: "blank", elevator: "blank", tower: "blank", chimney: "blank", allotment_house: "blank", triumphal_arch: "blank", monument: "blank", guardhouse: "blank", sty: "blank", cooling_tower: "blank", tomb: "blank", mausoleum: "blank", outbuilding: "blank", canopy: "blank", arch: "blank", collapsed: "blank", conservatory: "blank",
  // Pieces of a building (`building:part`) that have no rooms.
  column: "blank", pillar: "blank", balcony: "blank", porch: "blank", steps: "blank", spire: "blank", steeple: "blank", dome: "blank", buttress: "blank", parapet: "blank",
};

/** Mapped things that have walls but no rooms, whatever `building` says. */
const BLANK_KEYS: readonly (readonly [key: string, values: RegExp])[] = [
  [
    "man_made",
    /^(chimney|silo|storage_tank|tower|water_tower|gasometer|bunker_silo|cooling_tower|mast|bridge|obelisk)$/,
  ],
  ["historic", /^(monument|memorial|city_gate|ruins|triumphal_arch|tomb)$/],
  ["power", /./],
  ["leisure", /^(stadium|grandstand)$/],
  ["ruins", /^yes$/],
];

/** What a second tag says about the use of a `building=yes`. */
const USE_OF_HINT: readonly (readonly [
  key: string,
  values: RegExp,
  use: FrontUse,
])[] = [
  ["amenity", /^place_of_worship$/, "church"],
  ["amenity", /^parking$/, "parking"],
  ["amenity", /^(bank|post_office)$/, "office"],
  [
    "amenity",
    /^(school|university|college|kindergarten|hospital|clinic|townhall|library|courthouse|theatre|police|fire_station|arts_centre|community_centre|embassy)$/,
    "public",
  ],
  ["tourism", /^(hotel|hostel|motel|guest_house)$/, "hotel"],
  ["tourism", /^(museum|gallery)$/, "public"],
  ["railway", /^station$/, "station"],
  ["public_transport", /^station$/, "station"],
  ["shop", /^(supermarket|mall|department_store|doityourself)$/, "shop"],
  ["office", /./, "office"],
  ["building:use", /residential|apartments/, "flats"],
  ["building:use", /office|commercial/, "office"],
  ["building:use", /industrial|warehouse/, "hall"],
  ["building:use", /retail/, "shop"],
  ["building:flats", /./, "flats"],
];

/** What is known about a building when its front is chosen. */
export interface FrontSubject {
  /** The building's own key: an outline's for all of its parts. */
  readonly key: string;
  readonly tags: OsmTags;
  /** The tags of the outline a part belongs to. */
  readonly outline?: OsmTags | undefined;
  /** Wall height of the building's tallest volume, metres. */
  readonly heightM: number;
  /** Tagged floors of that volume, when its height can hold them. */
  readonly levels?: number | undefined;
  /** Ground area of its largest volume, square metres. */
  readonly areaM2: number;
  /** Whether a wall of it touches another building. */
  readonly attached: boolean;
  /** Whether its walls bend like a round tower's. */
  readonly curved?: boolean;
  readonly region: FrontRegion;
}

/** A building's front type with its seeded sizes, still without a wall. */
export interface FrontChoice {
  /** The front type's name. */
  readonly id: string;
  readonly use: FrontUse;
  /** When it was built: mapped, else guessed. */
  readonly era: FrontEra;
  readonly light: number;
  readonly floorM: number;
  readonly groundRatio: number;
  readonly bayM: number;
  readonly widthM: number;
  readonly heightM: number;
  readonly sillM: number;
  readonly glazing: Glazing;
  readonly frame: FrameColour;
  /** Windows side by side in a bay. */
  readonly group: 1 | 2 | 3;
  /** Every second or third bay has a smaller window; 0: none has. */
  readonly mixedEvery: 0 | 2 | 3;
  /** The smaller window's width as a share of the others'. */
  readonly mixedWidth: number;
  /** The middle of a street front has its windows in pairs. */
  readonly axis: boolean;
  readonly stairs: boolean;
  /** Share of a bay by which odd floors stand aside. */
  readonly stagger: number;
  /** Share of bays without a window. */
  readonly gaps: number;
  readonly top: "same" | "low" | "bare";
  readonly deepM: number;
  readonly ground: "same" | "shop" | "gates";
  readonly onlyGround: boolean;
  /** Whether this building's narrow ends are bare. */
  readonly bareEnds: boolean;
}

const FALLBACK_FLOOR_M = 3;

/** The year a building was built, from the first four digits of the tag. */
function yearOf(tags: OsmTags | undefined): number | undefined {
  const text = tags?.["start_date"] ?? tags?.["year_of_construction"];
  const digits = /(?:^|\D)(1\d{3}|20\d{2})(?:\D|$)/.exec(text ?? "")?.[1];
  if (digits !== undefined) return Number(digits);
  // "C19", "mid C18": the century.
  const century = /C(\d{1,2})\b/i.exec(text ?? "")?.[1];
  return century === undefined ? undefined : Number(century) * 100 - 50;
}

function eraOfYear(year: number): FrontEra {
  if (year < 1919) return "old";
  if (year < 1946) return "interwar";
  return year < 1985 ? "postwar" : "new";
}

/** One pick by weight for a `u` in 0..1; undefined for an empty list. */
function weighted<T>(
  items: readonly (readonly [T, number])[],
  u: number,
): T | undefined {
  let left = u * items.reduce((sum, [, w]) => sum + w, 0);
  for (const [item, weight] of items) {
    left -= weight;
    if (left < 0) return item;
  }
  return items.at(-1)?.[0];
}

/** How many of each period there are, in the order of `ANY`. */
type EraShares = readonly [number, number, number, number];

/** A roof with slopes, or a flat one, where the map names it. */
const PITCHED = /^(gabled|half-hipped|hipped|mansard|gambrel|saltbox)$/;

/**
 * How likely each period is when the map gives no year, which is nine
 * buildings of ten: a house in a closed row is mostly old, a long free block
 * mostly post-war, a tower never old. A roof the map names moves a house in a
 * row: under slopes it is hardly ever modern, under a flat one seldom old.
 */
function eraShares(subject: FrontSubject, floors: number): EraShares {
  if (floors > 12) return [0, 1, 4, 5];
  if (subject.attached) {
    const roof =
      subject.tags["roof:shape"] ?? subject.outline?.["roof:shape"] ?? "";
    if (PITCHED.test(roof)) return [8, 2, 0.5, 0.3];
    return roof === "flat" ? [1, 1.5, 4, 3] : [6, 1.5, 2, 1];
  }
  return subject.areaM2 > 400 ? [1, 1, 4, 3] : [2, 2, 3.5, 2];
}

/** Too small to live in, or a low hut in a garden; in a row that is a house. */
function isHut({ areaM2, heightM, attached }: FrontSubject): boolean {
  if (areaM2 < 30 || heightM < 2.2) return true;
  return !attached && areaM2 < 60 && heightM < 3.6;
}

/**
 * The use of a building no tag names, which is six of ten: from its size,
 * height and neighbours alone.
 */
function guessedUse(subject: FrontSubject, floors: number): FrontUse {
  const { areaM2, heightM, attached, key } = subject;
  if (isHut(subject)) return "blank";
  const pick = unit(key, "front-use");
  if (floors <= 2 && areaM2 > 1200) return lowAndWide(heightM, pick);
  if (floors <= 3 && areaM2 < (attached ? 160 : 300)) return "house";
  const officeShare = floors > 12 || areaM2 > 2500 ? 0.45 : 0.12;
  return pick < officeShare ? "office" : "flats";
}

/** One or two floors on a large plot: under 4.5 m too low for a hall's gate. */
function lowAndWide(heightM: number, pick: number): FrontUse {
  if (heightM < 4.5) return "public";
  return pick < 0.7 ? "hall" : "shop";
}

/** The use a building's own tags name, or undefined. */
function taggedUse(tags: OsmTags | undefined): FrontUse | undefined {
  if (tags === undefined) return undefined;
  for (const [key, values] of BLANK_KEYS) {
    if (values.test(tags[key] ?? "")) return "blank";
  }
  const building = tags["building"] ?? tags["building:part"] ?? "";
  const direct = Object.hasOwn(USE_OF_BUILDING, building)
    ? USE_OF_BUILDING[building]
    : undefined;
  if (direct !== undefined) return direct;
  return USE_OF_HINT.find(([key, values]) => values.test(tags[key] ?? ""))?.[2];
}

const LIGHT_OF_USE: Readonly<
  Partial<Record<FrontUse, keyof typeof FRONT_LIGHT>>
> = {
  office: "work",
  public: "work",
  shop: "shop",
  station: "shop",
  hall: "dark",
  church: "dark",
  parking: "dark",
};

/** The floors of a building: mapped, else from a floor's height. */
function floorsOf(subject: FrontSubject, floorM: number): number {
  return Math.max(1, Math.round(subject.levels ?? subject.heightM / floorM));
}

/** Whether a type is built where the subject stands, and as it stands. */
const belongs = (type: FrontType, subject: FrontSubject): boolean =>
  (type.stands === undefined || (type.stands === "row") === subject.attached) &&
  type.not?.includes(subject.region) !== true &&
  (type.onlyHome !== true || type.home?.includes(subject.region) === true);

function fits(
  type: FrontType,
  use: FrontUse,
  subject: FrontSubject,
  era: FrontEra,
): boolean {
  const floors = floorsOf(subject, type.floorM);
  return (
    type.uses.includes(use) &&
    type.eras.includes(era) &&
    floors >= type.floors[0] &&
    floors <= type.floors[1] &&
    belongs(type, subject)
  );
}

/** The highest building, in floors, that is looked up as it is. */
const TALLEST_FLOORS = 80;

/** The front types to pick from, giving way step by step. */
function candidatesFor(
  use: FrontUse,
  subject: FrontSubject,
  era: FrontEra,
): readonly FrontType[] {
  const inEra = FRONT_TYPES.filter((t) => fits(t, use, subject, era));
  if (inEra.length > 0) return inEra;
  const inAny = FRONT_TYPES.filter((t) =>
    ANY.some((e) => fits(t, use, subject, e)),
  );
  if (inAny.length > 0) return inAny;
  // TOO TALL FOR ITS USE: a tower over a mall, a factory of twelve floors, a
  // "house" of twenty. People work or live up there, so it is an office or,
  // for a dwelling, a block of flats. Flats on one floor are a house.
  const dwelling = use === "house" || use === "flats";
  const low = floorsOf(subject, FALLBACK_FLOOR_M) < 2;
  const storeys: FrontUse = !dwelling ? "office" : low ? "house" : "flats";
  const lower = {
    ...subject,
    levels: Math.min(floorsOf(subject, FALLBACK_FLOOR_M), TALLEST_FLOORS),
  };
  return FRONT_TYPES.filter((t) => ANY.some((e) => fits(t, storeys, lower, e)));
}

const weightOf = (type: FrontType, region: FrontRegion): number =>
  type.weight * (type.home?.includes(region) === true ? 5 : 1);

/** The period of a building: mapped on it or its outline, else a pick. */
function eraOf(subject: FrontSubject): FrontEra {
  const year = yearOf(subject.tags) ?? yearOf(subject.outline);
  if (year !== undefined) return eraOfYear(year);
  const shares = eraShares(subject, floorsOf(subject, FALLBACK_FLOOR_M));
  const weights = ANY.map((era, i) => [era, shares[i]!] as const);
  return weighted(weights, unit(subject.key, "front-era")) ?? "postwar";
}

/** A chosen row with the use and period it was chosen for. */
interface Picked {
  readonly type: FrontType;
  readonly use: FrontUse;
  readonly era: FrontEra;
}

/** What a building is used for, or "blank" where a guess says too little. */
function useOf(subject: FrontSubject): FrontUse {
  const named = taggedUse(subject.tags) ?? taggedUse(subject.outline);
  if (named !== undefined) return named;
  const use = guessedUse(subject, floorsOf(subject, FALLBACK_FLOOR_M));
  return isUnknown(subject, use) ? "blank" : use;
}

function pickType(subject: FrontSubject): Picked | undefined {
  const use = useOf(subject);
  if (use === "blank") return undefined;
  const era = eraOf(subject);
  if (subject.curved === true && use !== "church" && use !== "parking") {
    if (era === "old" || era === "interwar") return undefined;
    return { type: CURVED_MODERN, use, era };
  }
  // THE PERIOD GIVES WAY FIRST: a use with no type of that period and size
  // takes one of any period, so a table hole never blanks a real house.
  const type = weighted(
    candidatesFor(use, subject, era).map(
      (t) => [t, weightOf(t, subject.region)] as const,
    ),
    unit(subject.key, "front-type"),
  );
  return (
    type && { type, use, era: type.eras.includes(era) ? era : type.eras[0]! }
  );
}

/**
 * A building whose guessed use says too little for windows: a hall, and every
 * third tower. A smooth tower is calmer than a wrong one.
 */
const isUnknown = (subject: FrontSubject, use: FrontUse): boolean =>
  use === "hall" ||
  (floorsOf(subject, FALLBACK_FLOOR_M) > UNKNOWN_TOWER_FLOORS &&
    unit(subject.key, "front-unknown") < 1 / 3);

const UNKNOWN_TOWER_FLOORS = 14;

/** The seeded draws of one building. */
function drawsOf(key: string) {
  const has = (chance: number | undefined, salt: string): boolean =>
    unit(key, salt) < (chance ?? 0);
  return {
    has,
    between: ([min, max]: Range, salt: string): number =>
      min + (max - min) * unit(key, salt),
    one: <T>(of: readonly T[], salt: string): T =>
      of[Math.floor(unit(key, salt) * of.length)]!,
  };
}

/** What breaks the even grid of a front. */
function rhythmOf(
  type: FrontType,
  key: string,
): Pick<
  FrontChoice,
  "group" | "mixedEvery" | "mixedWidth" | "axis" | "stairs" | "stagger" | "gaps"
> {
  const { has, one } = drawsOf(key);
  const every = unit(key, "front-every") < 0.6 ? 2 : 3;
  return {
    group: one(type.group ?? [1], "front-group"),
    mixedEvery: has(type.mixed, "front-mixed") ? every : 0,
    mixedWidth: 0.38 + 0.4 * unit(key, "front-mixed-width"),
    axis: has(type.axis, "front-axis"),
    stairs: has(type.stairs, "front-stairs"),
    stagger: has(0.55, "front-stagger") ? (type.stagger ?? 0) : 0,
    gaps: type.gaps ?? 0,
  };
}

/**
 * The front of a building, or undefined for one without windows. The same
 * subject gives the same front on every device and visit.
 */
export function chooseFront(subject: FrontSubject): FrontChoice | undefined {
  const picked = pickType(subject);
  if (picked === undefined) return undefined;
  const { type, use, era } = picked;
  const { key } = subject;
  const { has, between, one } = drawsOf(key);
  const isShop = has(type.shops, "front-shop");
  return {
    id: type.id,
    use,
    era,
    light: FRONT_LIGHT[LIGHT_OF_USE[use] ?? "home"],
    floorM: type.floorM,
    // A shop front needs the height of one.
    groundRatio: isShop ? Math.max(type.groundRatio, 1.2) : type.groundRatio,
    bayM: between(type.bayM, "front-bay"),
    widthM: between(type.widthM, "front-width"),
    heightM: between(type.heightM, "front-height"),
    sillM: type.sillM * (0.9 + 0.2 * unit(key, "front-sill")),
    glazing: one(type.glazing, "front-glazing"),
    frame: one(type.frames, "front-frame"),
    ...rhythmOf(type, key),
    top: type.top ?? "same",
    deepM: type.deepM ?? 0.1,
    ground: isShop ? "shop" : type.gates === true ? "gates" : "same",
    onlyGround: type.onlyGround === true,
    bareEnds: has(type.bareEnds, "front-ends"),
  };
}
