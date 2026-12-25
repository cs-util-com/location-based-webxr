/**
 * A scene as a small picture: who plays in it, as they would stand in the
 * room, and below when each of them does.
 *
 * Sidecar: `scene-picture.ts.md`.
 */

import type { PlayedPart, PlayView } from "./start-view";
import { laneColour } from "./timeline-strip";

/** Gives a figure its picture as soon as that is there. */
export type ShowPicture = (image: HTMLImageElement, libraryId: string) => void;

/** Asks for each picture once. One that does not come leaves the figure's
 *  spot on the floor. */
export function createPictures(
  pictureOf: (libraryId: string) => Promise<string>,
): ShowPicture {
  const asked = new Map<string, Promise<string>>();
  return (image, libraryId) => {
    const address = asked.get(libraryId) ?? pictureOf(libraryId);
    asked.set(libraryId, address);
    void address.then(
      (src) => void (image.src = src),
      () => undefined,
    );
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
    show(image, part.libraryId);
    const figure = make(part.isSmall ? "figure small" : "figure", image);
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
