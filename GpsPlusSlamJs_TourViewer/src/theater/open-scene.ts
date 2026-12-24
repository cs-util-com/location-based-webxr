/**
 * One scene while a page has it: its takes on their way to the disk, the
 * takes a page left behind, what is read back for playing and for handing
 * over, and the purge.
 *
 * Sidecar: `open-scene.ts.md`.
 */

import {
  isRecordable,
  keptTakes,
  SHORTEST_TAKE_S,
  type NewTake,
  type TheaterDocumentState,
  type TheaterScene,
} from "../theater-document";
import type { PoseTrack } from "./pose-track";
import type { SceneFiles } from "./scene-files";
import { newestFile, type watchWrites } from "./scene-writes";
import {
  createTakeWriter,
  readTake,
  START_FILE,
  type Clocks,
  type StoredTake,
  type TakeStart,
  type TakeWriter,
} from "./take-files";
import { trackFacts, type TheaterLog } from "./theater-log";

/** A take while it is recorded. Its files are written as they come; nothing
 *  here throws or waits. */
interface LiveTake {
  readonly takeId: string;
  /** One slice of the recorder and the track so far. */
  add(voice: Blob, track: PoseTrack): void;
  /** Ends it, once the recorder has given its last slice, and gives its
   *  length in seconds. Where a broken clock makes `lengthS` none, that is
   *  the length of the track. */
  end(lengthS: number, clocks: Clocks, track: PoseTrack): number;
}

/** One file as it is to be handed over. */
interface SceneFile {
  readonly path: string;
  readonly data: Blob;
}

export interface OpenScene {
  readonly sceneId: string;
  /** As it was read. */
  readonly scene: TheaterScene;
  /** The takes the scene does not name, the newest first, to be offered one
   *  after the other. */
  readonly found: readonly NewTake[];
  /** Folders of takes that cannot be offered. They stay until a purge. */
  readonly unusable: readonly string[];
  /** Resolves when the start is on the disk: only then may the recorder
   *  start. Rejects when it cannot be written. */
  begin(start: TakeStart): Promise<LiveTake>;
  /** Resolves when all of the take is on the disk. Asking again is fine. */
  save(takeId: string): Promise<void>;
  /** The take as it can be played, also while it is not on the disk yet;
   *  `null` when there is none. */
  read(takeId: string): Promise<StoredTake | null>;
  saveScene(scene: TheaterScene): Promise<void>;
  saveLog(text: string): Promise<void>;
  /** Every file of every take but those `without`, also what could not be
   *  written. */
  takeFiles(without: ReadonlySet<string>): Promise<SceneFile[]>;
  /** Deletes the files of those of `takeIds` that `document` lets go of, and
   *  gives their ids. The caller takes them out of the scene after that. */
  purge(
    document: TheaterDocumentState,
    takeIds: readonly string[],
  ): Promise<string[]>;
  /** Rejects while something of the scene is not on the disk. */
  flush(): Promise<void>;
}

export const SCENE_FILE = "scene.json";
export const LOG_FILE = "log.json";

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
  readonly offer: NewTake;
  readonly facts: Pick<
    StoredTake,
    "isWhole" | "lengthS" | "voiceChunks" | "poseChunks"
  >;
}

/** The take of a folder that `scene` does not name, or why it is none. */
function offerOf(
  scene: TheaterScene,
  takeId: string,
  take: StoredTake | null,
): FoundTake | string {
  if (take === null) return "no start";
  if (take.voiceChunks === 0) return "no voice";
  const { actorId, startS, againId } = take.start;
  const isKnown = scene.takes.some((o) => o.takeId === againId);
  const offer: NewTake = {
    takeId,
    actorId,
    startS,
    lengthS: take.lengthS,
    againId: isKnown ? againId : null,
  };
  if (!isRecordable({ scene, draft: null }, offer)) {
    return "not a take of this scene";
  }
  const { isWhole, lengthS, voiceChunks, poseChunks } = take;
  return { offer, facts: { isWhole, lengthS, voiceChunks, poseChunks } };
}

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
): LiveTake {
  let length: number | null = null;
  // A failure is told where it happens; the next slice and the save go on
  // from there.
  const write = (): void => void writer.flush().catch(() => undefined);

  function usableLength(lengthS: number, { times }: PoseTrack): number {
    if (Number.isFinite(lengthS) && lengthS >= 0) {
      return Math.max(SHORTEST_TAKE_S, lengthS);
    }
    log.add("clock broken", { takeId, lengthS: String(lengthS) });
    const heard = writer.voiceChunks * writer.start.sliceS;
    return Math.max(SHORTEST_TAKE_S, times.at(-1) ?? heard);
  }

  return {
    takeId,
    add(voice, track) {
      writer.add(voice, track);
      write();
    },
    end(lengthS, clocks, track) {
      if (length !== null) return length;
      length = usableLength(lengthS, track);
      writer.end(length, track);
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

/** Opens the folder `sceneId`, whose file held `scene`. */
export async function openScene(
  sceneId: string,
  scene: TheaterScene,
  { files, writes, log, nameAfter, onTake }: SceneTools,
): Promise<OpenScene> {
  const pathOf = (name: string): string => `${sceneId}/${name}`;
  const writers = new Map<string, TakeWriter>();
  const writeTo =
    (takeId: string) =>
    (name: string, data: Blob): Promise<void> =>
      writes.write(`${pathOf(takeId)}/${name}`, data);
  const read = (takeId: string): Promise<StoredTake | null> =>
    readTake(
      async (name) =>
        writers.get(takeId)?.held(name) ??
        files.read(`${pathOf(takeId)}/${name}`),
    );

  const found: NewTake[] = [];
  const unusable: string[] = [];

  /** Offers the take of a folder, or notes why not. */
  async function find(takeId: string): Promise<void> {
    let take: FoundTake | string;
    try {
      take = offerOf(scene, takeId, await read(takeId));
    } catch (e) {
      take = e instanceof Error ? e.message : String(e);
    }
    if (typeof take === "string") {
      unusable.push(takeId);
      log.add("take unusable", { takeId, reason: take });
      return;
    }
    found.push(take.offer);
    log.add("take found", { takeId, ...take.facts });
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

  const named = scene.takes.map((take) => take.takeId);
  const { folders } = await files.list(sceneId);
  for (const takeId of [...folders].sort().reverse()) {
    if (!named.includes(takeId)) await find(takeId);
  }
  /** Every name a take of this scene ever had: none is given again. */
  const names = new Set([...folders, ...named]);

  const sceneFile = newestFile((text) =>
    writes.write(pathOf(SCENE_FILE), text),
  );
  const logFile = newestFile((text) => writes.write(pathOf(LOG_FILE), text));

  /** The files of one take, those that are not on the disk as they are held
   *  here. */
  async function filesOf(takeId: string): Promise<SceneFile[]> {
    const data = new Map<string, Blob>();
    for (const name of (await files.list(pathOf(takeId))).files) {
      const file = await files.read(`${pathOf(takeId)}/${name}`);
      if (file !== null) data.set(name, file);
    }
    for (const file of writers.get(takeId)?.unwritten() ?? []) {
      data.set(file.name, file.data);
    }
    return [...data].map(([name, file]) => ({
      path: `${takeId}/${name}`,
      data: file,
    }));
  }

  return {
    sceneId,
    scene,
    found,
    unusable,
    async begin(start) {
      const takeId = nameAfter(names);
      names.add(takeId);
      onTake();
      const writer = createTakeWriter(writeTo(takeId), start);
      try {
        await writer.flush();
      } catch (e) {
        writes.forget(pathOf(takeId));
        await files.remove(pathOf(takeId)).catch(() => undefined);
        throw e;
      }
      writers.set(takeId, writer);
      const { mimeType, sliceS, clocks, baseLatencyS, outputLatencyS } = start;
      const latencies = { baseLatencyS, outputLatencyS };
      const facts = { takeId, mimeType, sliceS, ...clocks, ...latencies };
      log.add("take started", facts);
      return liveTake(takeId, writer, log);
    },
    async save(takeId) {
      const writer = await writerOf(takeId);
      if (writer?.hasEnded === false) throw new Error("the take still runs");
      await writer?.flush();
    },
    read,
    saveScene: (next) => sceneFile.save(JSON.stringify(next)),
    saveLog: (text) => logFile.save(text),
    async takeFiles(without) {
      const { folders: now } = await files.list(sceneId);
      const takeIds = [...new Set([...now, ...writers.keys()])].sort();
      const wanted = takeIds.filter((takeId) => !without.has(takeId));
      return (await Promise.all(wanted.map(filesOf))).flat();
    },
    async purge({ scene: current, draft }, takeIds) {
      const stays = new Set(keptTakes(current).map((take) => take.takeId));
      if (draft !== null) stays.add(draft.takeId);
      const gone: string[] = [];
      for (const takeId of takeIds) {
        const writer = writers.get(takeId);
        const isLive = writer?.hasEnded === false;
        if (isLive || stays.has(takeId) || !names.has(takeId)) continue;
        await writer?.stop();
        // Without its start a folder is no take: one of which the rest is
        // not deleted any more is not offered again.
        await files.remove(`${pathOf(takeId)}/${START_FILE}`);
        await files.remove(pathOf(takeId));
        writers.delete(takeId);
        writes.forget(pathOf(takeId));
        gone.push(takeId);
      }
      return gone;
    },
    async flush() {
      for (const writer of writers.values()) {
        if (!writer.hasEnded) throw new Error("a take still runs");
        await writer.flush();
      }
      await sceneFile.flush();
      await logFile.flush();
    },
  };
}
