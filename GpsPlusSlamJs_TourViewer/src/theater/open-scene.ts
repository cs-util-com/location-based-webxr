/**
 * One scene while a page has it: its takes on their way to the disk, the
 * takes a page left behind, what is read back for playing and for handing
 * over, and the purge.
 *
 * Sidecar: `open-scene.ts.md`.
 */

import {
  castInUse,
  isRecordable,
  keptTakes,
  linksIn,
  SHORTEST_TAKE_S,
  type NewTake,
  type TheaterDocumentState,
  type TheaterScene,
  type WaitingTake,
} from "../theater-document";
import { clipSecond, endSecond } from "./clip-time";
import { COPY_FILE, lastCopyIn, type LastCopy } from "./last-copy";
import { FIGURE_FILE, figureFile, type OwnFigure } from "./own-figure";
import type { LedTrack } from "./led-track";
import type { PoseTrack } from "./pose-track";
import { playText, type PlayFacts } from "./play-file";
import type { SceneFiles } from "./scene-files";
import { PLAY_FILE } from "./scene-folder";
import { newestFile, type watchWrites } from "./scene-writes";
import {
  createTakeWriter,
  cutFiles,
  isTakeFile,
  isVoiceFile,
  readMovement,
  readTake,
  START_FILE,
  type Clocks,
  type StoredMovement,
  type StoredTake,
  type TakeStart,
  type TakeWriter,
} from "./take-files";
import { errorFields, trackFacts, type TheaterLog } from "./theater-log";

/** A take while it is recorded. Its files are written as they come; `add` and
 *  `end` neither throw nor wait. */
interface LiveTake {
  readonly takeId: string;
  /** The recorder starts now, and the figure stands there. */
  acted(now: Pick<TakeStart, "stand" | "clocks" | "joint" | "isLed">): void;
  /** One slice of the recorder and the track so far, with the way of a figure
   *  that is led. */
  add(voice: Blob, track: PoseTrack, led?: LedTrack): void;
  /** Ends it, once the recorder has given its last slice, and gives its
   *  length in seconds. Where `recordedS` is none, or the clock it was read from
   *  stood still, that is `trackS`: how far the track had come when `recordedS`
   *  was read, all of it unless given. */
  end(
    recordedS: number,
    clocks: Clocks,
    track: PoseTrack,
    trackS?: number | null,
    led?: LedTrack,
  ): number;
  /** Nobody acts it after all: deletes it. Resolves also when the disk leaves
   *  its folder. Rejects once it has a slice of voice. */
  cancel(): Promise<void>;
}

/** A folder that holds no take that can be offered. */
interface Unusable {
  readonly takeId: string;
  /** Why not:
   *  - `empty`: there is no voice in it, or its deletion had begun. Only this
   *    one may be deleted without asking.
   *  - `unreadable`: the disk did not give it this time.
   *  - `foreign`: there is something in it that this page cannot use, such as
   *    a take of a later version or of an actor the scene does not have. */
  readonly reason: "empty" | "unreadable" | "foreign";
}

export interface Purged {
  /** No takes any more. The caller takes them out of the scene. */
  readonly gone: readonly string[];
  /** Some of the files of these are still on the disk. One that is in `gone`
   *  too cannot be played any more; any other is as it was. */
  readonly failed: readonly string[];
}

/** One file as it is to be handed over. */
interface SceneFile {
  readonly path: string;
  readonly data: Blob;
}

export interface OpenScene extends Pick<PlayFacts, "playId"> {
  readonly sceneId: string;
  /** As it was read, without the removed actors and the figures that nothing
   *  leads back to. */
  readonly scene: TheaterScene;
  /** The takes nobody has decided about, to be offered one after the other:
   *  those that the play's file has, as they were left, and then those that it
   *  does not know, the oldest first. */
  readonly found: readonly WaitingTake[];
  /** Folders of takes that cannot be offered. They stay until a purge. */
  readonly unusable: readonly Unusable[];
  /** Those of them that the play has as waiting, as they were left.
   *  `saveScene` stores them by itself until they are purged; whoever hands
   *  the scene over has to give them along: they may be readable by then. */
  readonly unread: readonly WaitingTake[];
  /** How many scene files held no scene and were put aside. */
  readonly refused: number;
  /** The last copy that was saved of it, as far as anybody noted it. */
  readonly copy: LastCopy | null;
  /** Notes that a copy was saved. Never rejects: one that is not noted is
   *  no recording that is lost. */
  noteCopy(copy: LastCopy): Promise<void>;
  /** Resolves when the start is on the disk: only then may the recorder
   *  start. Rejects when it cannot be written. */
  begin(start: TakeStart): Promise<LiveTake>;
  /** Resolves when all of the take is on the disk, also when only the way of a
   *  figure that was led could not be written: that is told where it fails,
   *  tried again by `flush`, and no reason to refuse a take. Asking again is
   *  fine. */
  save(takeId: string): Promise<void>;
  /** The take as it can be played, also while it is not on the disk yet;
   *  `null` when there is none. */
  read(takeId: string): Promise<StoredTake | null>;
  /** The same without its voice, which is not read. */
  readMovement(takeId: string): Promise<StoredMovement | null>;
  /** `waiting` are the takes nobody has decided about yet. One that is left
   *  out is offered as it was recorded, by a page that opens the scene later. */
  saveScene(
    scene: TheaterScene,
    waiting?: readonly WaitingTake[],
  ): Promise<void>;
  /** Resolves when the picture of a figure is on the disk: only then may the
   *  play name it. It never changes: rejects for a figure that has one, and
   *  leaves nothing when the disk does not take it. One that the play never
   *  names is deleted when the scene is opened again. */
  savePicture(figureId: string, picture: Blob): Promise<void>;
  /** `null` when there is none. Rejects when the disk does not give it. */
  readPicture(figureId: string): Promise<Blob | null>;
  /** The pictures of `figures`; where `isAll` every other one that is in the
   *  folder too. `lacking`: how many of them are missing or the disk does not
   *  give. Rejects only when the disk does not list the folder. */
  pictureFiles(
    figures: readonly OwnFigure[],
    isAll?: boolean,
  ): Promise<{ readonly files: SceneFile[]; readonly lacking: number }>;
  saveLog(text: string): Promise<void>;
  /** Every file of every take but those `without`, also what is not written
   *  yet or could not be. Of a take that is in `lengths` no voice behind that many
   *  seconds. */
  takeFiles(
    without: ReadonlySet<string>,
    lengths?: ReadonlyMap<string, number>,
  ): Promise<SceneFile[]>;
  /** The scene files that held no scene and were put aside. */
  refusedScenes(): Promise<SceneFile[]>;
  /** Deletes the files of those of `takeIds` that the scene lets go of.
   *  `documentNow` is asked again before each take: one that comes back into
   *  the scene meanwhile stays. */
  purge(
    documentNow: () => TheaterDocumentState,
    takeIds: readonly string[],
  ): Promise<Purged>;
  /** Writes what is missing, as much of it as the disk takes, the scene
   *  first. Rejects while something of the scene is not on the disk. */
  flush(): Promise<void>;
  /** The scene is deleted or closed: nothing of it is written any more.
   *  Resolves when the last write has ended. */
  over(): Promise<void>;
}

export const LOG_FILE = "log.json";
/** Where a file that holds no scene is put. */
export const refusedFile = (name: string): string =>
  `scene-refused-${name}.json`;
export const REFUSED_FILE = /^scene-refused-[0-9a-z-]{1,64}\.json$/;

/** Sums of seconds differ by less, seconds. */
const ROUNDING_S = 1e-6;

/** The end of the name under which a browser writes a file. */
export const SWAP = ".crswap";

/** What a scene needs of the store it belongs to. */
interface SceneTools {
  readonly files: SceneFiles;
  readonly writes: ReturnType<typeof watchWrites>;
  readonly log: Pick<TheaterLog, "add">;
  /** A new folder name, later than all of `names`. */
  readonly nameAfter: (names: Iterable<string>) => string;
  /** Called at each take. */
  readonly onTake: () => void;
}

/** A take a page left behind, and what the log says of it. */
interface FoundTake {
  readonly offer: WaitingTake;
  readonly facts: Pick<StoredTake, "isWhole" | "voiceChunks" | "poseChunks"> & {
    /** Of its recording. */
    readonly lengthS: number;
  };
}

/** What is known of a scene when its folders are looked at. */
export type Known = Pick<PlayFacts, "waiting"> & {
  readonly scene: TheaterScene;
};

/** Those of `folders` that hold a take nobody has decided about, in the order
 *  in which they are offered: a take comes after the one it goes on from. */
export function undecidedOf(
  { scene, waiting = [] }: Known,
  folders: readonly string[],
): readonly string[] {
  const left = waiting.map((take) => take.takeId);
  const known = new Set([...left, ...scene.takes.map((take) => take.takeId)]);
  const others = folders.filter((takeId) => !known.has(takeId)).sort();
  return [...left.filter((takeId) => folders.includes(takeId)), ...others];
}

/** `take` as far as its recording goes: a page can end before all of it is on
 *  the disk. */
function asRecorded(take: WaitingTake, recordedS: number): WaitingTake {
  const isThere = endSecond(take) <= recordedS + ROUNDING_S;
  return isThere ? take : { ...take, lengthS: clipSecond(take, recordedS) };
}

/** The take of a folder that `scene` does not name, as it was left or else as
 *  it was recorded, or why it is none. */
export function offerOf(
  { scene, waiting = [] }: Known,
  takeId: string,
  take: StoredTake | null,
): FoundTake | string {
  if (take === null) return "no start";
  if (take.voiceChunks === 0) return "no voice";
  const { actorId, startS, againId } = take.start;
  const isKnown = scene.takes.some((o) => o.takeId === againId);
  const recorded: NewTake = {
    takeId,
    actorId,
    startS,
    // All of it, from its first second on.
    lengthS: take.recordedS,
    againId: isKnown ? againId : null,
    ...(take.start.isLed && { isLed: true }),
    ...linksIn(take.start, takeId),
  };
  const left = waiting
    .filter((one) => one.takeId === takeId)
    .map((one) => asRecorded(one, take.recordedS));
  const offer = [...left, recorded].find((one) =>
    isRecordable({ scene, draft: null }, one),
  );
  if (offer === undefined) return "not a take of this scene";
  const { isWhole, recordedS: lengthS, voiceChunks, poseChunks } = take;
  return { offer, facts: { isWhole, lengthS, voiceChunks, poseChunks } };
}

/** A folder that `scene` does not name, as far as it takes to tell what is in
 *  it. */
interface TakeFolder {
  /** The names of its files. */
  readonly names: () => Promise<readonly string[]>;
  readonly read: (name: string) => Promise<Blob | null>;
}

/** Whether nothing of worth is lost with a folder: it holds only files this
 *  code writes, and no voice. A start is the first file that is written and
 *  the first that is deleted, so without one the deletion had begun. */
async function isEmpty(
  { names: namesOf, read }: TakeFolder,
  hasStart: boolean,
): Promise<boolean> {
  const names = (await namesOf()).filter((name) => !name.endsWith(SWAP));
  if (!names.every(isTakeFile)) return false;
  if (!names.includes(START_FILE)) return true;
  for (const name of names) {
    // A start that is there and says nothing is of another version.
    if (!isVoiceFile(name) && (hasStart || name !== START_FILE)) continue;
    const file = await read(name);
    if (file !== null && file.size > 0) return false;
  }
  return true;
}

/** The take to be offered of a folder, or why there is none. The list and the
 *  page that opens the scene both ask here: a scene is what it was said to
 *  be. Rejects when the disk does not give it. */
export async function takeIn(
  known: Known,
  takeId: string,
  folder: TakeFolder,
): Promise<FoundTake | { reason: "empty" | "foreign"; detail: string }> {
  const stored = await readTake(folder.read);
  const take = offerOf(known, takeId, stored);
  if (typeof take !== "string") return take;
  const isVoiceless = stored === null || stored.voiceChunks === 0;
  const isGone = isVoiceless && (await isEmpty(folder, stored !== null));
  return { reason: isGone ? "empty" : "foreign", detail: take };
}

/** Those of `names` that hold the picture of no figure of `scene`, with what
 *  was left of a picture that was being written. */
function sparePictures(
  { figures = [] }: TheaterScene,
  names: readonly string[],
): readonly string[] {
  const used = new Set(figures.map((one) => figureFile(one.figureId)));
  return names.filter((name) => {
    const isPart = name.endsWith(SWAP);
    const whole = isPart ? name.slice(0, -SWAP.length) : name;
    return FIGURE_FILE.test(whole) && (isPart || !used.has(name));
  });
}

/** Whether `document` still needs the files of a take. */
const isWanted = (
  { scene, draft }: TheaterDocumentState,
  takeId: string,
): boolean =>
  draft?.takeId === takeId ||
  keptTakes(scene).some((take) => take.takeId === takeId);

/** How much longer the clock of the sound took than the page's, seconds. */
function clockDriftS(from: Clocks, to: Clocks): number | null {
  if (from.voiceS === null || to.voiceS === null) return null;
  if (from.poseMs === null || to.poseMs === null) return null;
  return to.voiceS - from.voiceS - (to.poseMs - from.poseMs) / 1000;
}

/** `writer` as the page that records sees it. */
function liveTake(
  takeId: string,
  writer: TakeWriter,
  log: Pick<TheaterLog, "add">,
  remove: () => Promise<void>,
): LiveTake {
  let length: number | null = null;
  let isCancelled = false;
  // A failure is told where it happens; the next slice and the save go on
  // from there.
  const write = (): void => void writer.flush().catch(() => undefined);

  function usableLength(recordedS: number, trackS: number | null): number {
    const { sliceS } = writer.start;
    // A clock that stands still, as in a phone call, is behind the track.
    const isBehind = (trackS ?? 0) - recordedS > sliceS;
    if (Number.isFinite(recordedS) && recordedS >= 0 && !isBehind) {
      return Math.max(SHORTEST_TAKE_S, recordedS);
    }
    log.add("clock broken", { takeId, lengthS: String(recordedS) });
    const heard = writer.voiceChunks * sliceS;
    return Math.max(SHORTEST_TAKE_S, trackS ?? heard);
  }

  return {
    takeId,
    acted(now) {
      writer.restart(now);
      write();
    },
    add(voice, track, led) {
      if (isCancelled) return;
      writer.add(voice, track, led);
      write();
    },
    async cancel() {
      if (writer.voiceChunks > 0) throw new Error("the take has a voice");
      isCancelled = true;
      length ??= SHORTEST_TAKE_S;
      log.add("take cancelled", { takeId });
      await remove();
    },
    end(recordedS, clocks, track, trackS = track.times.at(-1) ?? null, led) {
      if (length !== null) return length;
      length = usableLength(recordedS, trackS);
      writer.end(length, track, led);
      write();
      log.add("take stopped", {
        takeId,
        lengthS: length,
        voiceChunks: writer.voiceChunks,
        ...clocks,
        clockDriftS: clockDriftS(writer.start.clocks, clocks),
        ...trackFacts(track),
      });
      return length;
    },
  };
}

/** Opens the folder `sceneId`, whose file held `play`. */
export async function openScene(
  sceneId: string,
  play: PlayFacts & Known,
  { files, writes, log, nameAfter, onTake }: SceneTools,
): Promise<OpenScene> {
  const { playId, waiting = [] } = play;
  const recorded = new Map(play.recorded);
  const pathOf = (name: string): string => `${sceneId}/${name}`;
  let isOver = false;
  const underWay = new Set<Promise<void>>();
  /** Every write of the scene. */
  async function during(write: () => Promise<void>): Promise<void> {
    if (isOver) throw new Error("the scene is closed or deleted");
    const writing = write();
    underWay.add(writing);
    try {
      await writing;
    } finally {
      underWay.delete(writing);
    }
  }
  const put = (name: string, data: Blob | string): Promise<void> =>
    during(() => writes.write(pathOf(name), data));
  const writers = new Map<string, TakeWriter>();
  const writeTo =
    (takeId: string) =>
    (name: string, data: Blob): Promise<void> =>
      put(`${takeId}/${name}`, data);
  const fileOf =
    (takeId: string) =>
    async (name: string): Promise<Blob | null> =>
      writers.get(takeId)?.held(name) ??
      files.read(`${pathOf(takeId)}/${name}`);
  async function read(takeId: string): Promise<StoredTake | null> {
    const take = await readTake(fileOf(takeId));
    // One that was cut off has no length yet: more of it may be on its way.
    if (take?.isWhole === true) recorded.set(takeId, take.recordedS);
    return take;
  }

  const found: WaitingTake[] = [];
  const unusable: Unusable[] = [];

  /** Offers the take of a folder, or notes why not. */
  async function find(takeId: string): Promise<void> {
    const refuse = (reason: Unusable["reason"], detail: string): void => {
      unusable.push({ takeId, reason });
      log.add("take unusable", { takeId, reason, detail });
    };
    try {
      const folder = pathOf(takeId);
      const take = await takeIn(play, takeId, {
        names: async () => (await files.list(folder)).files,
        read: (name) => files.read(`${folder}/${name}`),
      });
      if ("reason" in take) return refuse(take.reason, take.detail);
      found.push(take.offer);
      log.add("take found", { takeId, ...take.facts });
    } catch (e) {
      refuse("unreadable", e instanceof Error ? e.message : String(e));
    }
  }

  /** The writer of a take that is not on the disk as a whole; `null` when it
   *  is. One that was cut off gets its end only now: until somebody wants it
   *  it stays what it is. */
  async function writerOf(takeId: string): Promise<TakeWriter | null> {
    const take = writers.has(takeId) ? null : await read(takeId);
    const known = writers.get(takeId);
    if (known !== undefined) return known;
    if (take?.isWhole === true) return null;
    if (take === null || take.voiceChunks === 0) {
      throw new Error("there is no such take");
    }
    const writer = createTakeWriter(writeTo(takeId), take.start, take);
    writers.set(takeId, writer);
    return writer;
  }

  async function lastCopy(): Promise<LastCopy | null> {
    try {
      const file = await files.read(pathOf(COPY_FILE));
      return file && lastCopyIn(await file.text());
    } catch (e) {
      log.add("error", errorFields("read the last copy", e));
      return null;
    }
  }
  const copy = await lastCopy();

  const { folders, files: beside } = await files.list(sceneId);
  for (const takeId of undecidedOf(play, folders)) await find(takeId);
  /** Those that wait and cannot be read here: another time they may be. */
  const unread = waiting.filter(({ takeId }) =>
    unusable.some((one) => one.takeId === takeId),
  );
  let stillUnread = unread;
  /** Every name a take of this scene ever had: none is given again. */
  const names = new Set(folders);
  for (const { takeId } of [...play.scene.takes, ...waiting]) names.add(takeId);

  const refused = beside.filter((name) => REFUSED_FILE.test(name)).length;
  /** Whether all that may name a figure was read. What was not, or was put
   *  aside, may need a picture that nothing else asks for. */
  const isAllKnown =
    refused === 0 && unusable.every((one) => one.reason === "empty");
  const scene = isAllKnown
    ? castInUse(play.scene, [...waiting, ...found])
    : play.scene;
  /** The figures that ever had a picture here. */
  const pictured = new Set(beside);
  for (const name of isAllKnown ? sparePictures(scene, beside) : []) {
    try {
      await files.remove(pathOf(name));
      log.add("picture deleted", { file: name });
    } catch (e) {
      // It is in nobody's way, and the next one who opens the scene tries.
      log.add("error", errorFields("delete a picture", e));
    }
  }

  const playFile = newestFile((text) => put(PLAY_FILE, text));
  const logFile = newestFile((text) => put(LOG_FILE, text));

  /** Nobody asks for this take any more. */
  function letGo(takeId: string): void {
    writers.delete(takeId);
    writes.forget(pathOf(takeId));
  }

  /** Deletes one take that the scene lets go of; `null` when it does not. */
  async function purgeOne(
    documentNow: () => TheaterDocumentState,
    takeId: string,
  ): Promise<{ readonly isGone: boolean; readonly hasFailed: boolean } | null> {
    const writer = writers.get(takeId);
    if (writer?.hasEnded === false || !names.has(takeId)) return null;
    if (isWanted(documentNow(), takeId)) return null;
    await writer?.stop();
    const goOn = (): void => {
      writer?.goOn();
      // A failure is told where it happens.
      void writer?.flush().catch(() => undefined);
    };
    // Asked again: the last write may have taken its time.
    if (isWanted(documentNow(), takeId)) {
      goOn();
      return null;
    }
    let isGone = false;
    try {
      // Without its start a folder is no take: one of which the rest is not
      // deleted any more is not offered again.
      await files.remove(`${pathOf(takeId)}/${START_FILE}`);
      isGone = true;
      letGo(takeId);
      await files.remove(pathOf(takeId));
      return { isGone, hasFailed: false };
    } catch (e) {
      log.add("error", errorFields("purge", e));
      if (!isGone) goOn();
      return { isGone, hasFailed: true };
    }
  }

  /** The files of one take, those that are not on the disk as they are held
   *  here. */
  async function filesOf(
    takeId: string,
    recordedS: number,
  ): Promise<SceneFile[]> {
    const data = new Map<string, Blob>();
    // Asked first: what the disk takes from here on may not be in its list.
    const unwritten = writers.get(takeId)?.unwritten() ?? [];
    const listed = (await files.list(pathOf(takeId))).files;
    for (const name of listed.filter(isTakeFile)) {
      const file = await files.read(`${pathOf(takeId)}/${name}`);
      if (file !== null) data.set(name, file);
    }
    for (const file of unwritten) data.set(file.name, file.data);
    const all = [...data].map(([name, file]) => ({ name, data: file }));
    return (await cutFiles(all, recordedS)).map((file) => ({
      path: `${takeId}/${file.name}`,
      data: file.data,
    }));
  }

  return {
    sceneId,
    playId,
    scene,
    found,
    unusable,
    unread,
    refused,
    copy,
    async noteCopy(next) {
      try {
        // Not through `writes`: this is nothing the person has to write again.
        const text = JSON.stringify(next);
        await during(() => files.write(pathOf(COPY_FILE), text));
      } catch (e) {
        log.add("error", errorFields("note the last copy", e));
      }
    },
    async begin(start) {
      const takeId = nameAfter(names);
      names.add(takeId);
      onTake();
      const writer = createTakeWriter(writeTo(takeId), start);
      try {
        await writer.flush();
      } catch (e) {
        letGo(takeId);
        await files.remove(pathOf(takeId)).catch(() => undefined);
        throw e;
      }
      writers.set(takeId, writer);
      const { mimeType, sliceS, clocks, baseLatencyS, outputLatencyS } = start;
      const latencies = { baseLatencyS, outputLatencyS };
      const facts = { takeId, mimeType, sliceS, ...clocks, ...latencies };
      log.add("take started", facts);
      return liveTake(takeId, writer, log, async () => {
        await writer.stop();
        letGo(takeId);
        // A start without a voice is not offered and may be deleted later.
        await files.remove(pathOf(takeId)).catch(() => undefined);
      });
    },
    async save(takeId) {
      const writer = await writerOf(takeId);
      if (writer?.hasEnded === false) throw new Error("the take still runs");
      await writer?.flush().catch((e: unknown) => {
        if (!writer.lacksOnlyWay) throw e;
      });
    },
    read,
    readMovement: (takeId) => readMovement(fileOf(takeId)),
    saveScene(next, undecided = []) {
      const all = [...undecided, ...stillUnread];
      return playFile.save(playText(next, { playId, recorded, waiting: all }));
    },
    async savePicture(figureId, picture) {
      const name = figureFile(figureId);
      if (!FIGURE_FILE.test(name)) throw new Error("no name of a figure");
      if (pictured.has(name)) throw new Error("the figure has a picture");
      pictured.add(name);
      try {
        await put(name, picture);
      } catch (e) {
        writes.forget(pathOf(name));
        await files.remove(pathOf(name)).catch(() => undefined);
        throw e;
      }
    },
    readPicture: (figureId) => files.read(pathOf(figureFile(figureId))),
    async pictureFiles(figures, isAll = false) {
      const named = figures.map((figure) => figureFile(figure.figureId));
      const there = isAll ? (await files.list(sceneId)).files : [];
      const wanted = [
        ...new Set([...named, ...there.filter((o) => FIGURE_FILE.test(o))]),
      ];
      const all = wanted.map(async (path): Promise<SceneFile[]> => {
        const data = await files.read(pathOf(path)).catch((e: unknown) => {
          log.add("error", errorFields("read a picture", e));
          return null;
        });
        return data === null ? [] : [{ path, data }];
      });
      const pictures = (await Promise.all(all)).flat();
      return { files: pictures, lacking: wanted.length - pictures.length };
    },
    saveLog: (text) => logFile.save(text),
    async takeFiles(without, lengths = new Map()) {
      const { folders: now } = await files.list(sceneId);
      const takeIds = [...new Set([...now, ...writers.keys()])].sort();
      const wanted = takeIds.filter((takeId) => !without.has(takeId));
      const ofTakes = wanted.map((takeId) =>
        filesOf(takeId, lengths.get(takeId) ?? Infinity),
      );
      return (await Promise.all(ofTakes)).flat();
    },
    async refusedScenes() {
      const aside: SceneFile[] = [];
      for (const path of (await files.list(sceneId)).files) {
        if (!REFUSED_FILE.test(path)) continue;
        const data = await files.read(pathOf(path));
        if (data !== null) aside.push({ path, data });
      }
      return aside;
    },
    async purge(documentNow, takeIds) {
      const gone: string[] = [];
      const failed: string[] = [];
      for (const takeId of takeIds) {
        const purged = await purgeOne(documentNow, takeId);
        if (purged?.isGone) gone.push(takeId);
        if (purged?.hasFailed) failed.push(takeId);
      }
      stillUnread = stillUnread.filter((one) => !gone.includes(one.takeId));
      return { gone, failed };
    },
    async flush() {
      const ofTakes = [...writers.values()].map((writer) => async () => {
        if (!writer.hasEnded) throw new Error("a take still runs");
        await writer.flush();
      });
      const all = [() => playFile.flush(), ...ofTakes, () => logFile.flush()];
      const outcomes: Promise<void>[] = [];
      for (const write of all) {
        const outcome = write();
        outcomes.push(outcome);
        await outcome.catch(() => undefined);
      }
      // All have ended: this rejects with the first that failed.
      await Promise.all(outcomes);
    },
    async over() {
      isOver = true;
      await Promise.allSettled(underWay);
      writes.forget(sceneId);
    },
  };
}
