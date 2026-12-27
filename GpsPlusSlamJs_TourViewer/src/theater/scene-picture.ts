/**
 * A scene as a small picture: who plays in it, as they would stand in the
 * room, and below when each of them does.
 *
 * Sidecar: `scene-picture.ts.md`.
 */

import type { OwnPart, PlayedPart, PlayView } from "./start-view";
import { laneColour } from "./timeline-strip";

/** Gives a figure its picture as soon as that is there. Resolves with whether
 *  it has the right one; if not, another call asks for it again. */
export type ShowPicture = (
  image: HTMLImageElement,
  part: Pick<PlayedPart, "libraryId" | "own">,
) => Promise<boolean>;

interface Picture {
  /** Its address. */
  readonly src: string;
  /** An outline stands for one that could not be read. */
  readonly isOutline: boolean;
}

/** The picture of a character, or of a figure of a scene's own. */
export type PictureOf = (libraryId: string, own?: OwnPart) => Promise<Picture>;

/** Asks for each picture once, unless it could not be had. One that does not
 *  come leaves the figure's spot on the floor. */
export function createPictures(pictureOf: PictureOf): ShowPicture {
  const known = new Map<string, Promise<Picture>>();
  /** What each image is to show by now. */
  const wanted = new WeakMap<HTMLImageElement, string>();
  return async (image, { libraryId, own }) => {
    const key = JSON.stringify([libraryId, own]);
    const asked = known.get(key) ?? pictureOf(libraryId, own);
    known.set(key, asked);
    wanted.set(image, key);
    const picture = await asked.catch(() => null);
    if (picture !== null && wanted.get(image) === key) image.src = picture.src;
    const isRight = picture?.isOutline === false;
    if (!isRight && known.get(key) === asked) known.delete(key);
    return isRight;
  };
}

const percent = (part: number): string => `${100 * part}%`;

/** `null`: there is nothing to draw. */
export function drawScene(
  doc: Document,
  play: PlayView | null,
  show: ShowPicture,
): HTMLElement[] {
  if (play === null) return [];
  const make = (className: string, ...children: Node[]): HTMLElement => {
    const element = doc.createElement("div");
    element.className = className;
    element.append(...children);
    return element;
  };
  const coloured = (element: HTMLElement, { place }: PlayedPart) => {
    element.style.setProperty("--colour", laneColour(place));
    return element;
  };
  const figureOf = (part: PlayedPart): HTMLElement => {
    const image = doc.createElement("img");
    image.alt = "";
    image.draggable = false;
    void show(image, part);
    const figure = make("figure", image);
    figure.style.setProperty("--tall", String(part.tall));
    return coloured(figure, part);
  };
  const laneOf = (part: PlayedPart): HTMLElement => {
    const blocks = part.blocks.map(({ left, width, isWaiting }) => {
      const block = doc.createElement("i");
      block.classList.toggle("undecided", isWaiting);
      block.style.left = percent(left);
      block.style.width = percent(width);
      return block;
    });
    return coloured(make("played", ...blocks), part);
  };
  const stage = make("stage", ...play.parts.map(figureOf));
  stage.setAttribute("role", "img");
  stage.setAttribute("aria-label", play.label);
  const lanes = play.parts.filter((part) => part.blocks.length > 0);
  const times = make("times", ...lanes.map(laneOf));
  times.setAttribute("aria-hidden", "true");
  return lanes.length === 0 ? [stage] : [stage, times];
}
