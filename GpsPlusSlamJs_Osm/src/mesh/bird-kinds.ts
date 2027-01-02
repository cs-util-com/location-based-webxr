/**
 * Which birds live where: a few kinds everybody knows, by the climate and by
 * what is under them.
 *
 * @see bird-kinds.ts.md
 */

import { lifeRandom } from "./life-random.js";

/** The kinds, in the order the page's tables have them. */
export const BIRDS = [
  "gull",
  "tern",
  "pigeon",
  "crow",
  "soarer",
  "duck",
  "swan",
  "egret",
  "heron",
] as const;
export type Bird = (typeof BIRDS)[number];

/** A coarse climate. */
export type BirdClimate =
  | "tropical-wet"
  | "tropical-dry"
  | "desert"
  | "steppe"
  | "mediterranean"
  | "temperate"
  | "continental"
  | "boreal"
  | "polar";

/** Where birds are looked for. */
export type BirdHabitat =
  /** In the air over water. */
  | "over-water"
  /** Afloat on a river, a canal or a pond. */
  | "afloat"
  /** Afloat on the sea. */
  | "at-sea"
  /** On the bank of a river or pond. */
  | "bank"
  | "square"
  | "park"
  /** High over the city. */
  | "sky";

/** A kind, and up to which number in 0..1 it is taken. */
type Shares = readonly (readonly [bird: Bird, upTo: number])[];

const COOL: Readonly<Record<BirdHabitat, Shares>> = {
  "over-water": [["gull", 1]],
  afloat: [
    ["duck", 0.74],
    ["swan", 0.88],
    ["gull", 1],
  ],
  "at-sea": [["gull", 1]],
  bank: [["heron", 0.12]],
  square: [["pigeon", 1]],
  park: [
    ["crow", 0.7],
    ["pigeon", 1],
  ],
  sky: [],
};

const WARM: Readonly<Record<BirdHabitat, Shares>> = {
  "over-water": [
    ["tern", 0.6],
    ["gull", 1],
  ],
  afloat: [["duck", 0.6]],
  "at-sea": [["gull", 0.4]],
  bank: [
    ["egret", 0.5],
    ["heron", 0.6],
  ],
  square: [["pigeon", 1]],
  park: [
    ["egret", 0.35],
    ["crow", 0.65],
    ["pigeon", 1],
  ],
  sky: [["soarer", 0.6]],
};

const BY_CLIMATE: Readonly<
  Record<BirdClimate, Readonly<Record<BirdHabitat, Shares>>>
> = {
  "tropical-wet": WARM,
  "tropical-dry": WARM,
  desert: {
    ...WARM,
    "over-water": [["gull", 1]],
    bank: [["egret", 0.3]],
    park: [["pigeon", 0.7]],
    sky: [["soarer", 0.35]],
  },
  steppe: { ...COOL, bank: [["egret", 0.25]], sky: [["soarer", 0.4]] },
  mediterranean: {
    ...COOL,
    "over-water": [
      ["gull", 0.85],
      ["tern", 1],
    ],
    afloat: [
      ["duck", 0.75],
      ["gull", 1],
    ],
    bank: [["egret", 0.25]],
    sky: [["soarer", 0.15]],
  },
  temperate: COOL,
  continental: COOL,
  boreal: COOL,
  polar: {
    ...COOL,
    afloat: [
      ["duck", 0.5],
      ["gull", 1],
    ],
    bank: [],
    square: [],
    park: [["crow", 0.3]],
  },
};

/** The bird of one place, the same for the same seed; often none. */
export function birdOf(
  habitat: BirdHabitat,
  climate: BirdClimate,
  seed: number,
): Bird | undefined {
  const pick = lifeRandom(seed, 41);
  return BY_CLIMATE[climate][habitat].find(([, upTo]) => pick < upTo)?.[0];
}
