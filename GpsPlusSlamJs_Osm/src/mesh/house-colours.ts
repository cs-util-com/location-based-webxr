/**
 * Mapped colours as a house wears them, for a scheme with `houseColours`.
 *
 * A mapper who writes `blue` means a painted or tiled front, not the screen's
 * pure blue, and a `#ff5500` picked in an editor is louder than any clay tile.
 * Colour words become the tone of the paint, brick or stone they stand for;
 * a number keeps its hue and lightness and loses only what is loud in it. A roof
 * whose material is mapped and whose colour is not takes the material's tones.
 *
 * @see house-colours.ts.md
 */

import { labToRgb, rgbToLab } from "./cielab.js";
import { parseOsmColour, type Rgb } from "./feature-colours.js";

/**
 * The tone per colour word: every word that 22 city centres use five times or
 * more, and its near relatives. A map, not an object: tag values are free text.
 *
 * `darkgrey` is darker than `grey` here, as mappers mean it; in CSS it is not.
 */
const HOUSE_COLOUR_WORDS: ReadonlyMap<string, Rgb> = new Map(
  Object.entries({
    white: 0xe9e5dc,
    ivory: 0xe8e0cb,
    cream: 0xe8dec4,
    lightyellow: 0xe6dbb8,
    beige: 0xd9ccb0,
    bisque: 0xe0cbae,
    sand: 0xcfb98f,
    yellow: 0xdabf7e,
    gold: 0xbf9f58,
    tan: 0xc2a582,
    burlywood: 0xc9ad83,
    peru: 0xb08058,
    orange: 0xc98c60,
    salmon: 0xcd9b86,
    lightcoral: 0xc58f80,
    pink: 0xd9b8ac,
    fuchsia: 0xae8296,
    purple: 0x84708a,
    red: 0xa3574a,
    brick: 0x9a5c4b,
    firebrick: 0x8f4d40,
    darkred: 0x7d4239,
    maroon: 0x74463d,
    copper: 0x9a6b4e,
    brown: 0x7f604b,
    lightbrown: 0xa88b6e,
    darkbrown: 0x5b473c,
    black: 0x444342,
    darkgrey: 0x6d6c6a,
    grey: 0x95928d,
    silver: 0xb7b9b9,
    lightgrey: 0xc6c3bd,
    green: 0x7f9177,
    olive: 0x86845f,
    darkgreen: 0x5a6b5b,
    lightgreen: 0xa9b999,
    palegreen: 0xb3c1a4,
    mediumaquamarine: 0x86a99b,
    aqua: 0x8fafaf,
    cyan: 0x8fafaf,
    blue: 0x6c859b,
    lightblue: 0xa9bac4,
    skyblue: 0x9cb3c2,
    lightskyblue: 0x9cb3c2,
  }),
);

/** Up to this CIE chroma a mapped colour stays as it is: most plaster and stone. */
const CALM_CHROMA = 20;
/** The most chroma a loud colour can keep above `CALM_CHROMA`. */
const LOUD_CHROMA_SPAN = 25;

/**
 * `tone` with its chroma bent towards `CALM_CHROMA` + `LOUD_CHROMA_SPAN`, which
 * no colour passes, so of two colours the louder one stays the louder. Hue and
 * lightness stay; a colour at or under `CALM_CHROMA` is returned untouched.
 */
export function calmed(tone: Rgb): Rgb {
  const lab = rgbToLab(tone);
  const chroma = Math.hypot(lab.a, lab.b);
  const over = chroma - CALM_CHROMA;
  if (!(over > 0)) return tone;
  const kept = CALM_CHROMA + over / (1 + over / LOUD_CHROMA_SPAN);
  const scale = kept / chroma;
  return labToRgb({ l: lab.l, a: lab.a * scale, b: lab.b * scale });
}

/** A colour word as the table spells it: `Light_Gray` is `lightgrey`. */
const wordOf = (raw: string): string =>
  raw
    .toLowerCase()
    .replaceAll(/[\s_-]/g, "")
    .replace("gray", "grey");

/**
 * A `building:colour` or `roof:colour` value as a house colour, `undefined` when
 * it is absent or not readable.
 */
export function houseColour(raw: string | undefined): Rgb | undefined {
  if (raw === undefined) return undefined;
  const word = HOUSE_COLOUR_WORDS.get(wordOf(raw));
  if (word !== undefined) return word;
  const mapped = parseOsmColour(raw);
  return mapped === undefined ? undefined : calmed(mapped);
}

const CLAY = [0x8c6152, 0x7c5a4e, 0x96705f, 0x86604f];
const SLATE = [0x5c5a5c, 0x54575b, 0x64656a];
const METAL = [0xa2a7aa, 0x969b9e];
const MINERAL = [0x97938c, 0x8a8782];
const BITUMEN = [0x6f6d6a, 0x7a7772];
const GREEN = [0x7d8a5e, 0x87925f];

/**
 * Roof tones per `roof:material`. Copper is the pale green of an old roof: new
 * copper is brown, but the mapped ones are churches and theatres.
 */
const ROOF_MATERIAL_TONES: ReadonlyMap<string, readonly Rgb[]> = new Map(
  Object.entries({
    roof_tiles: CLAY,
    tile: CLAY,
    tiles: CLAY,
    brick: CLAY,
    slate: SLATE,
    copper: [0x86a896, 0x7c9f8e],
    metal: METAL,
    stainless_steel: METAL,
    tin: METAL,
    zinc: METAL,
    zink: METAL,
    lead: METAL,
    glass: [0x8fa3ae, 0x9aaeb8],
    concrete: MINERAL,
    cement: MINERAL,
    gravel: MINERAL,
    tar_paper: BITUMEN,
    asphalt: BITUMEN,
    grass: GREEN,
    plants: GREEN,
    wood: [0x8a7058, 0x7d6650],
    thatch: [0x9c8a64, 0x8f7e5c],
  }),
);

/** Roofs built of what the walls are built of. */
const WALL_MATERIALS: ReadonlySet<string> = new Set([
  "stone",
  "limestone",
  "sandstone",
  "granite",
  "marble",
]);

/**
 * The tones a roof of this `roof:material` takes, its wall's one for stone;
 * `undefined` for a material that is absent or not in the table.
 */
export function roofMaterialTones(
  raw: string | undefined,
  wall: Rgb,
): readonly Rgb[] | undefined {
  const material = raw?.trim().toLowerCase() ?? "";
  if (WALL_MATERIALS.has(material)) return [wall];
  return ROOF_MATERIAL_TONES.get(material);
}

/** Every tone a colour word can give, for the palette checks. */
export const houseColourWords = (): ReadonlyMap<string, Rgb> =>
  HOUSE_COLOUR_WORDS;
