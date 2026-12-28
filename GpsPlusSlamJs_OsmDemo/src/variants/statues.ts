/**
 * Four ways to show monuments and works of art, `statues=1` to `4`:
 *
 * 1. one figure on a plinth, at true size, for every monument
 * 2. a form by the kind the map names, in stone and bronze
 * 3. the same forms in one stone colour
 * 4. the forms with the mapped height and material
 *
 * What lies flat is flat in all four: a plaque hangs on the wall beside it, a
 * stumbling stone lies in the pavement.
 *
 * @see statues.ts.md
 */

import { parseLengthMetres } from "osm-h3";

import { yawOf, type WallPlace } from "./house-walls.js";
import { pieceModel } from "./piece-models.js";
import { standing, type Piece } from "./pieces.js";

type Tags = Readonly<Record<string, string | undefined>>;

export type StatueForm =
  | "statue"
  | "bust"
  | "equestrian"
  | "sculpture"
  | "stele"
  | "obelisk"
  | "column"
  | "cross"
  | "boulder"
  | "war"
  | "plaque"
  | "stumbling"
  | "picture";

/** The form behind each word of the map; what is missing takes the default. */
const FORM_OF: Readonly<Record<string, StatueForm>> = {
  statue: "statue",
  sculpture_group: "statue",
  bust: "bust",
  equestrian: "equestrian",
  equestrian_statue: "equestrian",
  sculpture: "sculpture",
  installation: "sculpture",
  stele: "stele",
  tomb: "stele",
  grave: "stele",
  cenotaph: "war",
  war_memorial: "war",
  obelisk: "obelisk",
  column: "column",
  plague_column: "column",
  cross: "cross",
  stone: "boulder",
  plaque: "plaque",
  blue_plaque: "plaque",
  sign: "plaque",
  relief: "plaque",
  pavement_plaque: "stumbling",
  stolperstein: "stumbling",
  mural: "picture",
  street_art: "picture",
  graffiti: "picture",
  mosaic: "picture",
  painting: "picture",
};

/** A monument's form, or undefined for a marker that is none. */
export function statueForm(tags: Tags): StatueForm | undefined {
  const isArt = tags["tourism"] === "artwork";
  const historic = tags["historic"];
  if (!isArt && historic !== "memorial" && historic !== "monument") {
    return undefined;
  }
  // THE FINER WORD FIRST: a horse under a "statue", a bust under a memorial.
  const words = [
    tags["statue"],
    tags["artwork_type"],
    tags["memorial"],
    tags["memorial:type"],
  ];
  for (const word of words) {
    const form = word === undefined ? undefined : FORM_OF[word];
    if (form !== undefined) return form;
  }
  if (isArt) return "sculpture";
  return historic === "monument" ? "statue" : "stele";
}

const STONE = 0xcac3b4;
const BRASS = 0xb08d4a;
const PICTURE = 0x7d8fa6;
/** The colour a mapped material gives, for look 4. */
const MATERIALS: Readonly<Record<string, number>> = {
  bronze: 0x8fa08a,
  metal: 0x767c80,
  steel: 0x9aa1a6,
  iron: 0x4d4a48,
  brass: BRASS,
  copper: 0x6fa08c,
  stone: STONE,
  granite: 0x96918f,
  marble: 0xe4e0d8,
  sandstone: 0xcdb48c,
  concrete: 0xa3a29d,
  wood: 0x8a6a48,
};

/** The one figure stands for all of these in look 1. */
const FLAT: ReadonlySet<StatueForm> = new Set([
  "plaque",
  "stumbling",
  "picture",
]);
/** These have a stone and a bronze part. */
const TWO_COLOURED: ReadonlySet<StatueForm> = new Set([
  "statue",
  "bust",
  "equestrian",
  "sculpture",
  "plaque",
  "war",
]);
/** Mapped heights outside this are typing errors or towers, metres. */
const LOWEST_M = 0.3;
const HIGHEST_M = 80;

/** A height the map gives, as a factor on the model's own. */
function mappedScale(tags: Tags, model: string): number {
  const heightM = parseLengthMetres(tags["height"]);
  if (heightM === undefined || heightM < LOWEST_M || heightM > HIGHEST_M) {
    return 1;
  }
  let ownM = 0;
  const { positions } = pieceModel(model)!.mesh;
  for (let i = 1; i < positions.length; i += 3) {
    ownM = Math.max(ownM, positions[i]!);
  }
  return heightM / ownM;
}

/** A plate on the wall beside it. `[width, height, depth]` and how high. */
function onWall(
  place: WallPlace,
  size: readonly [number, number, number],
  up: number,
  colour: number,
  from: { readonly x: number; readonly y: number },
): Piece {
  return {
    model: "panel",
    x: place.at.x - from.x,
    y: place.at.y - from.y,
    up,
    yaw: yawOf(place.wall.out),
    size,
    colour,
  };
}

/**
 * The pieces of a monument in look `look`, or undefined where the marker is
 * none. `wall` is the nearest wall within reach of it; `position` its own.
 */
export function statuePieces(
  look: number,
  marker: {
    readonly tags: Tags;
    readonly yaw: number;
    readonly position?: { readonly x: number; readonly y: number };
  },
  wall: WallPlace | undefined,
): Piece[] | undefined {
  const { tags, yaw, position = { x: 0, y: 0 } } = marker;
  const form = statueForm(tags);
  if (form === undefined) return undefined;
  const material = look === 4 ? MATERIALS[tags["material"] ?? ""] : undefined;
  if (form === "stumbling") {
    // LARGER THAN THE TRUE 10 CM, or nobody would find one.
    const stone = standing("slab", yaw, 1, material ?? BRASS);
    return [{ ...stone, up: 0.1, size: [0.3, 1, 0.3] }];
  }
  if (form === "picture") {
    if (wall === undefined) return [standing("stele", yaw, 1, PICTURE)];
    return [onWall(wall, [3, 2.2, 0.06], 1.2, PICTURE, position)];
  }
  if (form === "plaque" && wall !== undefined) {
    return [onWall(wall, [0.6, 0.42, 0.05], 1.6, material ?? BRASS, position)];
  }
  const drawn = look === 1 && !FLAT.has(form) ? "statue" : form;
  const inOneColour = look === 3 || material !== undefined;
  if (!TWO_COLOURED.has(drawn)) {
    const size = look === 4 ? mappedScale(tags, drawn) : 1;
    return [standing(drawn, yaw, size, material ?? STONE)];
  }
  const model = inOneColour ? `${drawn}-plain` : drawn;
  const size = look === 4 ? mappedScale(tags, model) : 1;
  return [
    standing(model, yaw, size, inOneColour ? (material ?? STONE) : undefined),
  ];
}
