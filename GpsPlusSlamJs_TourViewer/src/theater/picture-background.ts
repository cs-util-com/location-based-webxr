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

/** `picture` without the even colour behind the figure; the same colour
 *  inside the figure stays. Throws, with words to show, where there is no such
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
    { width, height, data: new Uint8ClampedArray(picture.data) },
    { ...CUT_SETTINGS, shadowOn: isLightGrey },
  );
  const data = new Uint8ClampedArray(rgb);
  alpha.forEach((value, i) => (data[i * 4 + 3] = value));
  return { width, height, data };
}
