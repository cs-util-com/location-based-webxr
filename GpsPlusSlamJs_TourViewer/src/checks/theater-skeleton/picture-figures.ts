/**
 * What a person brings as a file: a sheet of drawings or a character's own
 * file, which become characters of this device before they are shown, or a
 * picture of one figure, which is only shown.
 *
 * Sidecar: `picture-figures.ts.md`.
 */

import { isCharacterFile } from "../../characters/character-exchange";
import {
  afterImport,
  IMPORT_MAX_BYTES,
  saveRequestOf,
  type AcceptedCharacter,
} from "../../characters/character-import";
import type {
  CharacterLibrary,
  SaveRequest,
} from "../../characters/character-library";
import type { CutClient } from "../../characters/cut-client";
import { picturesToSave } from "../../characters/cut-pictures";
import { isBrokenSheet, whyNotCut } from "../../characters/cut-words";
import { canvasOf } from "../../characters/maker-preview";
import { CUT_PHASES, type SheetAnalysis } from "../../characters/sheet-analyze";
import {
  keepSkeleton,
  keptSkeleton,
  savedFigure,
  type SkeletonStorage,
} from "../../theater/kept-skeleton";
import { makePicture, readFigure } from "../../theater/own-picture";
import type { Skeleton } from "../../theater/skeleton";
import {
  drawingsToSave,
  figureOfSaved,
  type DrawnFigureSheet,
} from "./figure-drawings";
import type { FigureChoice, FoundFigure } from "./figure-source";

type SavedRecord = Awaited<ReturnType<CharacterLibrary["save"]>>;
type Tell = (words: string) => void;

export interface PictureFigures {
  /** Whatever a person opens as a picture. */
  open(file: File): FigureChoice;
  /** A file that is meant to be a character. */
  take(file: File): FigureChoice;
  /** Keeps a skeleton for the figure of `key`, `null` for the guess, and says
   *  whether this browser did. What is being saved goes with it. */
  keep(key: string, skeleton: Skeleton | null): boolean;
  /** Saves what could not be saved before. `key`: that of the file. `room`:
   *  what it waits for, which must not reject. Rejects as the library does. */
  saveAgain(
    key: string,
    request: SaveRequest,
    skeleton: Skeleton | null,
    room?: Promise<void>,
  ): Promise<SavedRecord>;
}

const WAITING = "The picture before this one comes first…";
const ALONE = "A picture of one figure alone is fine, too.";
const NOT_A_CHARACTER =
  "This is taken for one figure alone: it is shown here, and not saved as a character.";

const reasonOf = (e: unknown): string =>
  e instanceof Error ? e.message : String(e);

/** The same file is known again. */
const fileKey = ({ name, size, lastModified }: File): string =>
  `${name}:${size}:${lastModified}`;
const sheetKey = (file: File): string => `sheet:${fileKey(file)}`;
const plainName = (file: File): string => file.name.replace(/\.[^.]*$/, "");

/** A picture without a file. The same one is known again by its size. */
export const pastedFile = (picture: Blob): File =>
  new File([picture], "Pasted picture", {
    type: picture.type,
    lastModified: 0,
  });

/** One figure on clear ground. */
async function singleFigure(file: File): Promise<FoundFigure> {
  const { file: png, look, sure } = await makePicture({ picture: file });
  const pictures = await readFigure(png, look);
  return {
    key: `file:${fileKey(file)}`,
    name: plainName(file),
    sheet: { pictures, layout: look },
    sure,
    isAlone: true,
  };
}

/** The mouths of the steady body are those that the skeleton's box is made of:
 *  one that was kept for a sheet goes on to fit. */
async function requestOf(cut: SheetAnalysis): Promise<SaveRequest> {
  const { steadyFrames: upper, bottom, actions } = cut;
  const drawn = actions && {
    pictures: actions.frames.map(canvasOf),
    sizes: actions.sizes,
  };
  return {
    ...{ name: "", steady: true, describedAs: "" },
    ...(await picturesToSave({ upper, bottom, actions: drawn })),
  };
}

export function createPictureFigures({
  cutter,
  library,
  storage,
  accept,
  say,
  saved = () => {},
  figureOf = (request) => figureOfSaved(drawingsToSave(request), ""),
  alone = singleFigure,
}: {
  readonly cutter: Pick<CutClient, "cut">;
  readonly library: () => Promise<Pick<CharacterLibrary, "save">>;
  /** Where the skeletons are kept. */
  readonly storage: SkeletonStorage | null;
  /** The flow of an import, which asks for a missing name; `null` when nothing
   *  came of it, which the person was told. */
  readonly accept: (file: File) => Promise<AcceptedCharacter | null>;
  /** For what became of a picture that nobody looks at any more. */
  readonly say: (words: string, isError?: boolean) => void;
  /** There is a new character, made of the file of that key. */
  readonly saved?: (rec: SavedRecord, key: string) => void;
  readonly figureOf?: (request: SaveRequest) => Promise<DrawnFigureSheet>;
  readonly alone?: (file: File) => Promise<FoundFigure>;
}): PictureFigures {
  let last: Promise<unknown> = Promise.resolve();
  let atWork = 0;
  /** One picture after the other, from its cut to its save: two at once would
   *  take the same name. */
  function inTurn<T>(work: () => Promise<T>, tell?: Tell): Promise<T> {
    if (atWork > 0) tell?.(WAITING);
    atWork++;
    const own = last.then(work).finally(() => atWork--);
    last = own.catch(() => {});
    return own;
  }

  /** The last skeleton of what is not a character yet, `null` for the guess, by
   *  the key of the file. It can change until the save is over, and is gone with
   *  it. */
  const newest = new Map<string, Skeleton | null>();
  const newestOf = (key: string): Skeleton | null => newest.get(key) ?? null;

  async function save(key: string, request: SaveRequest): Promise<SavedRecord> {
    const skeleton = newestOf(key);
    const { skeleton: _other, ...rest } = request;
    const lib = await library();
    const { isSkeletonLost, ...rec } = await lib.save({
      ...rest,
      ...(skeleton && { skeleton }),
    });
    const now = newestOf(key);
    const isThere =
      now === skeleton
        ? isSkeletonLost === undefined
        : keepSkeleton(savedFigure(rec.libraryId), now, storage);
    // It is with the character now, and stays here only when it is not.
    if (isThere) keepSkeleton(key, null, storage);
    const done = isThere ? rec : { ...rec, isSkeletonLost: true as const };
    saved(done, key);
    return done;
  }

  /** The figure of `request`, saved, or with what is needed to try again. */
  async function kept(
    file: File,
    request: SaveRequest,
    tell: Tell,
    news: (rec: SavedRecord) => string,
  ): Promise<FoundFigure> {
    tell("Saving…");
    // Before the save: what cannot be shown does not become a character.
    const figure = await figureOf(request);
    const key = sheetKey(file);
    // What was chosen on the canvas since a try before counts first, also the
    // guess, and also where the storage had no room for it.
    if (!newest.has(key)) {
      newest.set(key, keptSkeleton(key, storage) ?? request.skeleton ?? null);
    }
    try {
      const rec = await save(key, request);
      const { libraryId, name } = rec;
      const skeleton = newestOf(key);
      newest.delete(key);
      return {
        ...{ ...figure, key: savedFigure(libraryId), name, libraryId },
        ...{ skeleton, news: news(rec) },
      };
    } catch (e) {
      const reason = reasonOf(e);
      const name = request.name || plainName(file);
      const isInVain = await library().then(
        () => false,
        () => true,
      );
      const unsaved = { request, reason, isInVain };
      return {
        ...{ ...figure, key, name, unsaved },
        skeleton: newestOf(key),
      };
    }
  }

  async function fromSheet(file: File, tell: Tell): Promise<FoundFigure> {
    const steps = new Map(CUT_PHASES.map(({ id, label }) => [id, label]));
    let cut: SheetAnalysis;
    try {
      cut = await cutter.cut(file, {}, (phase, state) => {
        if (state === "running") tell(`${steps.get(phase)!}…`);
      });
    } catch (cause) {
      if (!isBrokenSheet(cause)) {
        return { ...(await alone(file)), news: NOT_A_CHARACTER };
      }
      throw new Error(`${await whyNotCut(cause, file)} ${ALONE}`, { cause });
    }
    // Writing the pictures is most of the work of a save.
    tell("Saving…");
    return kept(
      file,
      await requestOf(cut),
      tell,
      (rec) =>
        `Saved on this device: ${rec.name}${afterImport({ note: "" }, rec)}`,
    );
  }

  async function fromCharacter(
    file: File,
    tell: Tell,
  ): Promise<FoundFigure | null> {
    const accepted = await accept(file);
    if (accepted === null) return null;
    return kept(
      file,
      saveRequestOf(accepted),
      tell,
      (rec) =>
        `Imported ${rec.name} onto this device${afterImport(accepted, rec)}`,
    );
  }

  async function isCharacter(file: File): Promise<boolean> {
    if (file.size > IMPORT_MAX_BYTES) return false;
    return isCharacterFile(new Uint8Array(await file.arrayBuffer()));
  }

  const choice = (
    file: File,
    load: (tell: Tell) => Promise<FoundFigure | null>,
  ): FigureChoice => ({
    name: file.name,
    async load(tell) {
      try {
        return await inTurn(() => load(tell), tell);
      } catch (cause) {
        const why = reasonOf(cause) || "It could not be read.";
        throw new Error(`${file.name} was not opened: ${why}`, { cause });
      }
    },
    late: {
      found({ name, news = "", unsaved, libraryId }) {
        if (unsaved) {
          const why = unsaved.reason.replace(/\.$/, "");
          const advice = unsaved.isInVain ? "" : " Open it again.";
          say(`${name} was not saved: ${why}.${advice}`, true);
        } else if (libraryId === undefined) {
          say(
            `${name} is one figure alone, which is not saved. Open it by itself to see it.`,
            true,
          );
        } else {
          say(`${news.replace(/\.$/, "")}. You find it in your characters.`);
        }
      },
      failed: (words) => say(words, true),
    },
  });

  return {
    keep(key, skeleton) {
      newest.set(key, skeleton);
      return keepSkeleton(key, skeleton, storage);
    },
    open: (file) =>
      choice(file, async (tell) =>
        (await isCharacter(file))
          ? fromCharacter(file, tell)
          : fromSheet(file, tell),
      ),
    take: (file) => choice(file, (tell) => fromCharacter(file, tell)),
    async saveAgain(key, request, skeleton, room) {
      newest.set(key, skeleton);
      await room;
      return inTurn(async () => {
        // It may have become a character meanwhile, and is saved once more.
        if (!newest.has(key)) newest.set(key, skeleton);
        const rec = await save(key, request);
        newest.delete(key);
        return rec;
      });
    },
  };
}
