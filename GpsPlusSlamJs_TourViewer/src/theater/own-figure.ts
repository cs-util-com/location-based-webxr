/**
 * A figure that belongs to one play: what the play says of it, how large that
 * makes it, and what its picture file is called.
 *
 * Sidecar: `own-figure.ts.md`.
 */

import {
  isFiniteNumber,
  isJsonObject,
} from "gps-plus-slam-app-framework/utils/json-guards";

/** Its picture is a file beside the takes, which never changes. */
export interface OwnFigure {
  /** Also names its picture file. */
  readonly figureId: string;
  /** From its feet to its crown, metres. */
  readonly heightM: number;
  /** Shares of the picture's height, from its top. */
  readonly crownTop: number;
  readonly neck: number;
  /** How far the neck is to the right of the picture's middle, as a share of
   *  its height. */
  readonly neckX?: number;
  /** The file has three pictures side by side: at rest, the mouth half open
   *  and wide open. Otherwise it has the one at rest. */
  readonly hasMouths?: true;
  /** The last picture in the file is the figure from behind, as it is seen. */
  readonly hasBack?: true;
}

/** What of it can be set. */
export type FigureChange = Partial<
  Pick<OwnFigure, "heightM" | "crownTop" | "neck" | "neckX">
>;

const ID = "[a-z0-9]{1,40}";
const FIGURE_ID = new RegExp(`^${ID}$`);
/** The name of a picture file. */
export const FIGURE_FILE = new RegExp(`^figure-${ID}\\.png$`);
export const figureFile = (figureId: string): string =>
  `figure-${figureId}.png`;

/** How many a play can have at once. In AR a phone holds all of them, each with
 *  up to four pictures in 8 MB and 11 MB more as textures: together 230 MB,
 *  beside the camera and the takes. No phone was asked how much it has. */
export const MOST_FIGURES = 12;

/** From a mouse on the table to a giant that fills a square, metres. */
const HEIGHT_M = { least: 0.05, most: 10 } as const;
/** The lowest head, part of the picture: the figure bends in it. */
const LEAST_HEAD = 0.02;

const OWN = "own:";
/** What an actor names it by. */
export const libraryIdOf = (figureId: string): string => `${OWN}${figureId}`;
export const isOwnId = (libraryId: string): boolean =>
  libraryId.startsWith(OWN);

/** The one that `libraryId` names. */
export const figureNamed = (
  figures: readonly OwnFigure[] | undefined,
  libraryId: string,
): OwnFigure | undefined =>
  figures?.find(({ figureId }) => libraryIdOf(figureId) === libraryId);

/** The figure in `value`, or `null`: it is none. */
export function figureIn(value: unknown): OwnFigure | null {
  if (!isJsonObject(value)) return null;
  const { figureId, heightM, crownTop, neck, neckX, hasMouths, hasBack } =
    value;
  if (typeof figureId !== "string" || !FIGURE_ID.test(figureId)) return null;
  if (!isFiniteNumber(heightM) || !isFiniteNumber(crownTop)) return null;
  if (heightM < HEIGHT_M.least || heightM > HEIGHT_M.most) return null;
  if (!isFiniteNumber(neck) || crownTop < 0 || neck >= 1) return null;
  if (neck - crownTop < LEAST_HEAD) return null;
  const isAside = isFiniteNumber(neckX) && neckX !== 0;
  return {
    ...{ figureId, heightM, crownTop, neck },
    ...(isAside && { neckX }),
    ...(hasMouths === true && { hasMouths }),
    ...(hasBack === true && { hasBack }),
  };
}

/** How large the whole picture is, and where the head's middle is in it. What
 *  reaches over the crown, like a raised hand, makes only the picture
 *  taller. */
export function sizeOfFigure({
  heightM,
  crownTop,
  neck,
}: Pick<OwnFigure, "heightM" | "crownTop" | "neck">): {
  readonly sizeM: number;
  readonly headM: number;
} {
  const sizeM = heightM / (1 - crownTop);
  return { sizeM, headM: sizeM * (1 - (crownTop + neck) / 2) };
}
