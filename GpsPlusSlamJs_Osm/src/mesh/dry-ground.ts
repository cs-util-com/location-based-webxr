/**
 * The ground of dry country: what a colour scheme paints as lawn and green
 * open land becomes sand, gravel and dry grass, as far as the climate is dry.
 *
 * ONLY GREEN IS TOUCHED, and only its hue and strength. A scheme's own
 * lightness stays, so the same rule holds for a day look, an evening look and
 * a muted one, and a brown or grey ground is already what it should be.
 *
 * @see dry-ground.ts.md
 */

import { drynessAt } from "../region/climate.js";
import { labToRgb, rgbToLab } from "./cielab.js";
import type { Rgb } from "./feature-colours.js";
import type { Bbox } from "../spatial/clip.js";
import type { GroundClass, GroundTintLook } from "./ground-tint.js";

/** What green ground turns into: a hue in Lab, and how much colour stays. */
interface DryTone {
  readonly hueDeg: number;
  readonly chroma: number;
  readonly lighter: number;
}

/** Bare sand and gravel: a warm beige. */
const SAND: DryTone = { hueDeg: 76, chroma: 0.58, lighter: 2 };
/** Grass that has dried on its stem: straw. */
const STRAW: DryTone = { hueDeg: 85, chroma: 0.78, lighter: 3 };
/** Low grey-green bushes with bare soil between them. */
const SAGE: DryTone = { hueDeg: 92, chroma: 0.55, lighter: 4 };

/** From this much green on (Lab a) a colour counts as green altogether. */
const GREEN_A = 10;

/**
 * How far each class dries in a full desert. What people water keeps most of
 * its green: a park, a golf course or a lawn the map names, a pitch. What is
 * left to the sky does not. A class that is missing stays as it is.
 */
const DRIES: ReadonlyMap<GroundClass, readonly [DryTone, number]> = new Map<
  GroundClass,
  readonly [DryTone, number]
>([
  ["residential", [SAND, 1]],
  ["institutional", [SAND, 1]],
  ["meadow", [STRAW, 1]],
  ["scrub", [SAGE, 1]],
  ["wood", [SAGE, 0.5]],
  ["cemetery", [STRAW, 0.6]],
  ["orchard", [SAGE, 0.4]],
  ["allotments", [STRAW, 0.4]],
  ["grass", [STRAW, 0.25]],
  ["park", [STRAW, 0.15]],
]);

function dried(rgb: Rgb, tone: DryTone, share: number): Rgb {
  const { l, a, b } = rgbToLab(rgb);
  const t = share * Math.min(1, Math.max(0, -a / GREEN_A));
  // THE SAME NUMBER, not one that went to Lab and back.
  if (t === 0) return rgb;
  const chroma = Math.hypot(a, b) * tone.chroma;
  const hue = (tone.hueDeg * Math.PI) / 180;
  const to = (from: number, target: number): number =>
    from + (target - from) * t;
  return labToRgb({
    l: to(l, Math.min(100, l + tone.lighter)),
    a: to(a, chroma * Math.cos(hue)),
    b: to(b, chroma * Math.sin(hue)),
  });
}

const checked = (dryness: number): number => {
  if (!(dryness >= 0 && dryness <= 1)) {
    throw new RangeError(`dryness ${dryness} is not in 0..1`);
  }
  return dryness;
};

/** The ground no land use covers, `dryness` (0..1) dry. Else RangeError. */
export function dryNeutral(ground: Rgb, dryness: number): Rgb {
  return dried(ground, SAND, checked(dryness));
}

/**
 * The ground colours of a scheme, `dryness` (0..1) dry; at 0 the look itself.
 * RangeError outside.
 */
export function dryGroundLook(
  look: GroundTintLook,
  dryness: number,
): GroundTintLook {
  if (checked(dryness) === 0) return look;
  const landUse = new Map(look.landUse);
  for (const [cls, [tone, share]] of DRIES) {
    const rgb = landUse.get(cls);
    if (rgb !== undefined) landUse.set(cls, dried(rgb, tone, share * dryness));
  }
  const all = (tones: readonly Rgb[], tone: DryTone, share: number): Rgb[] =>
    tones.map((rgb) => dried(rgb, tone, share * dryness));
  return {
    ground: dryNeutral(look.ground, dryness),
    landUse,
    // FIELDS STAY HALF GREEN: what is ploughed in a desert is watered.
    fieldTones: all(look.fieldTones, STRAW, 0.5),
    meadowTones: all(look.meadowTones, STRAW, 1),
    fieldBoundary: dried(look.fieldBoundary, STRAW, dryness),
  };
}

/** How dry the middle of a window is, 0..1. */
export function drynessOfWindow(window: Bbox): number {
  return drynessAt({
    lat: (window.south + window.north) / 2,
    lng: (window.west + window.east) / 2,
  });
}
