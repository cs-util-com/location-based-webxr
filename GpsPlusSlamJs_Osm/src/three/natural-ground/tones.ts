/**
 * The colours of natural ground per byte of the class raster, for a land as
 * dry as it is: one list for the far picture and for the surface near by, so
 * that the two are one ground.
 *
 * @see tones.ts.md
 */
import type { Rgb } from "../../mesh/feature-colours.js";
import { GROUND_KINDS } from "./kinds/index.js";
import { GROUND_BYTES } from "./kind.js";

/** What of the climate the ground shows. */
export interface GroundClimate {
  /** 0 a land that is green all year, 1 a desert. */
  readonly dryness: number;
  /** Above it grass gets thin and stone begins, metres over the sea. */
  readonly treeLineM: number;
}

/** Dead grass, and the soil that shows between it in a desert. */
const STRAW: Rgb = 0xc2ae7a;
const DESERT: Rgb = 0xc9ab80;

const channels = (rgb: Rgb) => [rgb >> 16, (rgb >> 8) & 255, rgb & 255];

function mixed(a: Rgb, b: Rgb, t: number): Rgb {
  const other = channels(b);
  return channels(a).reduce(
    (sum, c, i) => (sum << 8) | Math.round(c + (other[i]! - c) * t),
    0,
  );
}

/** A colour that is `green` to this share in a land this dry. */
function dried(rgb: Rgb, green: number, dryness: number): Rgb {
  const straw = mixed(rgb, STRAW, Math.min(1, dryness * 1.25) * green * 0.85);
  return mixed(straw, DESERT, Math.max(0, dryness - 0.6) * 1.6 * green);
}

/** The number of the kind that draws a byte, or -1: water, drawn as painted. */
export function groundKindOf(byte: number): number {
  return GROUND_KINDS.findIndex((kind) => kind.tones.has(byte));
}

/**
 * The palette of the natural ground, one sRGB colour a byte. What a kind does
 * not colour keeps `scheme`'s colour.
 */
export function naturalGroundPalette(
  scheme: readonly Rgb[],
  climate: GroundClimate,
): Rgb[] {
  return Array.from({ length: GROUND_BYTES }, (_, byte) => {
    const kind = GROUND_KINDS[groundKindOf(byte)];
    const own = kind?.tones.get(byte);
    if (kind === undefined || own === undefined || own === null) {
      return scheme[byte] ?? scheme[0] ?? 0;
    }
    return dried(own, kind.green, climate.dryness);
  });
}

/** About 3900 m in the tropics, 700 m at 60 degrees, the sea in the far north. */
export function treeLineAt(lat: number): number {
  return Math.max(0, 3900 - Math.max(0, Math.abs(lat) - 30) * 107);
}
