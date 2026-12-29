/**
 * Where the moving copies stand around the still figure, and what of it this
 * device remembers.
 *
 * Sidecar: `copy-places.ts.md`.
 */

import {
  isFiniteNumber,
  isJsonObject,
} from "gps-plus-slam-app-framework/utils/json-guards";
import { STRENGTH } from "../../theater/figure-player";
import { POSES, type PoseId } from "../../theater/figure-poses";
import type { Box, Place, Size } from "./canvas-view";

/** Where the feet of a copy are on the canvas. */
export interface CopyPlace extends Place {
  /** Degrees from where it was drawn to look: 0 at the viewer, and on to the
   *  picture's right. */
  readonly turnDeg: number;
}
/** Those that a person moved. */
export type MovedCopies = Readonly<Partial<Record<PoseId, CopyPlace>>>;

/** Heights of the figure: from the feet of one row to those of the next, and
 *  between two beside each other. */
const ROW = 1.24;
const COLUMN = { least: 0.62, air: 0.12 } as const;
/** The names stand between the still one and those beside it. */
const NAMES_WIDE = 0.42;

/** Upright: three to a row, above and below. Else beside it and behind. */
const TALL: readonly (readonly [column: number, row: number])[] = [
  ...([
    [0, 1],
    [-1, 1],
    [1, 1],
  ] as const),
  ...([
    [0, -1],
    [-1, -1],
    [1, -1],
  ] as const),
  ...([
    [-0.5, -2],
    [0.5, -2],
  ] as const),
];
const WIDE: readonly (readonly [column: number, row: number])[] = [
  ...([
    [-1, 0],
    [1, 0],
    [-2, 0],
    [2, 0],
  ] as const),
  ...([
    [-0.5, 1],
    [0.5, 1],
    [-1.5, 1],
    [1.5, 1],
  ] as const),
];

/** Where all of them stand on a screen of that size, for a figure `aspect`
 *  times as wide as high. */
export function copyPlaces(
  moved: MovedCopies,
  { w, h }: Size,
  aspect: number,
): Readonly<Record<PoseId, CopyPlace>> {
  const isTall = h > w;
  const column = Math.max(COLUMN.least, aspect + COLUMN.air);
  return Object.fromEntries(
    POSES.map(({ id }, i) => {
      const [c, row] = (isTall ? TALL : WIDE)[i]!;
      const beside = isTall ? 0 : Math.sign(c) * NAMES_WIDE;
      const place = { x: c * column + beside, y: row * ROW, turnDeg: 0 };
      return [id, moved[id] ?? place];
    }),
  ) as Record<PoseId, CopyPlace>;
}

/** Around the still figure and all copies, on the canvas: y is up, so its
 *  `top` is the higher number. */
export function aroundAll(
  places: Readonly<Record<PoseId, CopyPlace>>,
  aspect: number,
): Box {
  const all: readonly Place[] = [{ x: 0, y: 0 }, ...Object.values(places)];
  const half = aspect / 2 + 0.1;
  return {
    left: Math.min(...all.map(({ x }) => x)) - half,
    right: Math.max(...all.map(({ x }) => x)) + half,
    top: Math.max(...all.map(({ y }) => y)) + 1.05,
    bottom: Math.min(...all.map(({ y }) => y)) - 0.15,
  };
}

/** What this device remembers of the page, apart from the figures. */
export interface KeptPage {
  readonly moved: MovedCopies;
  readonly strength: number;
}
export const NEW_PAGE: KeptPage = Object.freeze({
  moved: {},
  strength: STRENGTH.start,
});

const VERSION = 1;
const KEY = "theater-skeleton-page";
const FARTHEST = 50;

const isPlace = (value: unknown): value is CopyPlace =>
  isJsonObject(value) &&
  [value["x"], value["y"]].every(
    (v) => isFiniteNumber(v) && Math.abs(v) <= FARTHEST,
  ) &&
  isFiniteNumber(value["turnDeg"]) &&
  value["turnDeg"] >= 0 &&
  value["turnDeg"] < 360;

/** What is wrong is as new; the rest holds. */
export function readKeptPage(text: string | null): KeptPage {
  let value: unknown;
  try {
    value = JSON.parse(text ?? "");
  } catch {
    return NEW_PAGE;
  }
  if (!isJsonObject(value) || value["version"] !== VERSION) return NEW_PAGE;
  const { moved, strength } = value;
  const good = POSES.flatMap(({ id }) => {
    const one = isJsonObject(moved) ? moved[id] : undefined;
    if (!isPlace(one)) return [];
    const { x, y, turnDeg } = one;
    return [[id, { x, y, turnDeg }] as const];
  });
  const isStrength =
    isFiniteNumber(strength) &&
    strength >= STRENGTH.least &&
    strength <= STRENGTH.most;
  return {
    moved: Object.fromEntries(good),
    strength: isStrength ? strength : NEW_PAGE.strength,
  };
}

export function keptPage(storage: Storage | null): KeptPage {
  try {
    return readKeptPage(storage?.getItem(KEY) ?? null);
  } catch {
    return NEW_PAGE;
  }
}
/** Nothing is said when this browser keeps nothing: only places are lost. */
export function keepPage(storage: Storage | null, page: KeptPage): void {
  try {
    storage?.setItem(KEY, JSON.stringify({ version: VERSION, ...page }));
  } catch {
    // The storage is full.
  }
}
