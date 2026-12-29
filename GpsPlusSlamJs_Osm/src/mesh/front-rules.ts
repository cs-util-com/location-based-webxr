/**
 * What the front of a building looks like: a table of front types and the
 * choice of one for a building from its tags, size and neighbours.
 *
 * DATA, NOT CODE. A front type is one row of numbers (floor height, bay,
 * window size, pattern); a new kind of house is a new row. The code only
 * filters the rows by use, age, floors and how the building stands, then
 * picks one by weight, seeded from the building's key: the same building has
 * the same front on every visit and its neighbour a different one.
 *
 * BLANK IS AN ANSWER. A garage, a shed, a roof on posts or a wall the rules
 * know nothing sensible for gets no windows rather than wrong ones.
 *
 * @see front-rules.ts.md
 */

import type { OsmTags } from "../model/osm-feature.js";
import { mixedUnit as unit } from "./stable-jitter.js";

/** How the windows of a floor are arranged. The values are packed (3 bits). */
export const FRONT_PATTERN = {
  /** No windows on the upper floors. */
  none: 0,
  /** One window per bay. */
  single: 1,
  /** Two narrow windows per bay, close together. */
  pair: 2,
  /** One band of glass along the whole floor, with thin posts. */
  ribbon: 3,
  /** Glass nearly everywhere, with thin posts and floor edges. */
  curtain: 4,
  /** Every second bay is a wide opening behind a balcony. */
  balcony: 5,
  /** Tall windows with a round head. */
  arched: 6,
  /** Open parking decks: dark bands that are never lit. */
  deck: 7,
} as const;

/** What the ground floor does. The values are packed (2 bits). */
export const FRONT_GROUND = { same: 0, shop: 1, blank: 2, gates: 3 } as const;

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
  /** Three times as likely there, a third elsewhere. */
  readonly climate?: "warm" | "cool";
  readonly weight: number;
  /** Metres from floor to floor. */
  readonly floorM: number;
  /** The ground floor's height as a multiple of the others'. */
  readonly groundRatio: number;
  /** Metres from window axis to window axis. */
  readonly bayM: Range;
  readonly widthM: Range;
  readonly heightM: Range;
  /** Metres from the floor to the window. */
  readonly sillM: number;
  readonly pattern: keyof typeof FRONT_PATTERN;
  /** Chance that the ground floor is a shop front. */
  readonly shops?: number;
  readonly ground?: keyof typeof FRONT_GROUND;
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
  { id: "cottage", uses: ["house"], eras: ["old"], floors: [1, 2], stands: "free", weight: 3, floorM: 2.6, groundRatio: 1, bayM: [2.7, 3.7], widthM: [0.8, 1.05], heightM: [1.1, 1.35], sillM: 0.85, pattern: "single", bareEnds: 0.15 },
  { id: "terrace", uses: ["house"], eras: TRADITIONAL, floors: [2, 4], stands: "row", weight: 4, floorM: 2.9, groundRatio: 1.05, bayM: [2.1, 2.8], widthM: [0.95, 1.2], heightM: [1.5, 1.85], sillM: 0.75, pattern: "single", shops: 0.1, bareEnds: 0.6 },
  { id: "terrace-wide", uses: ["house"], eras: TRADITIONAL, floors: [2, 3], stands: "row", weight: 2, floorM: 2.8, groundRatio: 1, bayM: [3.4, 4.6], widthM: [0.75, 0.9], heightM: [1.4, 1.6], sillM: 0.8, pattern: "pair", bareEnds: 0.6 },
  { id: "villa", uses: ["house"], eras: TRADITIONAL, floors: [2, 3], stands: "free", weight: 2, floorM: 3.1, groundRatio: 1.05, bayM: [2.8, 3.8], widthM: [1, 1.25], heightM: [1.6, 1.9], sillM: 0.75, pattern: "single" },
  { id: "semi", uses: ["house"], eras: ["interwar"], floors: [1, 3], weight: 3, floorM: 2.7, groundRatio: 1, bayM: [3.2, 4.4], widthM: [1.5, 2.1], heightM: [1.2, 1.4], sillM: 0.9, pattern: "single" },
  { id: "house-postwar", uses: ["house"], eras: ["postwar"], floors: [1, 3], weight: 4, floorM: 2.7, groundRatio: 1, bayM: [3.2, 4.8], widthM: [1.2, 1.9], heightM: [1.15, 1.35], sillM: 0.9, pattern: "single", bareEnds: 0.15 },
  { id: "house-new", uses: ["house"], eras: ["new"], floors: [1, 4], weight: 3, floorM: 2.85, groundRatio: 1, bayM: [2.9, 4.4], widthM: [1, 2], heightM: [1.4, 2.1], sillM: 0.35, pattern: "single" },
  { id: "house-warm", uses: ["house"], eras: ANY, floors: [1, 4], climate: "warm", weight: 1.5, floorM: 2.9, groundRatio: 1, bayM: [3, 4.6], widthM: [0.95, 1.4], heightM: [1.1, 1.3], sillM: 1, pattern: "single", shops: 0.12 },
  // Blocks of flats.
  { id: "old-town", uses: ["flats"], eras: ["old"], floors: [2, 6], stands: "row", weight: 3, floorM: 2.8, groundRatio: 1.15, bayM: [1.75, 2.4], widthM: [0.85, 1.05], heightM: [1.35, 1.65], sillM: 0.75, pattern: "single", shops: 0.35, bareEnds: 0.5 },
  { id: "tenement", uses: ["flats"], eras: ["old"], floors: [3, 8], weight: 5, floorM: 3.4, groundRatio: 1.1, bayM: [2.3, 3], widthM: [1, 1.2], heightM: [1.8, 2.15], sillM: 0.7, pattern: "single", shops: 0.35, bareEnds: 0.5 },
  { id: "french-window", uses: ["flats"], eras: ["old"], floors: [4, 8], stands: "row", climate: "warm", weight: 2.5, floorM: 3.25, groundRatio: 1.25, bayM: [2, 2.7], widthM: [1.05, 1.25], heightM: [2.2, 2.45], sillM: 0.12, pattern: "single", shops: 0.5 },
  { id: "paired", uses: ["flats"], eras: TRADITIONAL, floors: [3, 8], weight: 2, floorM: 3.2, groundRatio: 1.1, bayM: [3.5, 4.4], widthM: [0.85, 1], heightM: [1.65, 1.9], sillM: 0.75, pattern: "pair", shops: 0.3 },
  { id: "flats-interwar", uses: ["flats"], eras: ["interwar"], floors: [3, 12], weight: 4, floorM: 3, groundRatio: 1.05, bayM: [2.8, 3.6], widthM: [1.45, 1.9], heightM: [1.4, 1.55], sillM: 0.85, pattern: "single", shops: 0.2 },
  { id: "slab", uses: ["flats"], eras: ["postwar"], floors: [2, 12], weight: 4, floorM: 2.8, groundRatio: 1, bayM: [3, 3.7], widthM: [1.4, 2.1], heightM: [1.3, 1.45], sillM: 0.88, pattern: "single", shops: 0.08, bareEnds: 0.6 },
  { id: "slab-balcony", uses: ["flats"], eras: ["postwar"], floors: [3, 40], weight: 3, floorM: 2.8, groundRatio: 1.05, bayM: [3, 3.8], widthM: [1.4, 1.9], heightM: [1.35, 1.5], sillM: 0.85, pattern: "balcony", shops: 0.1, bareEnds: 0.6 },
  { id: "infill", uses: ["flats"], eras: ["postwar"], floors: [3, 9], stands: "row", weight: 3, floorM: 2.85, groundRatio: 1.15, bayM: [2.5, 3.2], widthM: [1.5, 2], heightM: [1.4, 1.55], sillM: 0.85, pattern: "single", shops: 0.4, bareEnds: 0.5 },
  { id: "flats-warm", uses: ["flats"], eras: MODERN, floors: [3, 40], climate: "warm", weight: 2, floorM: 3, groundRatio: 1.15, bayM: [3.2, 4.2], widthM: [1.2, 1.7], heightM: [1.2, 1.5], sillM: 0.9, pattern: "balcony", shops: 0.35, bareEnds: 0.4 },
  { id: "tower-flats", uses: ["flats"], eras: ["postwar"], floors: [12, 80], weight: 3, floorM: 2.85, groundRatio: 1.2, bayM: [2.7, 3.4], widthM: [1.5, 2.1], heightM: [1.4, 1.6], sillM: 0.8, pattern: "single" },
  { id: "flats-new", uses: ["flats"], eras: ["new"], floors: [2, 14], weight: 4, floorM: 3, groundRatio: 1.1, bayM: [2.7, 3.7], widthM: [1.1, 1.8], heightM: [2, 2.3], sillM: 0.15, pattern: "single", shops: 0.15 },
  { id: "flats-new-balcony", uses: ["flats"], eras: ["new"], floors: [3, 45], weight: 3, floorM: 3, groundRatio: 1.15, bayM: [2.9, 3.9], widthM: [1.2, 1.7], heightM: [1.9, 2.2], sillM: 0.2, pattern: "balcony", shops: 0.15 },
  { id: "tower-new", uses: ["flats", "hotel"], eras: ["new"], floors: [14, 120], weight: 3, floorM: 3.1, groundRatio: 1.5, bayM: [2.4, 3.2], widthM: [1.7, 2.3], heightM: [2, 2.3], sillM: 0.3, pattern: "single" },
  // Offices.
  { id: "office-stone", uses: ["office"], eras: TRADITIONAL, floors: [2, 10], weight: 4, floorM: 3.8, groundRatio: 1.25, bayM: [2.8, 3.6], widthM: [1.4, 1.8], heightM: [2.1, 2.4], sillM: 0.8, pattern: "single", shops: 0.35 },
  { id: "office-brick-tower", uses: ["office"], eras: TRADITIONAL, floors: [8, 110], weight: 4, floorM: 3.7, groundRatio: 1.5, bayM: [3.6, 4.6], widthM: [1.15, 1.35], heightM: [1.8, 2.1], sillM: 0.85, pattern: "pair", shops: 0.3 },
  { id: "office-grid", uses: ["office"], eras: MODERN, floors: [1, 40], weight: 3, floorM: 3.6, groundRatio: 1.15, bayM: [2.7, 3.4], widthM: [1.7, 2.3], heightM: [1.7, 2.1], sillM: 0.85, pattern: "single", shops: 0.15 },
  { id: "office-ribbon", uses: ["office"], eras: MODERN, floors: [2, 30], weight: 3, floorM: 3.6, groundRatio: 1.15, bayM: [1.35, 1.8], widthM: [1.25, 1.65], heightM: [1.6, 1.95], sillM: 0.9, pattern: "ribbon", shops: 0.15 },
  { id: "office-glass", uses: ["office"], eras: ["new"], floors: [3, 140], weight: 4, floorM: 3.9, groundRatio: 1.35, bayM: [1.4, 3], widthM: [1.3, 2.8], heightM: [3, 3.4], sillM: 0.3, pattern: "curtain" },
  // Shops.
  { id: "big-box", uses: ["shop"], eras: MODERN, floors: [1, 2], weight: 4, floorM: 5, groundRatio: 1, bayM: [5, 7], widthM: [2, 3], heightM: [2, 2.6], sillM: 0.1, pattern: "none", ground: "shop", bareEnds: 1 },
  { id: "high-street", uses: ["shop"], eras: ANY, floors: [1, 5], stands: "row", weight: 4, floorM: 3.1, groundRatio: 1.2, bayM: [2.3, 3.2], widthM: [1, 1.5], heightM: [1.4, 1.8], sillM: 0.8, pattern: "single", ground: "shop", bareEnds: 0.6 },
  { id: "store", uses: ["shop"], eras: ANY, floors: [2, 10], weight: 3, floorM: 4.2, groundRatio: 1.1, bayM: [3, 4.5], widthM: [1.6, 2.6], heightM: [1.8, 2.4], sillM: 0.9, pattern: "single", ground: "shop" },
  // Halls: gates and light from above, few windows.
  { id: "works", uses: ["hall"], eras: TRADITIONAL, floors: [1, 6], weight: 4, floorM: 4.3, groundRatio: 1.05, bayM: [3.6, 4.8], widthM: [2.1, 3], heightM: [2.1, 2.7], sillM: 1.1, pattern: "single" },
  { id: "hall-strip", uses: ["hall"], eras: MODERN, floors: [1, 3], weight: 3, floorM: 7, groundRatio: 1, bayM: [2.5, 4], widthM: [2.3, 3.8], heightM: [0.9, 1.3], sillM: 4.6, pattern: "ribbon" },
  { id: "hall-gates", uses: ["hall"], eras: MODERN, floors: [1, 4], weight: 4, floorM: 7, groundRatio: 1, bayM: [6, 10], widthM: [3, 4], heightM: [3.4, 4.2], sillM: 0, pattern: "none", ground: "gates", bareEnds: 0.7 },
  // Worship: a few tall windows, a tower with small openings per stage.
  { id: "nave", uses: ["church"], eras: ANY, floors: [1, 40], weight: 1, floorM: 11, groundRatio: 1, bayM: [4.2, 6.2], widthM: [1.2, 1.9], heightM: [4.5, 6], sillM: 3, pattern: "arched" },
  // Schools, hospitals, town halls.
  { id: "school-old", uses: ["public"], eras: TRADITIONAL, floors: [1, 6], weight: 3, floorM: 4, groundRatio: 1.05, bayM: [3.8, 5], widthM: [1.15, 1.4], heightM: [2.1, 2.5], sillM: 0.9, pattern: "pair" },
  { id: "civic", uses: ["public", "hotel"], eras: ["old"], floors: [1, 7], weight: 3, floorM: 4.2, groundRatio: 1.1, bayM: [2.9, 3.8], widthM: [1.25, 1.5], heightM: [2.2, 2.6], sillM: 0.8, pattern: "single" },
  { id: "school-modern", uses: ["public"], eras: MODERN, floors: [1, 5], weight: 3, floorM: 3.6, groundRatio: 1, bayM: [1.8, 2.6], widthM: [1.65, 2.4], heightM: [1.7, 2], sillM: 0.9, pattern: "ribbon" },
  { id: "ward", uses: ["public"], eras: MODERN, floors: [1, 25], weight: 3, floorM: 3.7, groundRatio: 1.05, bayM: [3, 3.8], widthM: [1.6, 2.2], heightM: [1.6, 1.9], sillM: 0.9, pattern: "single" },
  { id: "hotel", uses: ["hotel"], eras: ANY, floors: [2, 45], weight: 3, floorM: 3.1, groundRatio: 1.35, bayM: [3.3, 4], widthM: [1.5, 2], heightM: [1.5, 1.8], sillM: 0.7, pattern: "single", shops: 0.35 },
  // Stations: large round-headed openings, or a modern ribbon.
  { id: "station-old", uses: ["station"], eras: TRADITIONAL, floors: [1, 5], weight: 3, floorM: 5.2, groundRatio: 1.1, bayM: [3.8, 5], widthM: [1.8, 2.3], heightM: [3, 3.6], sillM: 0.7, pattern: "arched" },
  { id: "station-new", uses: ["station"], eras: MODERN, floors: [1, 8], weight: 3, floorM: 4.5, groundRatio: 1.1, bayM: [2, 3], widthM: [1.8, 2.8], heightM: [2.6, 3.2], sillM: 0.6, pattern: "ribbon" },
  { id: "parking-deck", uses: ["parking"], eras: ANY, floors: [2, 20], weight: 1, floorM: 3, groundRatio: 1, bayM: [5, 7], widthM: [4.6, 6.6], heightM: [1.2, 1.5], sillM: 1.1, pattern: "deck" },
];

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
  /** Within 38 degrees of the equator. */
  readonly warm: boolean;
}

/** A building's front type with its seeded sizes, still without a wall. */
export interface FrontChoice {
  /** The front type's name, for tests and reports. */
  readonly id: string;
  readonly use: FrontUse;
  /** When it was built: mapped, else guessed. */
  readonly era: FrontEra;
  readonly pattern: number;
  readonly ground: number;
  readonly light: number;
  readonly floorM: number;
  readonly groundRatio: number;
  readonly bayM: number;
  readonly widthM: number;
  readonly heightM: number;
  readonly sillM: number;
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

/**
 * How likely each period is when the map gives no year, which is nine
 * buildings of ten: a house in a closed row is mostly old, a long free block
 * mostly post-war, a tower never old.
 */
function eraWeights(
  subject: FrontSubject,
  floors: number,
): readonly (readonly [FrontEra, number])[] {
  if (floors > 12) {
    return [
      ["interwar", 1],
      ["postwar", 4],
      ["new", 5],
    ];
  }
  if (subject.attached) {
    return [
      ["old", 6],
      ["interwar", 1.5],
      ["postwar", 2],
      ["new", 1],
    ];
  }
  if (subject.areaM2 > 400) {
    return [
      ["old", 1],
      ["interwar", 1],
      ["postwar", 4],
      ["new", 3],
    ];
  }
  return [
    ["old", 2],
    ["interwar", 2],
    ["postwar", 3.5],
    ["new", 2],
  ];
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

/** The use of a building: tagged on it or its outline, else guessed. */
export function frontUseOf(subject: FrontSubject): FrontUse {
  const own = taggedUse(subject.tags);
  const use = own ?? taggedUse(subject.outline);
  const floors = floorsOf(subject, FALLBACK_FLOOR_M);
  return use ?? guessedUse(subject, floors);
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
    (type.stands === undefined || (type.stands === "row") === subject.attached)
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

function weightOf(type: FrontType, warm: boolean): number {
  if (type.climate === undefined) return type.weight;
  return type.weight * ((type.climate === "warm") === warm ? 3 : 1 / 3);
}

/** The period of a building: mapped on it or its outline, else a pick. */
function eraOf(subject: FrontSubject): FrontEra {
  const year = yearOf(subject.tags) ?? yearOf(subject.outline);
  if (year !== undefined) return eraOfYear(year);
  const weights = eraWeights(subject, floorsOf(subject, FALLBACK_FLOOR_M));
  return weighted(weights, unit(subject.key, "front-era")) ?? "postwar";
}

/**
 * The front of a building, or undefined for one without windows. The same
 * subject gives the same front on every device and visit.
 */
export function chooseFront(subject: FrontSubject): FrontChoice | undefined {
  const use = frontUseOf(subject);
  if (use === "blank") return undefined;
  const { key } = subject;
  const era = eraOf(subject);
  // THE PERIOD GIVES WAY FIRST: a use with no type of that period and size
  // takes one of any period, so a table hole never blanks a real house.
  const candidates = candidatesFor(use, subject, era);
  const type = weighted(
    candidates.map((t) => [t, weightOf(t, subject.warm)] as const),
    unit(key, "front-type"),
  );
  if (type === undefined) return undefined;
  const between = ([min, max]: Range, salt: string): number =>
    min + (max - min) * unit(key, salt);
  const shop = unit(key, "front-shop") < (type.shops ?? 0);
  return {
    id: type.id,
    use,
    era: type.eras.includes(era) ? era : type.eras[0]!,
    pattern: FRONT_PATTERN[type.pattern],
    ground: FRONT_GROUND[type.ground ?? (shop ? "shop" : "same")],
    light: FRONT_LIGHT[LIGHT_OF_USE[use] ?? "home"],
    floorM: type.floorM,
    // A shop front needs the height of one.
    groundRatio: shop ? Math.max(type.groundRatio, 1.2) : type.groundRatio,
    bayM: between(type.bayM, "front-bay"),
    widthM: between(type.widthM, "front-width"),
    heightM: between(type.heightM, "front-height"),
    sillM: type.sillM,
    bareEnds: unit(key, "front-ends") < (type.bareEnds ?? 0),
  };
}
