// The scenes: what each paragraph shows on the map. All readings are made up.

import { curve, item, V, type Point } from "./geometry";

export const SCENE_NAMES = [
  "hero",
  "accuracy",
  "glass",
  "samples",
  "frames",
  "align",
  "still",
  "walk",
  "bench",
  "solid",
  "snap",
  "median",
  "relative",
  "first",
  "code",
  "end",
] as const;
export type SceneName = (typeof SCENE_NAMES)[number];

export const LAYERS = [
  "cloud",
  "ring",
  "past",
  "rays",
  "world",
  "frame",
  "fan",
  "foot",
  "phone",
  "gps",
  "ties",
  "shift",
  "label",
  "aura",
  "mean",
  "ahead",
  "ghosts",
  "code",
  "dot",
] as const;
export type Layer = (typeof LAYERS)[number];

/** What the line under the map can speak about. */
export interface Facts {
  /** Seconds in the scene. */
  t: number;
  /** How far the field of pins has opened, 0 to 1. */
  bloom: number;
  /** Metres between the person and the reported point, rounded. */
  error: number;
  isInRing: boolean;
  readings: number;
  /** Metres. */
  walked: number;
  /** How far the direction may be off, in radians. */
  spread: number;
  snap: boolean;
  isScanned: boolean;
  /** Metres from the true spot. */
  meanError: number;
  medianError: number;
}

export interface Scene {
  /** Centre and width of what the map shows. */
  box: readonly [x: number, y: number, w: number];
  start: Point;
  /** The person walks it at `speed` metres a second. */
  route?: readonly Point[];
  speed?: number;
  /** There and back again, or so many times around. */
  back?: boolean;
  loop?: number;
  /** Seconds before the walk begins. */
  wait?: number;
  /** A walk that has already happened. */
  walked?: readonly Point[];
  /** How far the readings scatter; no readings without it. */
  sigma?: number;
  /** A new reading after so many seconds, or so many metres. */
  every?: number;
  metre?: number;
  /** So many readings, and then only for steps the reader makes. */
  limit?: number;
  /** So many readings stay on the map. */
  keep?: number;
  /** All readings are off by this. */
  lean?: Point;
  /** The seed of the readings. */
  seed?: number;
  /** The signal comes by way of the glass front. */
  glass?: boolean;
  /** The phone's track is fitted to the readings. */
  fit?: boolean;
  /** Where the phone's track lies while nothing has aligned it. */
  odd?: typeof ODD;
  /** The two frames are brought together. */
  slide?: boolean;
  snap?: boolean;
  few?: boolean;
  /** Seconds before the code is scanned by itself. */
  scan?: number;
  on: Partial<Record<Layer, number>>;
  say: (facts: Facts) => string;
}

/** Radius of the accuracy ring, in metres. */
export const RING = 5.8;
export const ODD = { turn: 1, x: 1.5, y: 4 } as const;
export const LABEL_AT: Point = V(82.4, 59.1);
/** A scanned code puts the label right at the end of the bench. */
export const CODE_LABEL_AT: Point = V(82, 60.7);
/** The stray reading, before and after it has been thrown off. */
export const STRAY_START: Point = V(53, 36.5);
export const STRAY_AT: Point = V(36, 40);
/** The true spot of a few readings, and the readings. */
export const FEW_AT: Point = V(55, 35);
export const FEW: readonly Point[] = (
  [
    [-2, 0.6],
    [1.8, -2.4],
    [0.4, -1],
    [2.7, 1.4],
    [-3, -1.6],
    [-0.5, 2.6],
  ] as const
).map(([x, y]) => V(FEW_AT.x + x, FEW_AT.y + y));

const WALK = curve(
  [
    [51, 60],
    [46.3, 58.4],
    [44.2, 55.2],
    [43.6, 49],
  ],
  0.25,
);
const ROUND = curve([
  [74.6, 64.6],
  [80, 65.4],
  [85.6, 64.2],
  [87, 60.4],
  [84, 57],
  [78.4, 56.4],
  [74.4, 59],
  [74.6, 64.6],
]);

const count = (n: number) => `${n} reading${n === 1 ? "" : "s"}`;
function fitWords({ spread, walked, readings }: Facts): string {
  const degrees = Math.round((spread * 180) / Math.PI);
  const how =
    degrees > 100 ? "any direction fits" : `direction within ${degrees}\u00b0`;
  return `${Math.round(walked)} m, ${count(readings)}: ${how}.`;
}

type Plan = Omit<Scene, "start"> & { start?: Point };

const PLANS: Record<SceneName, Plan> = {
  hero: {
    box: [43, 53.5, 33],
    route: curve([
      [38, 59],
      [44, 57.2],
      [50, 51.4],
      [53, 47],
    ]),
    speed: 1.5,
    back: true,
    sigma: 3.2,
    every: 1.5,
    on: { cloud: 1, dot: 1 },
    say: ({ bloom, error }) =>
      bloom < 0.3
        ? "The phone says: here."
        : `The point is ${error} m away from you.`,
  },
  accuracy: {
    box: [45, 53, 30],
    route: curve([
      [49, 53],
      [45, 57],
      [38, 59.2],
    ]),
    speed: 1,
    back: true,
    sigma: 3.2,
    every: 1.3,
    on: { cloud: 0.6, dot: 1, ring: 1 },
    say: ({ isInRing }) =>
      isInRing ? "You are inside the ring." : "You are outside the ring.",
  },
  glass: {
    box: [45, 36, 47],
    route: curve([
      [53.5, 47],
      [56.4, 39],
      [59.2, 30],
    ]),
    speed: 2.6,
    sigma: 2.2,
    every: 0.8,
    glass: true,
    on: { cloud: 0.7, dot: 1, rays: 1 },
    say: ({ error }) =>
      error > 15
        ? `Off the glass: ${error} m out.`
        : "Away from the glass: a small error.",
  },
  samples: {
    box: [47, 50, 27],
    start: V(48, 53),
    sigma: 3,
    every: 0.55,
    keep: 60,
    on: { cloud: 0.3, dot: 1, past: 1 },
    say: () => "Every tall pin is one more sample.",
  },
  frames: {
    box: [48.5, 54, 27],
    route: WALK,
    speed: 2.4,
    odd: ODD,
    on: { world: 1, frame: 1, foot: 1, phone: 1 },
    say: () => "Same steps, two frames.",
  },
  align: {
    box: [48.5, 54, 27],
    start: item(WALK, WALK.length - 1),
    walked: WALK,
    odd: ODD,
    slide: true,
    on: { world: 1, frame: 1, foot: 1, phone: 1, shift: 1 },
    say: ({ t }) =>
      t < 2.6 ? "Two frames, one walk." : "A turn and a shift: they agree.",
  },
  still: {
    box: [51, 58.5, 21],
    start: item(WALK, 0),
    sigma: 2,
    every: 0.42,
    limit: 20,
    seed: 4,
    fit: true,
    on: { frame: 1, gps: 1, fan: 1, phone: 1, foot: 1 },
    say: (facts) =>
      facts.walked > 2
        ? fitWords(facts)
        : `${count(facts.readings)}, one spot: any direction fits.`,
  },
  walk: {
    box: [48, 54, 24],
    route: WALK,
    speed: 1.7,
    sigma: 1.7,
    metre: 0.75,
    limit: 20,
    seed: 8,
    fit: true,
    wait: 0.8,
    on: { frame: 1, gps: 1, fan: 1, phone: 1, foot: 1, ties: 1 },
    say: fitWords,
  },
  bench: {
    box: [80, 60.5, 13.5],
    start: V(77.2, 64.6),
    on: { label: 1, aura: 1 },
    say: () => "Roughly the right bench. Not the right slat.",
  },
  solid: {
    box: [80.5, 60.8, 19],
    route: ROUND,
    speed: 1.5,
    loop: 2,
    sigma: 2.4,
    every: 0.6,
    keep: 14,
    on: { label: 1, dot: 1, past: 1 },
    say: () => "Readings jump. The label does not.",
  },
  snap: {
    box: [80.5, 60.8, 19],
    start: V(77, 64.8),
    sigma: 2.6,
    every: 0.95,
    keep: 6,
    snap: true,
    on: { label: 1, dot: 1, past: 0.8 },
    say: ({ snap }) => (snap ? "The label jumps." : "The label stands still."),
  },
  median: {
    box: [48.5, 35.5, 32],
    start: V(60.5, 28.5),
    few: true,
    on: { mean: 1 },
    say: ({ meanError, medianError }) =>
      `Mean ${meanError.toFixed(1)} m off, median ${medianError.toFixed(1)} m.`,
  },
  relative: {
    box: [74.5, 60, 27],
    route: curve([
      [63, 63.4],
      [71.5, 64],
    ]),
    speed: 2.2,
    sigma: 1.6,
    lean: V(-3.6, -3.4),
    every: 1.1,
    on: { label: 1, dot: 1, ahead: 1 },
    say: () => "Walk, and the distance follows.",
  },
  first: {
    box: [77.5, 54, 29],
    route: curve([
      [74.5, 44],
      [73.5, 48],
      [75, 53],
      [78, 56.5],
      [82, 57.5],
    ]),
    speed: 1.7,
    sigma: 2.6,
    every: 0.7,
    fit: true,
    wait: 5.5,
    on: { ghosts: 1, dot: 0.7, cloud: 0.45 },
    say: ({ walked }) =>
      walked < 2
        ? "Standing still: the estimate at its worst."
        : `${Math.round(walked)} m walked: the signs draw together.`,
  },
  code: {
    box: [77.5, 54, 29],
    start: V(75.6, 44.3),
    sigma: 2.6,
    every: 0.7,
    fit: true,
    scan: 3.6,
    on: { ghosts: 1, code: 1 },
    say: ({ isScanned }) =>
      isScanned
        ? "Scanned: one sign, before the first step."
        : "A code at a known position.",
  },
  end: {
    box: [55, 47, 66],
    route: curve([
      [76, 58],
      [76, 64],
      [64, 63.5],
      [52, 60.5],
      [44, 57],
      [52, 49],
      [56, 40],
    ]),
    speed: 2,
    on: { label: 1 },
    say: () => "",
  },
};

/** A scene starts at its `start`, or else where its route does. */
export function sceneOf(name: SceneName): Scene {
  const plan = PLANS[name];
  return { ...plan, start: plan.start ?? item(plan.route ?? [], 0) };
}
