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

/** Half to the side its steps are seen, and the drawing of one. */
const WALKS_DEG = 48;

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
  // Strike, cast and guard, with room for a line of words at each.
  ...([
    [-1, 2.1],
    [0, 2.1],
    [1, 2.1],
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
  ...([
    [-1, 2.25],
    [0, 2.25],
    [1, 2.25],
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
      const place = {
        ...{ x: c * column + beside, y: row * ROW },
        turnDeg: id === "walking" ? WALKS_DEG : 0,
      };
      return [id, moved[id] ?? place];
    }),
  ) as Record<PoseId, CopyPlace>;
}

/** The copy that the address of the page asks for: `?show=walking`. */
export function copyAsked(search: string): PoseId | null {
  const asked = new URLSearchParams(search).get("show");
  return POSES.find(({ id }) => id === asked)?.id ?? null;
}

/** How large the drawings of a sheet are against the figure, and the room of
 *  each with its name, heights of the figure. */
export const DRAWING = Object.freeze({ scale: 0.42, wide: 0.66, high: 0.64 });
/** Those of a sheet of 16 on each side: columns away from the figure. */
const ASIDE = { tall: 1, wide: 2 } as const;

/** Where the feet of the `count` drawings of a sheet are: in their order row by
 *  row, the first half on the left of all copies as they stand at first, the
 *  others on their right. */
export function drawingPlaces(
  count: number,
  size: Size,
  aspect: number,
): readonly Place[] {
  const copies = Object.values(copyPlaces({}, size, aspect));
  const { right, top, bottom } = aroundAll(copies, aspect);
  const side = Math.ceil(count / 2);
  const columns = size.h > size.w ? ASIDE.tall : ASIDE.wide;
  const across = side > 4 ? columns : 1;
  const rows = Math.ceil(side / across);
  const upper = (top + bottom) / 2 + (rows / 2) * DRAWING.high;
  return Array.from({ length: count }, (_, i) => {
    const isLeft = i < side;
    const n = isLeft ? i : i - side;
    const column = n % across;
    const out = (isLeft ? across - 1 - column : column) + 0.5;
    const x = right + out * DRAWING.wide;
    // The name is under the feet.
    const y = upper - (Math.floor(n / across) + 0.8) * DRAWING.high;
    return { x: isLeft ? -x : x, y };
  });
}

/** Around the still figure, all copies and the drawings beside them, on the canvas: y is up, so its
 *  `top` is the higher number. */
export function aroundAll(
  places: readonly Place[],
  aspect: number,
  drawings: readonly Place[] = [],
): Box {
  const all: readonly Place[] = [{ x: 0, y: 0 }, ...places];
  const half = aspect / 2 + 0.1;
  const aside = DRAWING.wide / 2;
  return {
    left: Math.min(
      ...all.map(({ x }) => x - half),
      ...drawings.map(({ x }) => x - aside),
    ),
    right: Math.max(
      ...all.map(({ x }) => x + half),
      ...drawings.map(({ x }) => x + aside),
    ),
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

/** In the first one the movement itself turned the walk to the side, but for
 *  its last days: there the place did, by just `WALKS_DEG`. */
const [UNTURNED, VERSION] = [1, 2] as const;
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
  if (!isJsonObject(value)) return NEW_PAGE;
  const { version, moved, strength } = value;
  if (version !== VERSION && version !== UNTURNED) return NEW_PAGE;
  const good = POSES.flatMap(({ id }) => {
    const one = isJsonObject(moved) ? moved[id] : undefined;
    if (!isPlace(one)) return [];
    const { x, y, turnDeg: kept } = one;
    const isOld = version === UNTURNED && id === "walking";
    const turnDeg =
      isOld && kept !== WALKS_DEG ? (kept + WALKS_DEG) % 360 : kept;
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
