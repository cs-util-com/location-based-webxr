/**
 * How those look whom this page does not paint itself: as their own picture,
 * or, when that is missing or broken, as an outline with their name.
 *
 * Sidecar: `own-looks.ts.md`.
 */

import type { TheaterScene } from "../theater-document";
import { isPainted, PERSON, type Character } from "./characters";
import { paintOutline } from "./outline-sheet";
import { figureNamed, sizeOfFigure, type OwnFigure } from "./own-figure";
import type { FigureSheet } from "./sheet-paint";
import { errorFields, type TheaterLog } from "./theater-log";

type Pictures = FigureSheet["pictures"];

/** Where the pictures come from. */
export interface PictureSource {
  /** `null`: there is no such file. */
  readonly read: (figureId: string) => Promise<Blob | null>;
  readonly decode: (file: Blob, figure: OwnFigure) => Promise<Pictures>;
  readonly log: Pick<TheaterLog, "add">;
}

/** `null` when there are none that can be drawn, which the log says. */
async function picturesOf(
  { read, decode, log }: PictureSource,
  figure: OwnFigure,
): Promise<Pictures | null> {
  const { figureId } = figure;
  try {
    const file = await read(figureId);
    if (file === null) throw new Error("there is no such file");
    return await decode(file, figure);
  } catch (e) {
    log.add("error", errorFields(`picture of figure ${figureId}`, e));
    return null;
  }
}

function lookWith(
  name: string,
  figure: OwnFigure | undefined,
  pictures: Pictures | null,
): Character {
  if (figure === undefined) {
    return { size: PERSON, paint: () => paintOutline(name) };
  }
  const { crownTop, neck, neckX = 0 } = figure;
  const layout = { crownTop, neck, neckX };
  const size = sizeOfFigure(figure);
  const outline = { size, paint: () => paintOutline(name, layout) };
  if (pictures === null) return outline;
  return { size, paint: () => ({ pictures, layout }), instead: outline };
}

/** How somebody called `name` looks who is drawn as `figure`; without one the
 *  play names something that is not there. Never rejects. */
export const readLook = async (
  source: PictureSource,
  name: string,
  figure: OwnFigure | undefined,
): Promise<Character> =>
  lookWith(name, figure, figure ? await picturesOf(source, figure) : null);

type Cast = Pick<TheaterScene, "figures" | "actors">;
type Actor = Pick<Cast["actors"][number], "actorId" | "libraryId" | "name">;

export interface OwnLooks {
  /** How `actor` looks: the same object as long as nothing of it changes.
   *  `undefined` for one that this page paints itself, `"reading"` until its
   *  picture is there or is known not to be. */
  of(figures: Cast["figures"], actor: Actor): Character | "reading" | undefined;
  /** Reads the pictures of all who are in `cast`, one after the other, and lets
   *  go of the others. */
  hold(cast: Cast): void;
}

interface Held {
  pictures: Pictures | null | "reading";
}

interface LooksOptions extends PictureSource {
  /** The picture of somebody is there, or known not to be. */
  readonly onRead: () => void;
  /** While it says so no picture is read, and none comes that was: each takes
   *  the time of several frames. It is asked again with every `hold`. */
  readonly isBusy?: () => boolean;
}

export function createOwnLooks({
  onRead,
  isBusy = () => false,
  ...source
}: LooksOptions): OwnLooks {
  /** By the id of the figure: its picture never changes. */
  const held = new Map<string, Held>();
  /** The last look of each actor, and what it was made of. */
  const looks = new Map<
    string,
    { readonly of: string; readonly is: Character }
  >();

  /** Those to be read. One at a time: decoded they are large. */
  const waiting: { readonly figure: OwnFigure; readonly slot: Held }[] = [];
  let isReading = false;
  /** Hands over the one that was read last. */
  let arrived: (() => void) | null = null;
  /** Nobody may want it any more, or it is read anew. */
  const isWanted = ({ figureId }: OwnFigure, slot: Held): boolean =>
    held.get(figureId) === slot;

  function goOn(): void {
    if (isReading || isBusy()) return;
    const give = arrived;
    arrived = null;
    give?.();
    // Whoever was told may have asked for more.
    if (isReading) return;
    let next = waiting.shift();
    while (next && !isWanted(next.figure, next.slot)) next = waiting.shift();
    if (next === undefined) return;
    const { figure, slot } = next;
    isReading = true;
    void picturesOf(source, figure).then((pictures) => {
      isReading = false;
      arrived = () => {
        slot.pictures = pictures;
        if (isWanted(figure, slot)) onRead();
      };
      goOn();
    });
  }

  function heldOf(figure: OwnFigure): Held {
    const { figureId } = figure;
    const known = held.get(figureId);
    if (known !== undefined) return known;
    const slot: Held = { pictures: "reading" };
    held.set(figureId, slot);
    waiting.push({ figure, slot });
    goOn();
    return slot;
  }

  return {
    of(figures, { actorId, libraryId, name }) {
      if (isPainted(libraryId)) return undefined;
      const figure = figureNamed(figures, libraryId);
      const pictures = figure === undefined ? null : heldOf(figure).pictures;
      if (pictures === "reading") return "reading";
      const of = JSON.stringify([libraryId, figure, pictures === null && name]);
      const known = looks.get(actorId);
      if (known?.of === of) return known.is;
      const is = lookWith(name, figure, pictures);
      looks.set(actorId, { of, is });
      return is;
    },
    hold({ figures, actors }) {
      const own = actors.flatMap(
        ({ libraryId }) => figureNamed(figures, libraryId) ?? [],
      );
      const ids = new Set(own.map(({ figureId }) => figureId));
      for (const id of held.keys()) if (!ids.has(id)) held.delete(id);
      const known = new Set(actors.map(({ actorId }) => actorId));
      for (const id of looks.keys()) if (!known.has(id)) looks.delete(id);
      own.forEach(heldOf);
      goOn();
    },
  };
}
