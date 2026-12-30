/**
 * The character-sheet cut, alignment: each pose is cropped, the four of the
 * upper row are scaled by one common factor, stood on one baseline and
 * centred by their legs in equal cells; those of a lower row are made as tall
 * from the feet to the crown as the first pose is; the eight below them in a
 * sheet of 4 x 4 get square frames of one scale; `composeSheet` lays the cells side by side as the
 * canonical sheet the visitor's side reads.
 *
 * @see sheet-align.ts.md
 */

import { SMALLEST_SIZE } from "./character-record.js";
import type { CutSettings } from "./cut-settings.js";
import { findHead, type FoundHead } from "../theater/head-finder.js";
import {
  blankImage,
  drawScaled,
  scaledImage,
  type RgbaImage,
} from "./rgba-image.js";
import type { Cut } from "./sheet-cut.js";
import { SOLID, type FigureRun } from "./sheet-pieces.js";

/** The cut as one RGBA picture (the cut colours, the cut alpha). */
function cutImage(cut: Cut, w: number, h: number): RgbaImage {
  const out = blankImage(w, h);
  const od = out.data;
  for (let i = 0, n = w * h; i < n; i++) {
    const p = i * 4;
    od[p] = cut.rgb[p]!;
    od[p + 1] = cut.rgb[p + 1]!;
    od[p + 2] = cut.rgb[p + 2]!;
    od[p + 3] = cut.alpha[i]!;
  }
  return out;
}

/** Which pixels are pose `k`'s (0-15); without an owner map every pixel in
 *  the pose's columns is. */
type Owns = (i: number, k: number) => boolean;

/** Leaves only pose `k`'s pixels visible inside its box of `src`. */
function showOnly(
  src: RgbaImage,
  cut: Cut,
  r: FigureRun,
  k: number,
  owns: Owns,
): void {
  for (let y = r.y0; y <= r.y1; y++) {
    for (let x = r.x0; x <= r.x1; x++) {
      const i = y * src.width + x;
      src.data[i * 4 + 3] = owns(i, k) ? cut.alpha[i]! : 0;
    }
  }
}

/** The horizontal anchor: the median figure column in the bottom quarter
 *  (the legs), so an outstretched arm does not push the body off centre. */
function legAnchor(
  alpha: Uint8Array,
  w: number,
  r: FigureRun,
  k: number,
  owns: Owns,
): number {
  const yFrom = Math.round(r.y1 - 0.25 * (r.y1 - r.y0));
  const hist = new Uint32Array(r.x1 - r.x0 + 1);
  let total = 0;
  for (let y = yFrom; y <= r.y1; y++) {
    const row = y * w;
    for (let x = r.x0; x <= r.x1; x++) {
      if (alpha[row + x]! >= SOLID && owns(row + x, k)) {
        hist[x - r.x0] = hist[x - r.x0]! + 1;
        total++;
      }
    }
  }
  let acc = 0;
  for (let i = 0; i < hist.length; i++) {
    acc += hist[i]!;
    if (acc >= total / 2) {
      return r.x0 + i;
    }
  }
  return (r.x0 + r.x1) / 2;
}

export interface Aligned {
  /** Four cells of `cellW` x `cellH`, idle, talk-a, talk-b, beckon. */
  readonly frames: RgbaImage[];
  /** The common scale from the picture to the cells. */
  readonly scale: number;
  /** The four of a lower row, when the sheet has one. */
  readonly bottom?: BottomRow;
  /** The eight below them, when the sheet has 16. */
  readonly actions?: ActionPoses;
}

/** Back, step, raised, hurt. */
export interface BottomRow {
  readonly frames: readonly RgbaImage[];
  /** How large each figure is in its cell, against the first pose: 1, or less
   *  where what sticks out would not have fitted into the cell. Drawn larger
   *  by 1 / size it is as tall as the first pose. Never below
   *  `SMALLEST_SIZE`: what would be is drawn smaller than the first pose. */
  readonly sizes: readonly number[];
}

/** Strike, cast, guard, kneeling, sitting, and defeated on the back, on the
 *  side and face down. */
export interface ActionPoses {
  /** Square, `cellW` wide and high. */
  readonly frames: readonly RgbaImage[];
  /** How large each is in its frame, against `ACTION_SCALE` times the scale of
   *  the first pose: 1, or less where it would not have fitted. */
  readonly sizes: readonly number[];
}

/** The scale of the eight against that of the first four. At a half a square
 *  frame shows as much height as a cell of those does, and twice the width: who
 *  lies fits in it. */
export const ACTION_SCALE = 0.5;
/** The first of the eight that is centred by its middle and not by its legs:
 *  who kneels or lies does not stand on them. */
const FIRST_LOW = 11;

/** So much of the cell's height and half width a pose fills at most. */
const FILL = { height: 0.92, half: 0.47 } as const;
/** The line of the feet in a cell, a share of its height from its top. */
export const BASELINE = 0.96;
/** How far up from it what sticks out may reach, a share as well. */
const HIGHEST = 0.95;
/** A drawing that is this many times smaller or larger than the first is not
 *  a figure of the same size drawn carelessly: a crown was not found, or it
 *  crouches. */
const MOST_RESIZED = 1.35;
/** Crown and neck say the same size but for this share. */
const DISAGREE = 0.03;
/** The crown is looked for in a picture of about this height. */
const LOOK_AT = 256;

interface Body {
  /** From the feet to the crown, pixels: what is held above the head does not
   *  count, unless it touches it. */
  readonly tall: number;
  /** From the feet to where the head ends, and by what that was seen: by a
   *  neck, by the shoulders where the head sits on them, or not at all. */
  readonly neck: number;
  readonly seenBy: FoundHead["sure"];
}

function bodyOf(
  cut: Cut,
  w: number,
  r: FigureRun,
  k: number,
  owns: Owns,
): Body {
  const height = r.y1 - r.y0 + 1;
  const own = blankImage(r.x1 - r.x0 + 1, height);
  for (let y = 0; y < own.height; y++) {
    for (let x = 0; x < own.width; x++) {
      const i = (y + r.y0) * w + x + r.x0;
      own.data[(y * own.width + x) * 4 + 3] = owns(i, k) ? cut.alpha[i]! : 0;
    }
  }
  const small = height > LOOK_AT ? scaledImage(own, LOOK_AT / height) : own;
  const head = findHead({
    ...small,
    data: new Uint8ClampedArray(small.data),
  });
  return {
    tall: height * (1 - (head?.layout.crownTop ?? 0)),
    neck: height * (1 - (head?.layout.neck ?? 0)),
    seenBy: head?.sure ?? "guess",
  };
}

/** How many times larger `first` is drawn than `other`. A weapon that touches
 *  the head is taken for its crown, but where the head ends is seen: that
 *  decides where the two disagree, if it was seen in both by the same. */
function largerBy(first: Body, other: Body): number {
  const crowns = first.tall / other.tall;
  const isSame = first.seenBy === other.seenBy && first.seenBy !== "guess";
  const necks = isSame ? first.neck / other.neck : crowns;
  const larger = Math.abs(crowns / necks - 1) > DISAGREE ? necks : crowns;
  return larger < MOST_RESIZED && larger > 1 / MOST_RESIZED ? larger : 1;
}

/** Crops, scales and places the poses, the first four by one factor: the
 *  tallest fills 92 % of the cell's height, the widest half 47 % of its
 *  width, feet on a baseline at 96 % of the height. Each of a lower row gets
 *  the factor that makes its body as tall as that of the first pose, or the
 *  largest at which all of it fits. Those from the ninth on get square frames,
 *  half that common factor, and their lowest pixel on the baseline. With `owner`
 *  (poses whose columns overlap) a frame holds only its own pose's pixels. */
export function alignFrames(
  cut: Cut,
  w: number,
  h: number,
  runs: readonly FigureRun[],
  s: CutSettings,
  owner?: Uint8Array,
): Aligned {
  const owns: Owns =
    owner === undefined ? () => true : (i, k) => owner[i] === k + 1;
  const src = cutImage(cut, w, h);
  const upper = runs.slice(0, 4);
  const anchors = runs.map((r, k) =>
    k < FIRST_LOW ? legAnchor(cut.alpha, w, r, k, owns) : (r.x0 + r.x1 + 1) / 2,
  );
  const figH = Math.max(...upper.map((r) => r.y1 - r.y0 + 1));
  const halves = runs.map(
    (r, i) => Math.max(anchors[i]! - r.x0, r.x1 - anchors[i]!) + 1,
  );
  const scale = Math.min(
    (s.cellH * FILL.height) / figH,
    (s.cellW * FILL.half) / Math.max(...halves.slice(0, 4)),
  );
  const place = (
    r: FigureRun,
    i: number,
    by: number,
    cellH = s.cellH,
  ): RgbaImage => {
    const cell = blankImage(s.cellW, cellH);
    const baseline = Math.round(cellH * BASELINE);
    const bw = r.x1 - r.x0 + 1;
    const bh = r.y1 - r.y0 + 1;
    if (owner !== undefined) {
      showOnly(src, cut, r, i, owns);
    }
    drawScaled(
      src,
      r.x0,
      r.y0,
      bw,
      bh,
      cell,
      s.cellW / 2 - (anchors[i]! - r.x0) * by,
      baseline - bh * by,
      bw * by,
      bh * by,
    );
    return cell;
  };
  const frames = upper.map((r, i) => place(r, i, scale));
  if (runs.length < 8) {
    return { frames, scale };
  }
  const first = bodyOf(cut, w, runs[0]!, 0, owns);
  const bodies = runs.slice(4, 8).map((r, n) => bodyOf(cut, w, r, n + 4, owns));
  // The back stands as the first pose does, with nothing above its head.
  const ofRow = largerBy(first, bodies[0]!);
  /** What of `wanted` drawing `i` can have in a cell so high. */
  const fitting = (wanted: number, i: number, cellH: number): number =>
    Math.min(
      wanted,
      (cellH * HIGHEST) / (runs[i]!.y1 - runs[i]!.y0 + 1),
      (s.cellW * FILL.half) / halves[i]!,
    );
  const lower = runs.slice(4, 8).map((r, n) => {
    const i = n + 4;
    const body = bodies[n]!;
    // The crown may be the weapon's where an arm hides the neck, and where no
    // drawing has one and this is the tallest.
    const isSeen =
      body.seenBy === first.seenBy &&
      (body.seenBy !== "guess" ||
        body.tall <= bodies[0]!.tall * (1 + DISAGREE));
    const wanted = scale * (isSeen ? largerBy(first, body) : ofRow);
    const by = fitting(wanted, i, s.cellH);
    return {
      frame: place(r, i, by),
      size: Math.max(SMALLEST_SIZE, by / wanted),
    };
  });
  const actions = runs.slice(8).map((r, n) => {
    const wanted = scale * ACTION_SCALE;
    const by = fitting(wanted, n + 8, s.cellW);
    return {
      frame: place(r, n + 8, by, s.cellW),
      size: Math.max(SMALLEST_SIZE, by / wanted),
    };
  });
  const rowOf = (row: typeof lower): BottomRow => ({
    frames: row.map(({ frame }) => frame),
    sizes: row.map(({ size }) => size),
  });
  return {
    frames,
    scale,
    bottom: rowOf(lower),
    ...(actions.length > 0 && { actions: rowOf(actions) }),
  };
}

/** The canonical sheet: the cells side by side in one row, left to right. */
export function composeSheet(frames: readonly RgbaImage[]): RgbaImage {
  const first = frames[0];
  if (first === undefined) {
    throw new Error("a sheet needs at least one frame");
  }
  const { width: cw, height: ch } = first;
  const sheet = blankImage(cw * frames.length, ch);
  frames.forEach((f, i) => {
    if (f.width !== cw || f.height !== ch) {
      throw new Error("every frame of a sheet has the same size");
    }
    for (let y = 0; y < ch; y++) {
      const from = y * cw * 4;
      sheet.data.set(
        f.data.subarray(from, from + cw * 4),
        (y * sheet.width + i * cw) * 4,
      );
    }
  });
  return sheet;
}
