/**
 * The files of one take: what lies in its folder, how it is read back after
 * whatever ended it, and how it is written while it is recorded. The voice
 * comes in slices of about a second; each is written with the movement that
 * goes with it, one file after the other, so that what is there up to any
 * moment is a whole beginning of the take. The way of a figure that is led comes
 * behind its slice, so that no voice waits for it.
 *
 * Sidecar: `take-files.ts.md`.
 */

import {
  isFiniteNumber,
  isJsonObject,
} from "gps-plus-slam-app-framework/utils/json-guards";
import { linksIn, SHORTEST_TAKE_S, type NewTake } from "../theater-document";
import type { FigureStand } from "./figure-place";
import type { StoredLed } from "./led-figure";
import { decodeLedTrack, encodeLedTrack, type LedTrack } from "./led-track";
import {
  decodePoseTrack,
  encodePoseTrack,
  PAUSE_S,
  type PoseTrack,
} from "./pose-track";

/** Both clocks, read at one moment. `null`: not known. */
export interface Clocks {
  /** The clock of the sound, seconds. */
  readonly voiceS: number | null;
  /** The page's clock, which the poses are timed by. */
  readonly poseMs: number | null;
}

/** What has to be known to place a take that was cut off. */
export interface TakeStart extends Pick<
  NewTake,
  "continuesId" | "leftAtS" | "joint" | "isLed"
> {
  readonly actorId: string;
  /** Seconds in the scene. */
  readonly startS: number;
  readonly againId: string | null;
  /** Where its figure stands. Played back from here, never from the rule
   *  that found it, which may change. */
  readonly stand: FigureStand;
  readonly mimeType: string;
  /** How long a slice of voice was asked to be. */
  readonly sliceS: number;
  readonly clocks: Clocks;
  /** What the browser says about the way to the ear; not applied. */
  readonly baseLatencyS: number | null;
  readonly outputLatencyS: number | null;
}

/** What closes a take: with it, all of the take is there. */
interface TakeEnd {
  /** How long the recording is, seconds; `lengthS` in the file. How long the
   *  take is in the scene is not said here. */
  readonly recordedS: number;
  readonly voiceChunks: number;
  readonly poseChunks: number;
  /** Only of a take whose figure was led. */
  readonly ledChunks?: number;
}

/** A take as it can be played. */
export interface StoredTake extends TakeEnd {
  readonly start: TakeStart;
  /** Whether the recording ended by itself and all of it is there, but for the
   *  way of a figure that was led: a take is worth more than that. */
  readonly isWhole: boolean;
  readonly voice: Blob;
  readonly track: PoseTrack;
  /** The way of its figure when that was led. */
  readonly led?: StoredLed;
}

export const START_FILE = "take-start.json";
export const END_FILE = "take.json";
const poseFile = (n: number): string => `pose-${n}.f32`;
const ledFile = (n: number): string => `led-${n}.f32`;
const LED_FILE = /^led-\d+\.f32$/;
const VOICE_FILE = /^voice-(\d+)\.(webm|mp4|ogg|bin)$/;
export const isVoiceFile = (name: string): boolean => VOICE_FILE.test(name);
export const isPoseFile = (name: string): boolean =>
  /^pose-\d+\.f32$/.test(name);
/** Of the phone or of a figure that was led. */
export const isMovementFile = (name: string): boolean =>
  isPoseFile(name) || LED_FILE.test(name);
/** Whether a file of this name is one of a take. A browser keeps others
 *  beside a file while it writes it. */
export const isTakeFile = (name: string): boolean =>
  name === START_FILE ||
  name === END_FILE ||
  isVoiceFile(name) ||
  isMovementFile(name);
function voiceFile(n: number, mimeType: string): string {
  const kind = /^audio\/(webm|mp4|ogg)\b/.exec(mimeType)?.[1] ?? "bin";
  return `voice-${n}.${kind}`;
}

// ---- reading ----

const orNull = (v: unknown): number | null => (isFiniteNumber(v) ? v : null);

function parseStand(value: unknown): FigureStand | null {
  if (!isJsonObject(value) || !Array.isArray(value["startPoint"])) return null;
  const { surfaceY } = value;
  const [x, z] = value["startPoint"] as unknown[];
  if (!isFiniteNumber(surfaceY)) return null;
  if (!isFiniteNumber(x) || !isFiniteNumber(z)) return null;
  return { surfaceY, startPoint: [x, z] };
}

function parseStart(value: unknown): TakeStart | null {
  if (!isJsonObject(value) || value["version"] !== 1) return null;
  const { actorId, startS, againId, mimeType, sliceS, clocks } = value;
  const stand = parseStand(value["stand"]);
  if (typeof actorId !== "string" || !isFiniteNumber(startS)) return null;
  if (typeof mimeType !== "string" || stand === null) return null;
  const { voiceS, poseMs } = isJsonObject(clocks) ? clocks : {};
  const { continuesId, leftAtS, joint } = value;
  return {
    actorId,
    startS,
    againId: typeof againId === "string" ? againId : null,
    ...linksIn({ continuesId, leftAtS, joint }, ""),
    ...(value["isLed"] === true && { isLed: true }),
    stand,
    mimeType,
    sliceS: isFiniteNumber(sliceS) && sliceS > 0 ? sliceS : 1,
    clocks: { voiceS: orNull(voiceS), poseMs: orNull(poseMs) },
    baseLatencyS: orNull(value["baseLatencyS"]),
    outputLatencyS: orNull(value["outputLatencyS"]),
  };
}

function parseEnd(value: unknown): TakeEnd | null {
  if (!isJsonObject(value) || value["version"] !== 1) return null;
  const { lengthS, voiceChunks, poseChunks, ledChunks } = value;
  return isFiniteNumber(lengthS) &&
    isFiniteNumber(voiceChunks) &&
    isFiniteNumber(poseChunks)
    ? {
        ...{ recordedS: lengthS, voiceChunks, poseChunks },
        ...(isFiniteNumber(ledChunks) && { ledChunks }),
      }
    : null;
}

/** `null` for a file that is not there. */
type ReadFile = (name: string) => Promise<Blob | null>;

/** The value in a file; `null` when there is none or it is cut off. */
async function readJson(read: ReadFile, name: string): Promise<unknown> {
  const text = (await (await read(name))?.text()) ?? "";
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/** The files 0, 1, 2 ... up to the first that is missing or not `usable`. */
async function readRun(
  read: ReadFile,
  nameOf: (n: number) => string,
  usable: (file: Blob) => boolean,
): Promise<Blob[]> {
  const run: Blob[] = [];
  for (;;) {
    const file = await read(nameOf(run.length));
    if (file === null || !usable(file)) return run;
    run.push(file);
  }
}

/** The longest beginning of `files` that is one track. A beginning can be read
 *  when each file in it can, so it is found by halving: a take may have
 *  thousands of files. */
function longestTrack(files: readonly ArrayBuffer[]): {
  readonly track: PoseTrack;
  readonly poseChunks: number;
} {
  let longest = { track: { times: [], poses: [] } as PoseTrack, poseChunks: 0 };
  let most = files.length;
  // Mostly all of them can be read: that is tried first.
  let n = most;
  while (longest.poseChunks < most) {
    try {
      longest = { track: decodePoseTrack(files.slice(0, n)), poseChunks: n };
    } catch {
      most = n - 1;
    }
    n = Math.ceil((longest.poseChunks + most) / 2);
  }
  return longest;
}

/** How long a take without an end is: up to the last frame that came with
 *  its last slice of voice, or else as long as its slices were asked to be. */
function lengthOf(
  voiceChunks: number,
  sliceS: number,
  poses: readonly ArrayBuffer[],
): number {
  const last = poses[voiceChunks - 1];
  const at = (n: number): number =>
    decodePoseTrack(poses.slice(0, n)).times.at(-1) ?? 0;
  const heard =
    last !== undefined && last.byteLength > 0
      ? at(voiceChunks)
      : Math.max(at(poses.length), voiceChunks * sliceS);
  return Math.max(SHORTEST_TAKE_S, heard);
}

/** The movement of a take, up to the first hole in it. */
async function readPoses(read: ReadFile) {
  const files = await readRun(read, poseFile, () => true);
  const poses = await Promise.all(files.map((file) => file.arrayBuffer()));
  return { poses, ...longestTrack(poses) };
}

/** The way of a figure that was led, as far as it is there; nothing for any
 *  other take. Never rejects: a file that the disk does not give is a hole in
 *  it, and the voice is not kept back for that. */
async function readLed(
  read: ReadFile,
  {
    start,
    track,
    recordedS,
  }: Pick<StoredTake, "start" | "track" | "recordedS">,
  end: TakeEnd | null,
): Promise<Pick<StoredTake, "led" | "ledChunks">> {
  if (!start.isLed) return {};
  const files: ArrayBuffer[] = [];
  for (;;) {
    try {
      const file = await read(ledFile(files.length));
      // The writer leaves an empty one only where its write failed.
      if (file === null || file.size === 0) break;
      files.push(await file.arrayBuffer());
    } catch {
      break;
    }
  }
  const { track: way, ledChunks } = decodeLedTrack(files);
  const neededS = Math.min(recordedS, track.times.at(-1) ?? 0) - PAUSE_S;
  const isShort =
    ledChunks < (end?.ledChunks ?? 0) ||
    (way.times.at(-1) ?? -Infinity) < neededS;
  return { led: { track: way, isShort }, ledChunks };
}

/** Where the figure of a take stands and how it moves. */
export type StoredMovement = Pick<
  StoredTake,
  "start" | "recordedS" | "track" | "led"
>;

/**
 * The same as `readTake` gives, without the voice, which is neither read nor
 * looked through. `null` also for a take that has none: it cannot be played.
 */
export async function readMovement(
  read: ReadFile,
): Promise<StoredMovement | null> {
  const start = parseStart(await readJson(read, START_FILE));
  if (start === null) return null;
  const voice = await read(voiceFile(0, start.mimeType));
  if (voice === null || voice.size === 0) return null;
  const end = parseEnd(await readJson(read, END_FILE));
  const { track } = await readPoses(read);
  const endS = end?.recordedS ?? track.times.at(-1) ?? 0;
  const recordedS = Math.max(SHORTEST_TAKE_S, endS);
  const moved = { start, track, recordedS };
  const { led } = await readLed(read, moved, end);
  return { ...moved, ...(led && { led }) };
}

/**
 * The take in a folder, or `null` when nothing says whose it is. Without an
 * end it is what the first files hold up to the first hole. Rejects when a
 * file is there but the disk does not give it.
 */
export async function readTake(read: ReadFile): Promise<StoredTake | null> {
  const start = parseStart(await readJson(read, START_FILE));
  if (start === null) return null;
  const { mimeType, sliceS } = start;
  const end = parseEnd(await readJson(read, END_FILE));
  const voices = await readRun(
    read,
    (n) => voiceFile(n, mimeType),
    (file) => file.size > 0,
  );
  const { poses, track, poseChunks } = await readPoses(read);
  const voiceChunks = voices.length;
  const isWhole =
    end !== null &&
    voiceChunks >= end.voiceChunks &&
    poseChunks >= end.poseChunks;
  const recordedS = isWhole
    ? Math.max(SHORTEST_TAKE_S, end.recordedS)
    : lengthOf(voiceChunks, sliceS, poses.slice(0, poseChunks));
  return {
    start,
    isWhole,
    recordedS,
    voiceChunks,
    poseChunks,
    voice: new Blob(voices, { type: mimeType }),
    track,
    ...(await readLed(read, { start, track, recordedS }, end)),
  };
}

// ---- writing ----

interface TakeFile {
  readonly name: string;
  readonly data: Blob;
}

const jsonFile = (name: string, value: object): TakeFile => ({
  name,
  data: new Blob([JSON.stringify({ version: 1, ...value })]),
});

/** `take.json`. */
const endFileOf = ({ recordedS, ...chunks }: TakeEnd): TakeFile =>
  jsonFile(END_FILE, { lengthS: recordedS, ...chunks });

/**
 * The files of a take of whose recording only the first `recordedS` seconds
 * are in the scene, without the slices of voice that begin behind that. What is left is a whole take. The
 * movement stays: the figure goes over into the next take with it.
 */
export async function cutFiles(
  files: readonly TakeFile[],
  recordedS: number,
): Promise<readonly TakeFile[]> {
  const read: ReadFile = (name) =>
    Promise.resolve(files.find((file) => file.name === name)?.data ?? null);
  const start = parseStart(await readJson(read, START_FILE));
  // Nobody knows how long a slice is: it is no take that can be played.
  if (start === null) return files;
  const isBehind = ({ name }: TakeFile): boolean =>
    Number(VOICE_FILE.exec(name)?.[1] ?? -1) * start.sliceS >= recordedS;
  const left = files.filter((file) => !isBehind(file));
  if (left.length === files.length) return files;
  const end = parseEnd(await readJson(read, END_FILE));
  const voiceChunks = left.filter(({ name }) => isVoiceFile(name)).length;
  return left.map((file) =>
    file.name === END_FILE && end !== null
      ? endFileOf({ ...end, recordedS, voiceChunks })
      : file,
  );
}

/** The files of one take on their way to the disk. */
export interface TakeWriter {
  readonly start: TakeStart;
  /** The start as it really was. Written before any slice that comes later. */
  restart(now: Pick<TakeStart, "stand" | "clocks" | "joint" | "isLed">): void;
  readonly hasEnded: boolean;
  readonly voiceChunks: number;
  /** A slice of the voice and the track so far, with the way of a figure that
   *  is led. A slice without a sound in it leaves the movement to the next
   *  one. */
  add(voice: Blob, track: PoseTrack, led?: LedTrack): void;
  /** The recording is over; what is still missing of `track` and `led` is
   *  taken too. */
  end(recordedS: number, track: PoseTrack, led?: LedTrack): void;
  /** Resolves when all there is so far has been written. Rejects with the
   *  first failure, and when it was stopped before that; the next call goes on
   *  from there. A file of the way of a led figure that fails is passed over,
   *  tried again behind all others, and only then it rejects. */
  flush(): Promise<void>;
  /** All but files of the way of a led figure is written. */
  readonly lacksOnlyWay: boolean;
  /** The file as it is held here; `null` once all is written. */
  held(name: string): Blob | null;
  /** What has not been written. */
  unwritten(): readonly TakeFile[];
  /** Writes nothing until `goOn`; resolves when a write that runs has
   *  ended. */
  stop(): Promise<void>;
  /** `flush` writes again. */
  goOn(): void;
}

/**
 * Writes the start `first` at the first `flush` and then the slices as they
 * come. `write` writes one whole file. `stored` is a take that was cut off: its
 * files are there, only its end is missing.
 */
export function createTakeWriter(
  write: (name: string, data: Blob) => Promise<void>,
  first: TakeStart,
  stored: TakeEnd | null = null,
): TakeWriter {
  let start = first;
  const files: TakeFile[] = [];
  let written = 0;
  /** Files that could not be written and that nothing else waits for. */
  const passed: TakeFile[] = [];
  let voiceChunks = stored?.voiceChunks ?? 0;
  let poseChunks = stored?.poseChunks ?? 0;
  let posesTaken = 0;
  let ledChunks = stored?.ledChunks ?? 0;
  let ledTaken = 0;
  let recordedS: number | null = stored?.recordedS ?? null;
  let isStopped = false;
  let running: Promise<void> | null = null;

  const endFile = (length: number): TakeFile =>
    endFileOf({
      ...{ recordedS: length, voiceChunks, poseChunks },
      ...(start.isLed && { ledChunks }),
    });

  async function writeAll(): Promise<void> {
    // Lets `flush` note that this runs before it can end.
    await Promise.resolve();
    try {
      for (;;) {
        const isRest = written === files.length;
        const file = files[written] ?? passed[0];
        if (file === undefined) break;
        if (isStopped) throw new Error("the take is being deleted");
        try {
          await write(file.name, file.data);
        } catch (e) {
          if (!LED_FILE.test(file.name)) throw e;
          if (!isRest) passed.push(file);
          // A slice that came meanwhile is written first.
          else if (written < files.length) continue;
          else throw e;
        }
        if (isRest) passed.shift();
        else written += 1;
      }
      if (recordedS === null) return;
      // All of it can be read from the disk now.
      files.length = 0;
      written = 0;
    } finally {
      running = null;
    }
  }

  function flush(): Promise<void> {
    if (written === files.length && passed.length === 0) {
      return Promise.resolve();
    }
    running ??= writeAll();
    return running;
  }

  function takePoses(track: PoseTrack): void {
    const data = new Blob([encodePoseTrack(track, posesTaken)]);
    files.push({ name: poseFile(poseChunks), data });
    poseChunks += 1;
    posesTaken = track.times.length;
  }

  /** Never throws: the recorder has just handed over a second of voice. */
  function takeLed(led: LedTrack | undefined): void {
    if (!start.isLed || led === undefined) return;
    try {
      const data = new Blob([encodeLedTrack(led, ledTaken)]);
      // An empty file would be the end of the way for whoever reads it.
      if (data.size === 0) return;
      files.push({ name: ledFile(ledChunks), data });
      ledChunks += 1;
      ledTaken = led.times.length;
    } catch {
      // The next slice takes these frames along.
    }
  }

  files.push(
    stored === null ? jsonFile(START_FILE, start) : endFile(stored.recordedS),
  );

  return {
    get start() {
      return start;
    },
    restart(now) {
      start = { ...start, ...now };
      files.push(jsonFile(START_FILE, start));
    },
    get hasEnded() {
      return recordedS !== null;
    },
    get voiceChunks() {
      return voiceChunks;
    },
    add(voice, track, led) {
      if (voice.size === 0) return;
      // The movement first: a slice of voice that is there has its own.
      takePoses(track);
      const name = voiceFile(voiceChunks, start.mimeType);
      files.push({ name, data: voice });
      voiceChunks += 1;
      takeLed(led);
      // A slice that comes after the end belongs to the take all the same.
      if (recordedS !== null) files.push(endFile(recordedS));
    },
    end(length, track, led) {
      if (track.times.length > posesTaken) takePoses(track);
      takeLed(led);
      recordedS = length;
      files.push(endFile(length));
    },
    flush,
    get lacksOnlyWay() {
      return written === files.length && passed.length > 0;
    },
    held: (name) =>
      files.filter((file) => file.name === name).at(-1)?.data ?? null,
    unwritten: () => [...passed, ...files.slice(written)],
    async stop() {
      isStopped = true;
      await running?.catch(() => undefined);
    },
    goOn() {
      isStopped = false;
    },
  };
}
