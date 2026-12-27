/**
 * What is behind the figure in a picture, read from the picture's edge, and
 * the picture without it. Works on plain pixels.
 *
 * Sidecar: `picture-background.ts.md`.
 */

import { lowerMedian } from "gps-plus-slam-app-framework/utils/median";
import { CUT_SETTINGS } from "../characters/cut-settings";
import { cutBackground } from "../characters/sheet-cut";
import type { Pixels } from "./figure-picture";

/** `none`: the figure is cut out. `plain`: one even colour, which can be taken
 *  away. `busy`: anything else. */
export type Behind = "none" | "plain" | "busy";

type Colour = readonly [number, number, number];

const SOLID = 127;
/** Nobody sees a pixel below this. */
const SEEN = CUT_SETTINGS.alphaThr;
/** Less of the edge than this is a hand or a hat that touches it. */
const COVERED = 0.6;
/** So much of the edge has one colour, but for so many steps of a channel. */
const ALIKE = { part: 0.9, steps: 28 } as const;

/** Where the pixels of the edge begin in `data`, without the lower one: many
 *  figures stand on it or are cut off by it. */
function edgeOf({ width, height }: Pixels): number[] {
  const all = Array.from({ length: width }, (_, x) => x * 4);
  for (let y = 1; y < height; y++) {
    all.push(y * width * 4, (y * width + width - 1) * 4);
  }
  return all;
}

/** The colour behind the figure, where that is one. */
function look(picture: Pixels): { is: Behind; colour?: Colour } {
  const { data } = picture;
  const edge = edgeOf(picture);
  const solid = edge.filter((o) => data[o + 3]! > SOLID);
  if (solid.length < COVERED * edge.length) return { is: "none" };
  const channel = (c: number): number =>
    lowerMedian(solid.map((o) => data[o + c]!));
  const colour: Colour = [channel(0), channel(1), channel(2)];
  const isLike = (o: number): boolean =>
    colour.every((value, c) => Math.abs(data[o + c]! - value) <= ALIKE.steps);
  const alike = solid.filter(isLike).length;
  return alike > ALIKE.part * solid.length
    ? { is: "plain", colour }
    : { is: "busy" };
}

export const behindOf = (picture: Pixels): Behind => look(picture).is;

/** `picture` with `colour` wherever nobody sees anything in it. */
function filled({ data }: Pixels, colour: Colour): Uint8ClampedArray {
  const all = new Uint8ClampedArray(data);
  for (let o = 0; o < all.length; o += 4) {
    if (all[o + 3]! < SEEN) all.set(colour, o);
  }
  return all;
}

/** `picture` without the even colour behind the figure; the same colour
 *  inside the figure stays, and so does what of the figure is see-through.
 *  Throws, with words to show, where there is no such
 *  colour or no figure is left. */
export function withoutBehind(picture: Pixels): Pixels {
  const { is, colour } = look(picture);
  if (is !== "plain" || colour === undefined) {
    throw new Error("There is no even colour behind the figure.");
  }
  const { shadowFloor, shadowSpread } = CUT_SETTINGS;
  // A soft shadow on the ground is light and grey like the ground itself. On
  // any other colour that would be a white coat.
  const isLightGrey =
    Math.min(...colour) >= shadowFloor &&
    Math.max(...colour) - Math.min(...colour) <= shadowSpread;
  const { width, height } = picture;
  const { alpha, rgb } = cutBackground(
    // From a corner that is gone already the wall is taken away too.
    { width, height, data: filled(picture, colour) },
    { ...CUT_SETTINGS, shadowOn: isLightGrey },
    colour,
  );
  const data = new Uint8ClampedArray(rgb);
  alpha.forEach((value, i) => {
    const o = i * 4 + 3;
    data[o] = Math.round((value * picture.data[o]!) / 255);
  });
  return { width, height, data };
}
