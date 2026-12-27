/**
 * Test-only: draws four figures that are apart as shapes but not by any
 * empty column: each holds a torch up to its right and a handle out to its
 * lower left, so the torch of one stands above the handle of the next.
 * Loose sparks fly round each torch, and every shape has a soft glow. The
 * truth is the figure each pixel belongs to.
 */

import { blankImage, type RgbaImage } from "../rgba-image.js";

export interface CrowdedSpec {
  readonly width?: number;
  readonly height?: number;
  /** Columns the torch and the next figure's handle share; negative leaves
   *  that many empty columns between them. */
  readonly overlap?: number;
  /** Alpha at the shapes' edge of a glow that fades over 6 px; 0 for none. */
  readonly glow?: number;
  readonly sparks?: boolean;
  /** Draw on an opaque white background instead of real transparency. */
  readonly flat?: boolean;
  /** Joins figures 1 and 2 by a bar of this many rows; 0 for none. */
  readonly bridge?: number;
  /** The bridge's alpha. */
  readonly bridgeAlpha?: number;
  /** Cuts each figure at the waist by this many empty rows. */
  readonly waistGap?: number;
  /** Cuts each torch apart below its flame by this many empty rows. */
  readonly flameGap?: number;
  /** How many figures are drawn (4). */
  readonly count?: number;
}

export interface CrowdedSheet {
  readonly image: RgbaImage;
  /** 0 for background, 1-4 for the figure a solid pixel belongs to. */
  readonly owner: Uint8Array;
  readonly feet: number;
  /** One solid pixel of each spark: [figure 1-4, index]. */
  readonly sparks: readonly (readonly [number, number])[];
}

type Box = readonly [number, number, number, number];

/** Each figure's red channel, so a frame shows whose pixels it holds. */
export const FIGURE_RED = [40, 90, 140, 190] as const;

export function crowdedSheet(spec: CrowdedSpec = {}): CrowdedSheet {
  const w = spec.width ?? 800;
  const h = spec.height ?? 420;
  const overlap = spec.overlap ?? 8;
  const count = spec.count ?? 4;
  const waist = spec.waistGap ?? 0;
  const image = blankImage(w, h);
  const owner = new Uint8Array(w * h);
  const sparks: [number, number][] = [];
  // Half the overlap sticks out at each end of the row.
  const margin = Math.max(0, overlap) + 2;
  const pitch = Math.floor((w - 2 * margin) / count);
  const feet = h - 30;
  const u = Math.min(pitch, h) / 200; // the figure's unit
  const fill = (k: number, [x0, y0, x1, y1]: Box): number => {
    for (let y = Math.round(y0); y <= Math.round(y1); y++) {
      for (let x = Math.round(x0); x <= Math.round(x1); x++) {
        owner[y * w + x] = k;
      }
    }
    return Math.round(y0) * w + Math.round(x0);
  };
  for (let k = 1; k <= count; k++) {
    const cx = margin + Math.round((k - 0.5) * pitch);
    const reach = (pitch + overlap) / 2;
    const top = feet - 280 * u;
    const mid = feet - 150 * u;
    fill(k, [cx - 18 * u, top, cx + 18 * u, top + 50 * u]);
    fill(k, [cx - 34 * u, top + 48 * u, cx + 34 * u, mid]);
    fill(k, [cx - 34 * u, mid + 1 + waist, cx - 8 * u, feet]);
    fill(k, [cx + 8 * u, mid + 1 + waist, cx + 34 * u, feet]);
    fill(k, [cx - 34 * u, mid + 1 + waist, cx + 34 * u, mid + 30 * u]);
    // The torch arm and the torch, up at the right.
    fill(k, [cx + 30 * u, top + 90 * u, cx + reach - 1, top + 104 * u]);
    fill(k, [cx + reach - 12 * u, top + 40 * u, cx + reach - 1, top + 104 * u]);
    if ((spec.flameGap ?? 0) > 0) {
      const y = top + 64 * u;
      const x0 = cx + reach - 14 * u;
      fill(0, [x0, y, cx + reach - 1, y + spec.flameGap! - 1]);
    }
    // The handle, down at the left.
    fill(k, [
      cx - reach,
      mid + 12 * u + waist,
      cx - 30 * u,
      mid + 22 * u + waist,
    ]);
    if (spec.sparks !== false) {
      const s = Math.max(2, Math.round(3 * u));
      for (const [dx, dy] of [
        [-20, 24],
        [-8, 14],
        [-4, 6],
      ] as const) {
        const x = cx + reach - 1 + dx * u - s;
        const y = top + dy * u;
        sparks.push([k, fill(k, [x, y, x + s, y + s])]);
      }
    }
  }
  if ((spec.bridge ?? 0) > 0) {
    const y = Math.round(feet - 60 * u);
    fill(9, [
      margin + pitch / 2 + 33 * u,
      y,
      margin + 1.5 * pitch - 33 * u,
      y + spec.bridge! - 1,
    ]);
  }
  paint(image, owner, spec);
  return { image, owner, feet, sparks };
}

function paint(image: RgbaImage, owner: Uint8Array, spec: CrowdedSpec): void {
  const { width: w, data: d } = image;
  const glow = spec.glow ?? 0;
  for (let i = 0; i < owner.length; i++) {
    const k = owner[i]!;
    let a = 0;
    if (k === 9) {
      a = spec.bridgeAlpha ?? 255;
    } else if (k > 0) {
      a = 255;
    } else if (glow > 0) {
      a = glowAt(owner, i, w, glow);
    }
    const red = k === 9 || k === 0 ? 10 : FIGURE_RED[k - 1]!;
    const over = spec.flat === true ? a / 255 : 1;
    const under = spec.flat === true ? 255 * (1 - over) : 0;
    d[i * 4] = red * over + under;
    d[i * 4 + 1] = 60 * over + under;
    d[i * 4 + 2] = 20 * over + under;
    d[i * 4 + 3] = spec.flat === true ? 255 : a;
  }
}

/** The glow's alpha at a background pixel: fades over 6 px in rows and
 *  columns from the nearest solid pixel. */
function glowAt(owner: Uint8Array, i: number, w: number, glow: number): number {
  for (let r = 1; r <= 6; r++) {
    for (const j of [i - r, i + r, i - r * w, i + r * w]) {
      const o = owner[j] ?? 0;
      if (o > 0 && o < 9) {
        return Math.round((glow * (7 - r)) / 6);
      }
    }
  }
  return 0;
}
