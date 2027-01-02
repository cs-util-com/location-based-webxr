/**
 * Where the windows of a front are: its floors, its bays, its door bay, and
 * the windows as grids of equal cells.
 *
 * GRIDS, NOT WINDOWS. A front of 12 floors and 9 bays is one grid, and a
 * renderer draws it as one rectangle. What breaks the grid (a low top floor,
 * a shop, a pair in the middle, a stair between the floors, a low neighbour)
 * is a grid of its own beside it. What differs inside a grid (a smaller
 * window in every second bay, a bay left out) is a rule of the grid that
 * {@link windowInCell} and the shader both follow.
 *
 * WHOLE BAYS. The bays are stretched until a whole number fits between the two
 * corner margins, so no window is ever cut by a corner.
 *
 * @see window-layout.ts.md
 */

import type { FrontChoice, Glazing } from "./front-rules.js";
import { mixedUnit } from "./stable-jitter.js";
import {
  freeOnFloor,
  holdsFloors,
  isHiddenAlike,
  type Span,
  type WallFront,
} from "./wall-fronts.js";

/** One floor of a front. */
export interface Storey {
  /** 0 is the lowest floor of this volume. */
  readonly floor: number;
  readonly lowM: number;
  readonly highM: number;
  /** The longest stretch of it that nothing covers. */
  readonly free: Span;
}

/** A grid of equal cells on one flat piece of a front, a window in each. */
export interface WindowRun {
  /** The piece of the front it lies on. */
  readonly piece: number;
  /** From the start of the FRONT to the grid's left edge, metres. */
  readonly alongM: number;
  /** The height of the grid's lower edge, as in the mesh. */
  readonly lowM: number;
  readonly cols: number;
  readonly rows: number;
  readonly bayM: number;
  readonly rowM: number;
  /** All windows of a bay together, and one's place, as shares of the cell. */
  readonly width: number;
  readonly height: number;
  readonly sill: number;
  /** Windows side by side in a cell. */
  readonly parts: 1 | 2 | 3;
  /** Every so many bays has a smaller window; 0: none has. */
  readonly altEvery: 0 | 2 | 3;
  /** The smaller window's width as a share of the others'. */
  readonly altWidth: number;
  /** Share of the cells without a window. */
  readonly gaps: number;
  /** Odd rows stand aside by this share of a bay. */
  readonly shift: number;
  readonly glazing: Glazing;
  readonly frame: FrontChoice["frame"];
  readonly light: number;
  readonly deepM: number;
  /** 16 bits that every draw of this grid's cells starts from. */
  readonly seed: number;
}

/** Where a front has its door, for whoever draws one. */
export interface DoorPlace {
  /** From the start of the front to the door's middle, metres. */
  readonly alongM: number;
  readonly lowM: number;
  /** Metres that are free of windows around it; 0 in a shop's glass. */
  readonly freeM: number;
  readonly storeyM: number;
}

/** A front with its floors, its windows and its door. */
export interface FrontLayout {
  readonly front: WallFront;
  readonly storeys: readonly Storey[];
  readonly runs: readonly WindowRun[];
  readonly door?: DoorPlace;
}

/** A piece of wall shorter than this has no window, metres. */
const MIN_WALL_M = 1.3;
/** Wall between the last window's bay and a corner, metres. */
const CORNER_M: Span = [0.35, 1.1];
/** The same where a front only bends a little. */
const KINK_M = 0.12;
/** Wall between the windows of a group, metres. */
const MULLION_M = 0.16;
/** A cell's edge that stays wall, metres. */
const PIER_M = 0.22;
/** Above a window at least this much wall, metres. */
const LINTEL_M = 0.18;
/** A shop's bay, the wall under its glass and its highest glass, metres. */
const SHOP_BAY_M: Span = [2.6, 5.2];
const SHOP_RISER_M = 0.35;
const SHOP_GLASS_M = 3.1;
/** A top floor that is low has windows of this share of the others' height. */
const LOW_TOP = 0.7;
/** Bare tops only from this many floors on. */
const BARE_TOP_FLOORS = 6;
/** A stair needs a front of this many bays. */
const STAIR_BAYS = 6;
/** A middle that stands out needs this many bays. */
const AXIS_BAYS = 5;
/** What a grid can hold in one direction. */
export const MAX_CELLS = 255;

const mix = (u: number, [from, to]: Span): number => from + (to - from) * u;
const clamp = (v: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, v));

/**
 * A number in 0..1 for one cell of a grid, the same here and in the shader:
 * only 32-bit integer steps, which both do exactly.
 */
export function cellUnit(
  seed: number,
  col: number,
  row: number,
  salt: number,
): number {
  let h =
    seed ^
    Math.imul(col + 1, 0x9e3779b1) ^
    Math.imul(row + 1, 0x85ebca77) ^
    Math.imul(salt, 0xc2b2ae3d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 0x1_0000_0000;
}

/** The salt of {@link cellUnit} that decides whether a cell has a window. */
export const GAP_SALT = 1;

/** A cell's window as shares of the cell, or undefined for a gap. */
export function windowInCell(
  run: WindowRun,
  col: number,
  row: number,
):
  | { left: number; right: number; low: number; high: number; alt: boolean }
  | undefined {
  if (cellUnit(run.seed, col, row, GAP_SALT) < run.gaps) return undefined;
  const alt = run.altEvery > 0 && col % run.altEvery === run.altEvery - 1;
  const width = run.width * (alt ? run.altWidth : 1);
  // A small window keeps the others' upper edge, as lintels are in one line.
  const height = run.height * (alt ? Math.max(0.6, run.altWidth) : 1);
  const middle = 0.5 + (row % 2 === 1 ? run.shift : 0);
  const high = run.sill + run.height;
  return {
    left: middle - width / 2,
    right: middle + width / 2,
    low: high - height,
    high,
    alt,
  };
}

/** The floors of a front, from its foot to the eave, lowest first. */
export function storeysOf(front: WallFront): Storey[] {
  const { choice, topM, footM, levels, onGround } = front;
  const wallM = topM - footM;
  if (!(wallM > 1.8)) return [];
  const ratio = onGround ? choice.groundRatio : 1;
  const counted =
    levels !== undefined && levels >= 1 && holdsFloors(wallM, levels)
      ? Math.round(levels)
      : Math.round(wallM / choice.floorM - ratio + 1);
  const floors = clamp(counted, 1, MAX_CELLS);
  const floorM = wallM / (floors - 1 + ratio);
  const groundM = floors === 1 ? wallM : floorM * ratio;
  const storeys: Storey[] = [];
  let last: Storey | undefined;
  for (let floor = 0; floor < floors; floor++) {
    const lowM = last === undefined ? footM : last.highM;
    const own = { lowM, highM: lowM + (floor === 0 ? groundM : floorM) };
    const free =
      last !== undefined && isHiddenAlike(front.covers, last, own)
        ? last.free
        : freeOnFloor(front, own.lowM, own.highM);
    last = { floor, ...own, free };
    storeys.push(last);
  }
  return storeys;
}

/** One kind of window for a row of bays. */
interface Style {
  readonly bayM: number;
  readonly widthM: number;
  readonly heightM: number;
  readonly sillM: number;
  readonly parts: 1 | 2 | 3;
  readonly glazing: Glazing;
  readonly altEvery: 0 | 2 | 3;
  readonly gaps: number;
  readonly shift: number;
}

/** The window of a type as `rowM` of floor height leaves it. */
function styleOf(front: WallFront, rowM: number): Style {
  const { choice } = front;
  // A LOW FLOOR HAS LOW WINDOWS, a high one only slightly higher ones.
  const scale = clamp(rowM / choice.floorM, 0.55, 1.15);
  const isBand = choice.glazing === "ribbon" || choice.glazing === "strip";
  const back = !front.street && !isBand;
  return {
    bayM: choice.bayM * (back ? 1.18 : 1),
    widthM: choice.widthM,
    heightM: choice.heightM * scale,
    sillM: choice.sillM * scale,
    parts: choice.group,
    glazing: choice.glazing,
    altEvery: choice.mixedEvery,
    gaps: isBand ? choice.gaps : Math.max(choice.gaps, back ? 0.1 : 0),
    shift: choice.stagger,
  };
}

/** The windows of the ground floor of a shop. */
function shopStyle(front: WallFront, rowM: number, seed: number): Style {
  const bayM = mix(cellUnit(seed, 0, 0, 11), SHOP_BAY_M);
  return {
    bayM,
    widthM: bayM - 0.45,
    heightM: clamp(rowM - SHOP_RISER_M - 0.65, 1.4, SHOP_GLASS_M),
    sillM: SHOP_RISER_M,
    parts: 1,
    glazing: "shop",
    altEvery: 0,
    gaps: 0,
    shift: 0,
  };
}

/** A stretch of floors with the same free wall and the same windows. */
interface Band {
  readonly lowM: number;
  readonly rowM: number;
  readonly rows: number;
  readonly free: Span;
  readonly style: Style;
  readonly kind: "ground" | "upper" | "top";
}

const sameSpan = (a: Span, b: Span): boolean =>
  a === b || (Math.abs(a[0] - b[0]) < 0.05 && Math.abs(a[1] - b[1]) < 0.05);

/** The floors of a front as bands, without the floors that have no windows. */
function bandsOf(
  front: WallFront,
  storeys: readonly Storey[],
  seed: number,
): Band[] {
  const { choice, street, end, onGround } = front;
  const count = storeys.length;
  const isShop = choice.ground === "shop" && street && !end && onGround;
  const isGates = choice.ground === "gates";
  if (choice.onlyGround && !(onGround && (isShop || isGates))) return [];
  const bands: Band[] = [];
  for (const { floor, lowM, highM, free } of storeys) {
    const rowM = highM - lowM;
    const isGround = floor === 0 && onGround;
    const isTop = floor === count - 1 && count > 2;
    if (choice.onlyGround && !isGround) continue;
    if (isTop && choice.top === "bare" && count >= BARE_TOP_FLOORS) continue;
    const plain = styleOf(front, rowM);
    const low = isTop && choice.top === "low";
    const style =
      isGround && isShop
        ? shopStyle(front, rowM, seed)
        : low
          ? { ...plain, heightM: plain.heightM * LOW_TOP, altEvery: 0 as const }
          : plain;
    const kind = isGround ? "ground" : low ? "top" : "upper";
    const last = bands.at(-1);
    if (
      kind === "upper" &&
      last?.kind === "upper" &&
      sameSpan(last.free, free)
    ) {
      bands[bands.length - 1] = { ...last, rows: last.rows + 1 };
    } else {
      bands.push({ lowM, rowM, rows: 1, free, style, kind });
    }
  }
  return bands;
}

/** A stretch of bays of a band and what is special about it. */
interface Bays {
  readonly from: number;
  readonly count: number;
  readonly as: "plain" | "axis" | "stair";
}

/** The bays of a band in stretches: its middle, its stair, its door. */
function baysOf(
  front: WallFront,
  band: Band,
  count: number,
  doorBay: number | undefined,
): Bays[] {
  const { choice } = front;
  const marks: Bays[] = [];
  const isUpper = band.kind !== "ground";
  if (choice.stairs && count >= STAIR_BAYS && !front.end && isUpper) {
    // A STAIR SERVES THREE BAYS TO EITHER SIDE, so a long block has several.
    const stairs = Math.max(1, Math.round(count / 8));
    for (let i = 0; i < stairs; i++) {
      const from = Math.floor(((i + 0.5) * count) / stairs);
      marks.push({ from, count: 1, as: "stair" });
    }
  } else if (
    choice.axis &&
    front.street &&
    !front.end &&
    count >= AXIS_BAYS &&
    count % 2 === 1 &&
    band.style.glazing !== "shop"
  ) {
    const wide = count >= 9 ? 3 : 1;
    marks.push({ from: (count - wide) / 2, count: wide, as: "axis" });
  }
  const bays: Bays[] = [];
  let at = 0;
  const plain = (to: number): void => {
    // The door's bay is left out of whatever stretch it falls in.
    for (const [from, until] of doorBay === undefined || band.kind !== "ground"
      ? [[at, to]]
      : [
          [at, clamp(doorBay, at, to)],
          [clamp(doorBay + 1, at, to), to],
        ]) {
      if (until! > from!) {
        bays.push({ from: from!, count: until! - from!, as: "plain" });
      }
    }
  };
  for (const mark of marks) {
    plain(mark.from);
    const isDoor = band.kind === "ground" && mark.from === doorBay;
    if (!isDoor) bays.push(mark);
    at = mark.from + mark.count;
  }
  plain(count);
  return bays;
}

/** What one stretch of bays looks like in its cells. */
function cellsOf(
  style: Style,
  bayM: number,
  rowM: number,
  as: Bays["as"],
): Pick<
  WindowRun,
  "width" | "height" | "sill" | "parts" | "altEvery" | "shift"
> {
  const isBand = style.glazing === "ribbon";
  const heightM = Math.min(style.heightM, rowM - LINTEL_M - 0.02);
  const sillM = clamp(style.sillM, 0, rowM - LINTEL_M - heightM);
  const shape = { height: heightM / rowM, sill: sillM / rowM };
  if (as === "stair") {
    const width = Math.min(0.75, bayM - 2 * PIER_M) / bayM;
    return { ...shape, width, parts: 1, altEvery: 0, shift: 0 };
  }
  if (isBand) {
    return { ...shape, width: 1, parts: 1, altEvery: 0, shift: 0 };
  }
  const roomM = bayM - 2 * PIER_M;
  let parts = as === "axis" && style.parts === 1 ? 2 : style.parts;
  const allM = (n: number): number => n * style.widthM + (n - 1) * MULLION_M;
  while (parts > 1 && allM(parts) * 0.85 > roomM) parts = (parts - 1) as 1 | 2;
  const width = Math.min(allM(parts), roomM) / bayM;
  return {
    ...shape,
    width,
    parts,
    altEvery: as === "axis" ? 0 : style.altEvery,
    shift: Math.min(style.shift, (1 - width) / 2),
  };
}

/** The bay a front's door takes: the middle, or the first or last of a house. */
function doorBayOf(front: WallFront, count: number, seed: number): number {
  const isHouse = front.choice.use === "house";
  if (count % 2 === 1 && (front.choice.axis || !isHouse))
    return (count - 1) / 2;
  const u = cellUnit(seed, 0, 0, 12);
  return isHouse ? (u < 0.5 ? 0 : count - 1) : Math.floor(u * count);
}

/** Lays out one front. */
export function layoutFront(front: WallFront): FrontLayout {
  const { choice, building, index } = front;
  const storeys = storeysOf(front);
  const seed = Math.floor(
    mixedUnit(building, `front-wall-${index}`) * 0x1_0000,
  );
  const runs: WindowRun[] = [];
  let door: DoorPlace | undefined;
  const bare = front.end && choice.bareEnds && !front.main;
  const bands = bare ? [] : bandsOf(front, storeys, seed);
  // ONE MARGIN PER BUILDING, so its corners look alike.
  const cornerM = mix(mixedUnit(building, "front-corner"), CORNER_M);
  const mainPiece = front.pieces.reduce(
    (best, piece, i) =>
      piece.lengthM > front.pieces[best]!.lengthM ? i : best,
    0,
  );
  const layPiece = (band: Band, piece: number): void => {
    const { startM, lengthM } = front.pieces[piece]!;
    const { style, lowM, rowM, rows } = band;
    const isBand = style.glazing === "ribbon";
    const kink = isBand ? 0 : KINK_M;
    const from = Math.max(
      startM + (piece === 0 && !front.curved ? 0 : kink),
      band.free[0] + (front.curved && band.free[0] === 0 ? 0 : cornerM),
    );
    const to = Math.min(
      startM +
        lengthM -
        (piece === front.pieces.length - 1 && !front.curved ? 0 : kink),
      band.free[1] -
        (front.curved && band.free[1] >= front.lengthM - 0.01 ? 0 : cornerM),
    );
    const roomM = to - from;
    if (roomM < (front.curved ? 0.3 : MIN_WALL_M - 2 * KINK_M)) return;
    const count = Math.max(1, Math.round(roomM / style.bayM));
    const bayM = roomM / count;
    const isDoorHere =
      front.main &&
      front.onGround &&
      band.kind === "ground" &&
      piece === mainPiece;
    const isShop = style.glazing === "shop";
    const doorBay =
      isDoorHere && choice.ground !== "gates"
        ? doorBayOf(front, count, seed)
        : undefined;
    if (doorBay !== undefined) {
      door = {
        alongM: from + (doorBay + 0.5) * bayM,
        lowM,
        freeM: isShop ? 0 : bayM,
        storeyM: rowM,
      };
    }
    // A band of glass and a shop go on over the door.
    const leftOut = isShop || isBand ? undefined : doorBay;
    for (const stretch of baysOf(front, band, count, leftOut)) {
      const isStair = stretch.as === "stair";
      // A STAIR'S WINDOWS LIE BETWEEN THE FLOORS, one fewer than those.
      const stairRows = isStair ? rows - 1 : rows;
      if (stairRows < 1) continue;
      for (let at = 0; at < stretch.count; at += MAX_CELLS) {
        runs.push({
          piece,
          alongM: from + (stretch.from + at) * bayM,
          lowM: lowM + (isStair ? rowM / 2 : 0),
          cols: Math.min(MAX_CELLS, stretch.count - at),
          rows: stairRows,
          bayM,
          rowM,
          ...cellsOf(style, bayM, rowM, stretch.as),
          altWidth: choice.mixedWidth,
          gaps: stretch.as === "plain" ? style.gaps : 0,
          glazing: isStair ? "plain" : style.glazing,
          frame: choice.frame,
          light: isShop ? 2 : choice.light,
          deepM: choice.deepM,
          seed: (seed + runs.length * 977) & 0xffff,
        });
      }
    }
  };
  for (const band of bands) {
    for (let piece = 0; piece < front.pieces.length; piece++) {
      layPiece(band, piece);
    }
  }
  return { front, storeys, runs, ...(door === undefined ? {} : { door }) };
}

/** One window as a rectangle on its front, metres. */
export interface WindowPlace {
  /** From the start of the front. */
  readonly fromM: number;
  readonly toM: number;
  readonly lowM: number;
  readonly highM: number;
  /** One of the smaller windows between the others. */
  readonly small: boolean;
}

/**
 * Every window of a grid, for what stands at one: a sill, a shutter, a
 * balcony. A group of two or three is one place, a band of glass one per pane.
 */
export function windowsOf(run: WindowRun): WindowPlace[] {
  const places: WindowPlace[] = [];
  for (let row = 0; row < run.rows; row++) {
    for (let col = 0; col < run.cols; col++) {
      const cell = windowInCell(run, col, row);
      if (cell === undefined) continue;
      const left = run.alongM + col * run.bayM;
      const low = run.lowM + row * run.rowM;
      places.push({
        fromM: left + cell.left * run.bayM,
        toM: left + cell.right * run.bayM,
        lowM: low + cell.low * run.rowM,
        highM: low + cell.high * run.rowM,
        small: cell.alt,
      });
    }
  }
  return places;
}
