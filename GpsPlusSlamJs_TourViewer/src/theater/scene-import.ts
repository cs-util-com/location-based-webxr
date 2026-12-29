/**
 * A scene out of a file that `exportScene` wrote, perhaps on another phone and
 * perhaps changed since. The file is not trusted: nothing of it is written
 * before its list and its scene are read, only names that the export writes
 * are taken, and what was written is read back like any other scene.
 *
 * Sidecar: `scene-import.ts.md`.
 */

import {
  ArchiveLimitError,
  DecompressionBudget,
  DEFAULT_ARCHIVE_LIMITS,
  readZipEntryBlob,
} from "gps-plus-slam-app-framework/storage";
import {
  RECORDING_DIRECTORY_LIMITS,
  withCappedZipEntries,
  type Entry,
} from "gps-plus-slam-app-framework/storage/zip-reader";
import { crc32 } from "gps-plus-slam-app-framework/utils/crc32";
import {
  isFiniteNumber,
  isJsonObject,
} from "gps-plus-slam-app-framework/utils/json-guards";
import {
  castInUse,
  cleanName,
  keptTakes,
  MOST_ACTORS,
  withoutBin,
  type TheaterScene,
  type WaitingTake,
} from "../theater-document";
import { LOG_FILE, offerOf, REFUSED_FILE, undecidedOf } from "./open-scene";
import {
  FIGURE_FILE,
  figureFile,
  MOST_FIGURES,
  type OwnFigure,
} from "./own-figure";
import { LARGEST_PICTURE, whyNoPicture } from "./picture-file";
import { OtherVersion, playText, type Play, type PlayFacts } from "./play-file";
import type { SceneFiles } from "./scene-files";
import { markIn, OLD_FILE, PLAY_FILE, playOf } from "./scene-folder";
import { hasCastOrScript } from "./scene-list";
import {
  END_FILE,
  isMovementFile,
  isPoseFile,
  isTakeFile,
  isVoiceFile,
  readTake,
  START_FILE,
  type StoredTake,
} from "./take-files";

/** Why a file is not taken in:
 *  - `no scene`: it is none that this page wrote.
 *  - `nothing in it`: a scene without a take, a name, others who play in it or
 *    a script.
 *  - `missing`: a take of the scene is not all there.
 *  - `too large`: more than this page unpacks.
 *  - `too many actors`: more than a phone could show.
 *  - `damaged`: it is cut off or was changed.
 *  - `newer`, `older`: another version of this page made it.
 *  - `disk full`: there is no room for it.
 *  - `not readable`: the phone does not give the file. */
type Refusal =
  | {
      readonly because:
        | "no scene"
        | "nothing in it"
        | "too large"
        | "too many actors"
        | "damaged"
        | "newer"
        | "older"
        | "disk full"
        | "not readable";
    }
  | {
      readonly because: "missing";
      readonly what: "voice" | "movement" | "voice and movement";
      /** Whose take it is, as `cleanName` gives it; empty for one without a
       *  name. */
      readonly actorName: string;
      readonly takeId: string;
    };

export type ImportOutcome =
  /** `skipped`: how many files in it were left out, and how many takes that
   *  wait were not in it. */
  | {
      readonly is: "imported";
      readonly sceneId: string;
      readonly skipped: number;
    }
  | ({ readonly is: "refused" } & Refusal)
  | { readonly is: "called off" };

type FileEntry = Extract<Entry, { directory: false }>;

const MIB = 1024 * 1024;
/** A scene of a whole evening has a tenth of it. More makes the page stand
 *  still: each take is compared with each other one. */
const LARGEST_SCENE = MIB;
/** Of the movement of one take, with the way of a figure that was led. Three
 *  minutes have less than one. */
const LARGEST_MOVEMENT = 8 * MIB;
/** One slice of a voice, which is about a second. */
const LARGEST_VOICE = 16 * MIB;
/** How a take begins and ends. */
const LARGEST_NOTE = MIB / 16;
const LARGEST_LOG = 8 * MIB;
/** Who plays and who is out and still needed. Twice as many as this page makes:
 *  it does not count somebody who is out and of whom only a take waits, and no
 *  copy of its own may be refused. */
const MOST_ACTORS_IN_A_FILE = 2 * MOST_ACTORS;
/** A slice of voice, one of movement and one of the way of a figure that was led
 *  for each second: more than ten minutes, where no take is longer than
 *  `LONGEST_TAKE_S`. */
const MOST_FILES_OF_A_TAKE = 2000;

/** One of each number of pictures that a file can have. */
const SOME_FIGURES = [
  {},
  { hasBack: true },
  { hasMouths: true },
  { hasMouths: true, hasBack: true },
] as const;

const TAKE_PATH = /^([A-Za-z0-9_-]{1,64})\/([a-z0-9.-]{1,40})$/;

class Refused extends Error {
  readonly refusal: Refusal;
  constructor(refusal: Refusal) {
    super(refusal.because);
    this.refusal = refusal;
  }
}
class CalledOff extends Error {}

const refuse = (because: Exclude<Refusal["because"], "missing">): Refused =>
  new Refused({ because });

const nameOf = (e: unknown): string => (e instanceof Error ? e.name : "");

/** What a failure to read the file means. */
function whyUnread(e: unknown): Refused {
  if (e instanceof Refused) return e;
  if (e instanceof ArchiveLimitError) return refuse("too large");
  const names = [e, e instanceof Error ? e.cause : null].map(nameOf);
  const isGone = ["NotReadableError", "NotFoundError"].some((name) =>
    names.includes(name),
  );
  return refuse(isGone ? "not readable" : "damaged");
}

/** The value of a file of text; `null` when it is none. */
function valueIn(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
const isNewer = (value: unknown): boolean =>
  isJsonObject(value) && isFiniteNumber(value["version"])
    ? value["version"] > 1
    : false;

/** The files of a take in the file, by their names. */
type TakeEntries = ReadonlyMap<string, FileEntry>;

/** What the list of the file holds that the export writes. */
interface Contents {
  /** The file with the play. */
  readonly play: FileEntry;
  /** The log, and scene files that were put aside. */
  readonly others: readonly FileEntry[];
  /** The pictures of figures, by their names. */
  readonly pictures: ReadonlyMap<string, FileEntry>;
  readonly takes: ReadonlyMap<string, TakeEntries>;
  readonly skipped: number;
}

/** The take that a file belongs to and its name there; `null` for a file of the
 *  scene itself, and `"none"` for one that the export does not write. */
function placeOf(
  filename: string,
): { readonly takeId: string; readonly name: string } | null | "none" {
  if ([PLAY_FILE, LOG_FILE].includes(filename)) return null;
  if (REFUSED_FILE.test(filename) || FIGURE_FILE.test(filename)) return null;
  const [, takeId = "", name = ""] = TAKE_PATH.exec(filename) ?? [];
  // A take cannot have the name of a file that marks the folder.
  const isOfTake = isTakeFile(name) && markIn([takeId]) === undefined;
  return isOfTake ? { takeId, name } : "none";
}

/** Throws when there is no play, and when a name is there twice: nobody can say
 *  which one is meant. */
function contentsOf(entries: readonly Entry[]): Contents {
  let skipped = 0;
  const own = new Map<string, FileEntry>();
  const takes = new Map<string, Map<string, FileEntry>>();
  for (const entry of entries) {
    if (entry.directory) continue;
    const place = placeOf(entry.filename);
    if (place === "none") {
      skipped += 1;
      continue;
    }
    const { takeId, name } = place ?? { takeId: null, name: entry.filename };
    const files =
      takeId === null
        ? own
        : (takes.get(takeId) ?? new Map<string, FileEntry>());
    if (files.has(name)) throw refuse("damaged");
    files.set(name, entry);
    if (takeId !== null) takes.set(takeId, files);
  }
  const play = own.get(PLAY_FILE);
  if (play === undefined) {
    // Other programs have a file of that name too, but no takes of this page.
    const isOld =
      takes.size > 0 && entries.some(({ filename }) => filename === OLD_FILE);
    throw refuse(isOld ? "older" : "no scene");
  }
  const rest = [...own].filter(([, entry]) => entry !== play);
  const isPicture = ([name]: readonly [string, FileEntry]): boolean =>
    FIGURE_FILE.test(name);
  return {
    play,
    others: rest.filter((one) => !isPicture(one)).map(([, entry]) => entry),
    pictures: new Map(rest.filter(isPicture)),
    takes,
    skipped,
  };
}

function largestOf(name: string): number {
  if (isVoiceFile(name)) return LARGEST_VOICE;
  return isMovementFile(name) ? LARGEST_MOVEMENT : LARGEST_NOTE;
}

const sizeOf = (entries: Iterable<FileEntry>): number =>
  [...entries].reduce((sum, entry) => sum + entry.uncompressedSize, 0);

/** By what the file says of itself, before anything of it is unpacked. */
function isTooLarge(files: TakeEntries): boolean {
  const all = [...files];
  const ofMovement = all.filter(([name]) => isMovementFile(name));
  return (
    files.size > MOST_FILES_OF_A_TAKE ||
    sizeOf(ofMovement.map(([, entry]) => entry)) > LARGEST_MOVEMENT ||
    all.some(([name, entry]) => entry.uncompressedSize > largestOf(name))
  );
}

/** What of a take is missing, by the names of its files. */
function missingOf(
  files: TakeEntries,
): "voice" | "movement" | "voice and movement" | null {
  const names = [...files.keys()];
  const hasVoice = names.some(isVoiceFile);
  // The way of a figure that was led is not asked for: without it the figure is
  // carried, and the page that plays it says so.
  const hasMovement = names.some(isPoseFile);
  if (!hasVoice && !hasMovement) return "voice and movement";
  if (!hasVoice) return "voice";
  return hasMovement ? null : "movement";
}

interface Plan extends Pick<Play, "scene" | "playId" | "waiting"> {
  readonly kept: readonly {
    readonly takeId: string;
    readonly actorName: string;
    readonly files: TakeEntries;
  }[];
  readonly undecided: readonly (readonly [takeId: string, TakeEntries])[];
  readonly others: readonly FileEntry[];
  readonly pictures: ReadonlyMap<string, FileEntry>;
  readonly skipped: number;
}
const NO_FILES: TakeEntries = new Map();
/** Whether a scene file that was put aside is among those beside the takes. */
const hasAside = (others: readonly FileEntry[]): boolean =>
  others.some((entry) => entry.filename !== LOG_FILE);

/** A file that is cut off still begins like one; any other is none at all. */
async function looksLikeZip(file: Blob): Promise<void> {
  let head: Uint8Array;
  try {
    head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  } catch {
    throw refuse("not readable");
  }
  if (head[0] !== 0x50 || head[1] !== 0x4b) throw refuse("no scene");
}

/** Where the scene is written. */
interface Place {
  readonly files: Pick<SceneFiles, "read" | "write" | "remove">;
  /** Makes the folder, marked as not whole; called when the file looks good.
   *  Gives its name. */
  readonly begin: () => Promise<string>;
  /** Hears of a value of the scene that is left out. */
  readonly leftOut: (where: string) => void;
}

/** Takes in `file`. When it is `imported`, all of the scene is in its folder
 *  and only the mark has to go; after anything else, and when it rejects, the
 *  folder has to go if `begin` was called. Rejects with what the disk says when
 *  that is not that it is full. */
export async function importScene(
  file: Blob,
  { files, begin, leftOut }: Place,
  signal: AbortSignal | undefined,
): Promise<ImportOutcome> {
  const goOn = (): void => {
    if (signal?.aborted === true) throw new CalledOff();
  };
  const budget = DecompressionBudget.forArchive(file.size);

  /** One file of it, unpacked and compared with its check sum. */
  async function unpack(entry: FileEntry, largest: number): Promise<Blob> {
    goOn();
    const said = entry.uncompressedSize;
    if (said > largest) throw refuse("too large");
    try {
      const blob = await readZipEntryBlob(entry, budget, "", largest);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (bytes.length !== said || crc32(bytes) !== entry.signature) {
        throw refuse("damaged");
      }
      return blob;
    } catch (e) {
      throw whyUnread(e);
    }
  }

  async function readPlayFile(entry: FileEntry): Promise<Play> {
    const text = await (await unpack(entry, LARGEST_SCENE)).text();
    try {
      return playOf(text, leftOut, true);
    } catch (e) {
      if (e instanceof OtherVersion) throw refuse(e.is);
      const value = valueIn(text);
      // Another program may have a file of this name.
      const isOurs = isJsonObject(value) && "version" in value;
      throw refuse(value === null || isOurs ? "damaged" : "no scene");
    }
  }

  /** Writes the files of one take and reads them back. */
  async function writeTake(
    folder: string,
    entries: TakeEntries,
  ): Promise<StoredTake | null> {
    for (const [name, entry] of entries) {
      const data = await unpack(entry, largestOf(name));
      goOn();
      await files.write(`${folder}/${name}`, data);
    }
    goOn();
    return readTake((name) => files.read(`${folder}/${name}`));
  }

  /** Why a take that was written cannot be played as a whole. */
  async function whyBroken(
    folder: string,
    actorName: string,
    takeId: string,
    take: StoredTake | null,
  ): Promise<Refused> {
    const noteOf = async (name: string): Promise<unknown> =>
      valueIn((await (await files.read(`${folder}/${name}`))?.text()) ?? "");
    const end = await noteOf(END_FILE);
    if (isNewer(end) || isNewer(await noteOf(START_FILE))) {
      return refuse("newer");
    }
    const lacks = (key: "voiceChunks" | "poseChunks"): boolean => {
      const said = isJsonObject(end) ? end[key] : null;
      return take !== null && isFiniteNumber(said) && said > take[key];
    };
    const what = lacks("voiceChunks")
      ? "voice"
      : lacks("poseChunks")
        ? "movement"
        : null;
    return what === null
      ? refuse("damaged")
      : new Refused({ because: "missing", what, actorName, takeId });
  }

  /** What is written, once the list and the scene look good. */
  async function planOf(entries: readonly Entry[]): Promise<Plan> {
    const { play, others, pictures, takes, skipped } = contentsOf(entries);
    const { scene: whole, playId, waiting } = await readPlayFile(play);
    const { actors, removed = [] } = castInUse(withoutBin(whole), waiting);
    if (actors.length + removed.length > MOST_ACTORS_IN_A_FILE) {
      throw refuse("too many actors");
    }
    const names = new Map(whole.actors.map((one) => [one.actorId, one.name]));
    const kept = keptTakes(whole).map(({ takeId, actorId }) => ({
      takeId,
      actorName: cleanName(names.get(actorId) ?? "") ?? "",
      files: takes.get(takeId) ?? NO_FILES,
    }));
    for (const { takeId, actorName, files: ofTake } of kept) {
      const what = missingOf(ofTake);
      if (what === null) continue;
      throw new Refused({ because: "missing", what, actorName, takeId });
    }
    const known = { scene: whole, waiting };
    const undecided = undecidedOf(known, [...takes.keys()]).map(
      (takeId) => [takeId, takes.get(takeId) ?? NO_FILES] as const,
    );
    const missing = waiting.filter(({ takeId }) => !takes.has(takeId));
    for (const { takeId } of missing) {
      leftOut(`take ${takeId} without its files`);
    }
    const wanted = [
      ...kept.map((one) => one.files),
      ...undecided.map(([, one]) => one),
    ];
    const beside = others.filter((o) => o.uncompressedSize <= LARGEST_LOG);
    const size = [beside, ...wanted.map((one) => one.values())]
      .map(sizeOf)
      .reduce((sum, one) => sum + one, 0);
    if (wanted.some(isTooLarge) || size > budget.maxTotalBytes) {
      throw refuse("too large");
    }
    const filesIn = [...takes.values()].reduce((sum, one) => sum + one.size, 0);
    const taken = wanted.reduce((sum, one) => sum + one.size, 0);
    // One that the play does name, and only for its bin, nobody misses.
    const own = (whole.figures ?? []).map((one) => figureFile(one.figureId));
    const strange = [...pictures.keys()].filter((name) => !own.includes(name));
    const unused =
      filesIn -
      taken +
      others.length -
      beside.length +
      (hasAside(beside) ? 0 : strange.length);
    return {
      playId,
      // The file has none of the voices in the bin, and a take that is brought
      // back has to be there.
      scene: withoutBin(whole),
      waiting,
      kept,
      undecided,
      others: beside,
      pictures,
      skipped: skipped + unused + missing.length,
    };
  }

  /** Writes the pictures of `figures`; gives how many of them have none now.
   *  A picture that is missing or no good costs a drawing, and the recordings
   *  that come with it are worth more than that. */
  async function writePictures(
    folder: string,
    figures: readonly OwnFigure[],
    pictures: Plan["pictures"],
  ): Promise<number> {
    let left = 0;
    for (const [i, figure] of figures.entries()) {
      const name = figureFile(figure.figureId);
      const entry = i < MOST_FIGURES ? pictures.get(name) : undefined;
      const picture = entry && (await pictureIn(entry));
      const why = picture
        ? await whyNoPicture(picture, figure)
        : "missing or damaged";
      goOn();
      if (picture && why === null) {
        await files.write(`${folder}/${name}`, picture);
        continue;
      }
      leftOut(`picture of figure ${figure.figureId}: ${why}`);
      left += 1;
    }
    return left;
  }

  /** Writes the pictures that no figure of `names` has, for what was put
   *  aside may; gives how many of them are none. */
  async function writeOtherPictures(
    folder: string,
    names: readonly string[],
    pictures: Plan["pictures"],
  ): Promise<number> {
    let left = 0;
    for (const [name, entry] of pictures) {
      if (names.includes(name)) continue;
      const picture = await pictureIn(entry);
      const isOne = picture !== undefined && (await fitsSomeFigure(picture));
      goOn();
      if (!isOne) {
        left += 1;
        continue;
      }
      await files.write(`${folder}/${name}`, picture);
    }
    return left;
  }

  async function fitsSomeFigure(picture: Blob): Promise<boolean> {
    for (const figure of SOME_FIGURES) {
      if ((await whyNoPicture(picture, figure)) === null) return true;
    }
    return false;
  }

  /** `undefined` for one that is damaged or too large. */
  async function pictureIn(entry: FileEntry): Promise<Blob | undefined> {
    try {
      return await unpack(entry, LARGEST_PICTURE);
    } catch (e) {
      const isIts =
        e instanceof Refused &&
        ["damaged", "too large"].includes(e.refusal.because);
      if (isIts) return undefined;
      throw e;
    }
  }

  /** Writes all of it but the play; gives how many files of it were left out
   *  after all, how long the recordings are that were written, the takes that
   *  wait for a decision, and the scene without what only its bin needed. */
  async function writeAll(
    folder: string,
    plan: Plan,
  ): Promise<
    Required<Omit<PlayFacts, "playId">> & { left: number; scene: TheaterScene }
  > {
    const { kept, undecided, others, pictures } = plan;
    for (const entry of others) {
      const data = await unpack(entry, LARGEST_LOG);
      goOn();
      await files.write(`${folder}/${entry.filename}`, data);
    }
    const recorded = new Map<string, number>();
    for (const { takeId, actorName, files: entries } of kept) {
      const path = `${folder}/${takeId}`;
      const take = await writeTake(path, entries);
      if (take?.isWhole !== true) {
        throw await whyBroken(path, actorName, takeId, take);
      }
      recorded.set(takeId, take.recordedS);
    }
    let left = 0;
    const waiting: WaitingTake[] = [];
    for (const [takeId, entries] of undecided) {
      const path = `${folder}/${takeId}`;
      const take = await writeTake(path, entries);
      const found = offerOf(plan, takeId, take);
      if (typeof found === "string") {
        await files.remove(path);
        left += entries.size;
        continue;
      }
      waiting.push(found.offer);
      if (found.facts.isWhole) recorded.set(takeId, found.facts.lengthS);
    }
    const scene = castInUse(plan.scene, waiting);
    const isEmpty = scene.name === undefined && !hasCastOrScript(scene);
    const isNothing = kept.length + waiting.length === 0 && isEmpty;
    if (isNothing && !hasAside(others)) {
      throw refuse(left > 0 ? "damaged" : "nothing in it");
    }
    // After the takes: no picture may use up what they need to be unpacked.
    const figures = scene.figures ?? [];
    left += await writePictures(folder, figures, pictures);
    if (hasAside(others)) {
      const names = figures.map((figure) => figureFile(figure.figureId));
      left += await writeOtherPictures(folder, names, pictures);
    }
    return { left, recorded, waiting, scene };
  }

  async function takeIn(entries: readonly Entry[]): Promise<ImportOutcome> {
    const plan = await planOf(entries);
    goOn();
    const sceneId = await begin();
    const { left, scene, ...facts } = await writeAll(sceneId, plan);
    goOn();
    // One that went through several files keeps the first name.
    const { importedFrom = sceneId } = scene;
    const playId = plan.playId ?? importedFrom;
    const text = playText({ ...scene, importedFrom }, { playId, ...facts });
    await files.write(`${sceneId}/${PLAY_FILE}`, text);
    goOn();
    return { is: "imported", sceneId, skipped: plan.skipped + left };
  }

  try {
    goOn();
    if (file.size > DEFAULT_ARCHIVE_LIMITS.maxArchiveBytes) {
      throw refuse("too large");
    }
    await looksLikeZip(file);
    /** A failure within is one of the disk, or is known already. */
    let inside: { readonly thrown: unknown } | null = null;
    try {
      return await withCappedZipEntries(
        file,
        (entries) =>
          takeIn(entries).catch((thrown: unknown) => {
            inside = { thrown };
            throw thrown;
          }),
        RECORDING_DIRECTORY_LIMITS,
      );
    } catch (e) {
      throw inside === null ? whyUnread(e) : e;
    }
  } catch (e) {
    if (e instanceof CalledOff) return { is: "called off" };
    if (e instanceof Refused) return { is: "refused", ...e.refusal };
    if (nameOf(e) === "QuotaExceededError") {
      return { is: "refused", because: "disk full" };
    }
    throw e;
  }
}
