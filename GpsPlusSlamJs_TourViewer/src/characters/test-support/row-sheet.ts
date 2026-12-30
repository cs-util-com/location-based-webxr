/**
 * Test-only: draws the sheet of two rows an image AI is asked for: the four
 * poses above, and below them the figure from behind, stepping, with its staff raised, and hurt. The build, the space
 * between the rows and what sticks out are parameters, and so is a belt that
 * was cut away with the background. The truth is the drawing each pixel
 * belongs to.
 */

import { blankImage, type RgbaImage } from "../rgba-image.js";

export interface RowSheetSpec {
  readonly width?: number;
  readonly height?: number;
  /** 1 or 2 (2). */
  readonly rows?: 1 | 2;
  /** Empty rows between the feet above and the crowns below, as a share of
   *  the figure's height (0.08). */
  readonly rowGap?: number;
  /** The figure's height as a share of the picture's; the largest that fits
   *  with `rowGap` unless given. */
  readonly figureShare?: number;
  /** The head's height as a share of the figure's (0.22), and its width as a
   *  share of that (0.9). */
  readonly headPart?: number;
  readonly headWide?: number;
  /** Straight down to the ground instead of two legs. */
  readonly isRobed?: boolean;
  /** A flat hat over the whole width of the head. */
  readonly hasFlatHat?: boolean;
  /** Rows without a belt, as a share of the figure's height; 0 for none. */
  readonly belt?: number;
  /** The belt's upper edge, as a share of the figure's height; at the waist
   *  unless given. */
  readonly beltAt?: number;
  /** How much lower the belt's lower edge is at the left end than at the
   *  right one, as a share of the figure's height (0); and how much higher
   *  the belt of each drawing is than that of the one before it (0). */
  readonly beltTaper?: number;
  readonly beltGrows?: number;
  /** The drawings (1-8) that lost their belt; all unless given. */
  readonly beltless?: readonly number[];
  /** White shorts that went with the background, as a share of the figure's
   *  height: two legs apart are left under them, and the hands hang down
   *  beside the shorts, over the outer third of each leg. */
  readonly shorts?: number;
  /** Where the hip is between the shoulders and the feet (0.5). */
  readonly hipAt?: number;
  /** The staff in the hand towards the left edge (true). */
  readonly hasStaff?: boolean;
  /** How far the raised staff reaches over the crown, as a share of the
   *  figure's height (0.2). */
  readonly raisedBy?: number;
  /** The staff of the back stays where it is in drawing 1: in the wrong
   *  hand. */
  readonly isBackUnmirrored?: boolean;
  /** Drawings (1-8) that are not there. */
  readonly without?: readonly number[];
  /** The size of the lower row's drawings against the upper one's (1). */
  readonly lowerSize?: number;
  /** The size of the drawing with the raised staff against the others of its
   *  row (1). Its feet stand on their line. */
  readonly raisedSize?: number;
  /** An opaque flat colour behind them instead of transparency. */
  readonly background?: readonly [number, number, number];
}

export interface RowSheet {
  readonly image: RgbaImage;
  /** 0 for background, 1-8 for the drawing a pixel belongs to. */
  readonly owner: Uint8Array;
  /** The figure's height in the upper row, pixels. */
  readonly tall: number;
}

/** Each drawing's red channel, so a frame shows whose pixels it holds. */
export const DRAWING_RED = [20, 45, 70, 95, 120, 145, 170, 195] as const;

export type Shape = (x: number, y: number) => boolean;
export const box =
  (x0: number, y0: number, x1: number, y1: number): Shape =>
  (x, y) =>
    x >= x0 && x <= x1 && y >= y0 && y <= y1;
const oval =
  (cx: number, cy: number, rx: number, ry: number): Shape =>
  (x, y) =>
    ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;

/** Drawing `n` in parts of the figure's height: x from its middle, y down
 *  from its crown to 1 at the feet. */
export function shapesOf(n: number, spec: RowSheetSpec): Shape[] {
  const head = spec.headPart ?? 0.22;
  const half = (head * (spec.headWide ?? 0.9)) / 2;
  const lean = n === 8 ? -0.05 : 0;
  const shoulder = head + 0.04;
  const hip = shoulder + (1 - shoulder) * (spec.hipAt ?? 0.5);
  const mirror = n === 5 && spec.isBackUnmirrored !== true ? -1 : 1;
  const shorts = spec.shorts ?? 0;
  const [inner, hands] =
    shorts > 0 ? [0.087, hip + shorts - 0.015] : [0.11, hip + 0.02];
  const shapes: Shape[] = [
    oval(lean, head / 2, half, head / 2),
    box(lean - 0.035, head - 0.02, lean + 0.035, shoulder + 0.01),
    box(lean - 0.12, shoulder, lean + 0.12, shorts > 0 ? hip : hip + 0.03),
    // The arms hang down beside the body, past the belt.
    box(lean + inner, shoulder, lean + 0.16, hands),
    box(lean - 0.16, shoulder, lean - inner, hands),
  ];
  if (spec.hasFlatHat === true) {
    shapes.push(box(lean - half, 0, lean + half, head / 2));
  }
  if (spec.isRobed === true) shapes.push(box(-0.14, hip, 0.14, 1));
  else if (n === 6) {
    shapes.push(
      (x, y) => y >= hip && y <= 1 && Math.abs(x - (y - hip) * 0.3) < 0.045,
      (x, y) => y >= hip && y <= 1 && Math.abs(x + (y - hip) * 0.3) < 0.045,
    );
  } else {
    const top = hip + shorts;
    shapes.push(box(-0.12, top, -0.02, 1), box(0.02, top, 0.12, 1));
  }
  if (n === 4) shapes.push(box(0.1, shoulder + 0.04, 0.3, shoulder + 0.09));
  if (spec.hasStaff !== false) {
    if (n === 7) {
      const up = -(spec.raisedBy ?? 0.2);
      shapes.push(
        box(-0.24, head * 0.4, -0.2, shoulder + 0.05),
        box(-0.24, shoulder, -0.11, shoulder + 0.05),
        box(-0.23, up, -0.205, head),
        box(-0.27, up, -0.165, up + 0.07),
      );
    } else {
      shapes.push(
        (x, y) => box(-0.24, 0.5, -0.11, 0.54)(mirror * x, y),
        (x, y) => box(-0.23, 0.12, -0.205, 0.95)(mirror * x, y),
        (x, y) => box(-0.27, 0.12, -0.165, 0.19)(mirror * x, y),
      );
    }
  }
  return shapes;
}

export function rowSheet(spec: RowSheetSpec = {}): RowSheet {
  const w = spec.width ?? 960;
  const h = spec.height ?? 640;
  const rows = spec.rows ?? 2;
  const gap = spec.rowGap ?? 0.08;
  const lower = spec.lowerSize ?? 1;
  const margin = Math.round(0.02 * h);
  const fits = (h - 2 * margin) / (rows === 1 ? 1 : 1 + lower + gap);
  // Four of 0.6 of its height side by side are the most that a row holds.
  const wide = w / 4 / 0.6;
  const tall =
    spec.figureShare === undefined
      ? Math.min(fits, wide)
      : spec.figureShare * h;
  const owner = new Uint8Array(w * h);
  const belt = spec.belt ?? 0;
  const loose = spec.beltless ?? [1, 2, 3, 4, 5, 6, 7, 8];
  const waist =
    spec.beltAt ?? ((spec.headPart ?? 0.22) + 0.04) * 0.5 + 0.48 - belt / 2;
  for (let n = 1; n <= 4 * rows; n++) {
    if (spec.without?.includes(n)) continue;
    const rowSize = n > 4 ? tall * lower : tall;
    const size = n === 7 ? rowSize * (spec.raisedSize ?? 1) : rowSize;
    const cx = ((((n - 1) % 4) + 0.5) * w) / 4;
    const crown = margin + (n > 4 ? tall * (1 + gap) : 0) + rowSize - size;
    const shapes = shapesOf(n, spec);
    const strip = belt + ((n - 1) % 4) * (spec.beltGrows ?? 0);
    const taper = (spec.beltTaper ?? 0) / 0.3;
    const isCut = belt > 0 && loose.includes(n);
    const [y0, y1] = [crown - 0.6 * size, crown + size];
    for (let y = Math.max(0, Math.ceil(y0)); y <= Math.min(h - 1, y1); y++) {
      const v = (y - crown) / size;
      for (
        let x = Math.max(0, Math.ceil(cx - 0.5 * size));
        x <= Math.min(w - 1, cx + 0.5 * size);
        x++
      ) {
        const u = (x - cx) / size;
        // The belt goes round the body and the arms, not the staff.
        if (
          isCut &&
          Math.abs(u) < 0.17 &&
          v > waist &&
          v < waist + strip + taper * (0.15 - u)
        ) {
          continue;
        }
        if (shapes.some((has) => has(u, v))) owner[y * w + x] = n;
      }
    }
  }
  const image = blankImage(w, h);
  for (let i = 0; i < owner.length; i++) {
    const n = owner[i]!;
    const [r, g, b] =
      n > 0 ? [DRAWING_RED[n - 1]!, 60, 20] : (spec.background ?? [0, 0, 0]);
    const a = n > 0 || spec.background !== undefined ? 255 : 0;
    image.data.set([r, g, b, a], i * 4);
  }
  return { image, owner, tall };
}
