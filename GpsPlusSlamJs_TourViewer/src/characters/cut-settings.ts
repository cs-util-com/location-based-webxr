/**
 * Every number the character-sheet cut reads, in one settings object, so a
 * retune (or an author's "Adjust the cut" slider) never touches the
 * algorithm. `cutSettingsOf` is the boundary check: anything a page or a
 * Worker message hands in is read through it.
 *
 * @see cut-settings.ts.md
 */

import {
  BACKGROUND_RANGES,
  BACKGROUND_SETTINGS,
  type BackgroundSettings,
} from "gps-plus-slam-app-framework/utils/cut-background";

export interface CutSettings extends BackgroundSettings {
  /** An empty column run narrower than this share of the width does not
   *  split two figures. */
  readonly minGapFrac: number;
  /** A column group with less than this share of the biggest group's
   *  pixels is a speck, not a pose. */
  readonly specFrac: number;
  /** A separate piece with less than this share of the largest piece's
   *  pixels is loose (a spark, a detached flame): it belongs to the nearest
   *  pose and is never counted as one. */
  readonly looseFrac: number;
  /** A shape or a column group with less than this share of one figure's
   *  pixels is no pose, but a part of one or a drawing beside them. */
  readonly poseFrac: number;
  /** How far from a pose a loose piece still belongs to it, as a share of
   *  the tallest pose's height. */
  readonly looseReach: number;
  /** Drawings above drawings are two rows when the space between them varies
   *  by at least this share of a drawing's height (its middle half, over the
   *  columns); more even than that it is a belt that was cut away. */
  readonly rowSpread: number;
  /** One cell of the canonical sheet, in pixels. */
  readonly cellW: number;
  readonly cellH: number;
  /** Top share of the figure height taken from a talking frame by the
   *  steady body. */
  readonly headBand: number;
  /** The head band's feather, as a share of the figure height. */
  readonly featherFrac: number;
  /** A pixel differs when a channel differs by more than this. */
  readonly diffThr: number;
  /** A body difference above this share means the body moves while
   *  talking. */
  readonly jitterWarn: number;
  /** A head difference below this share means the mouth hardly moves. */
  readonly mouthMin: number;
  /** The shift search, in half-resolution pixels. */
  readonly maxShift: number;
  /** Pictures with more pixels are refused before they are decoded. */
  readonly maxPixels: number;
}

export const CUT_SETTINGS: CutSettings = {
  ...BACKGROUND_SETTINGS,
  minGapFrac: 0.004,
  specFrac: 0.02,
  looseFrac: 0.15,
  poseFrac: 0.7,
  looseReach: 0.15,
  rowSpread: 0.08,
  cellW: 512,
  cellH: 1024,
  headBand: 0.3,
  featherFrac: 0.05,
  diffThr: 48,
  // Real pictures: a flat style 1.9-3.2 %, a painted one 6.9-18 %.
  jitterWarn: 0.05,
  mouthMin: 0.0015,
  maxShift: 3,
  // The tour's own cap for a picture a phone decodes (4096 x 4096). Measured
  // on a desktop: the cut takes about 2 s and 80 MiB beside the picture
  // at 16 MP, 6.6 s and 170 MiB at 40 MP, and a phone is 4-6 times slower;
  // a 12 MP phone photo passes, a 24 MP camera photo does not.
  maxPixels: 4096 * 4096,
};

/** The settings "Adjust the cut" offers. */
export type CutChoice = Pick<
  CutSettings,
  "whiteTol" | "shadowOn" | "shadowFloor" | "islandMin" | "edgeSoft"
>;
export type CutSliderKey = Exclude<keyof CutChoice, "shadowOn">;

export const CUT_CHOICE_DEFAULTS: CutChoice = {
  whiteTol: CUT_SETTINGS.whiteTol,
  shadowOn: CUT_SETTINGS.shadowOn,
  shadowFloor: CUT_SETTINGS.shadowFloor,
  islandMin: CUT_SETTINGS.islandMin,
  edgeSoft: CUT_SETTINGS.edgeSoft,
};

/** Each slider's range and step, as the page's inputs carry them. */
export const CUT_SLIDERS: Readonly<
  Record<CutSliderKey, { min: number; max: number; step: number }>
> = {
  whiteTol: { min: 8, max: 80, step: 1 },
  shadowFloor: { min: 150, max: 230, step: 1 },
  islandMin: { min: 0, max: 500, step: 4 },
  edgeSoft: { min: 32, max: 160, step: 4 },
};

/** The full settings for a choice. */
export function cutSettingsFor(choice: CutChoice): CutSettings {
  return { ...CUT_SETTINGS, ...choice };
}

/** The range each setting is clamped to; a value outside it, or one that is
 *  no finite number, takes the default. */
type NumberKey = {
  [K in keyof CutSettings]: CutSettings[K] extends number ? K : never;
}[keyof CutSettings];

const RANGES: Readonly<Record<NumberKey, readonly [number, number]>> = {
  ...BACKGROUND_RANGES,
  minGapFrac: [0, 0.2],
  specFrac: [0, 1],
  looseFrac: [0, 1],
  poseFrac: [0, 1],
  looseReach: [0, 1],
  rowSpread: [0, 1],
  cellW: [16, 4096],
  cellH: [16, 4096],
  headBand: [0.05, 0.9],
  featherFrac: [0, 0.5],
  diffThr: [0, 255],
  jitterWarn: [0, 1],
  mouthMin: [0, 1],
  maxShift: [0, 16],
  maxPixels: [1, 1e9],
};

/** `input` read as settings: every key of `CUT_SETTINGS`, taken from
 *  `input` where it has the default's type (a number also finite and inside
 *  its range), else the default. Unknown keys are dropped. Never throws. */
export function cutSettingsOf(input: unknown): CutSettings {
  const given =
    typeof input === "object" && input !== null
      ? (input as Partial<Record<string, unknown>>)
      : {};
  const out: Record<string, number | boolean> = {};
  for (const key of Object.keys(CUT_SETTINGS) as (keyof CutSettings)[]) {
    const value = given[key];
    const fallback = CUT_SETTINGS[key];
    if (typeof fallback === "boolean") {
      out[key] = typeof value === "boolean" ? value : fallback;
      continue;
    }
    const [lo, hi] = RANGES[key as NumberKey];
    out[key] =
      typeof value === "number" &&
      Number.isFinite(value) &&
      value >= lo &&
      value <= hi
        ? value
        : fallback;
  }
  return out as unknown as CutSettings;
}
