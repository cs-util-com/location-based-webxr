/**
 * Test-only: one device's storage of recorded scenes, opened by several
 * pages. A page writes through the real file seam onto the framework's
 * in-memory file system, and each change it makes there is a step at which
 * it can fail, wait or die: a file that appears empty, its content, each
 * file of a folder that is deleted. A page that dies lets go of its locks,
 * as a browser does. The takes are made up: bytes that count, and a phone
 * that slides along a line.
 */
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { MockOPFSDirectoryHandle } from "gps-plus-slam-app-framework/test-utils/browser-mocks";
import type { NewTake, TheaterScene } from "../theater-document";
import type { PoseTrack } from "../theater/pose-track";
import { sceneFilesIn, type SceneFiles } from "../theater/scene-files";
import { PLAY_FILE, playOf, SCENE_FILE } from "../theater/scene-folder";
import {
  createTheaterStore,
  type HeldScene,
  type SceneLocks,
  type TheaterStore,
} from "../theater/scene-store";
import type { StoredTake, TakeStart } from "../theater/take-files";
import { createTheaterLog, type TheaterLog } from "../theater/theater-log";

export interface TheaterPage {
  /** What the page itself has of the device. */
  readonly files: SceneFiles;
  readonly locks: { -readonly [K in keyof SceneLocks]: SceneLocks[K] };
  readonly store: TheaterStore;
  readonly log: TheaterLog;
  /** Every change so far: `create|write|remove <path>`. */
  readonly steps: string[];
  /** Every file it read. */
  readonly reads: string[];
  /** What the page was told of failed writes. */
  readonly troubles: (string | null)[];
  /** How often the browser was asked to keep the storage. */
  asked: number;
  /** What the browser answers to that. */
  persist: () => Promise<boolean>;
  /** What the page was told of the answer. */
  readonly keeps: boolean[];
  /** The page dies as it is about to take this step (0-based). */
  dieAt: number | null;
  /** Every step this matches fails; `create` has happened by then. */
  failOf: RegExp | null;
  /** Every file this matches cannot be read. */
  unreadable: RegExp | null;
  /** Every step this matches waits for `release`. */
  holdOf: RegExp | null;
  /** Lets go on what waits; only the steps that `of` matches when given, and
   *  then later ones still wait. */
  release(of?: RegExp): void;
  die(): void;
}

/** What a browser throws; the exception of jsdom is no `Error` here. */
const failure = (message: string, name: string): Error =>
  Object.assign(new Error(message), { name });

/** The time every page's clock shows, unless it is told another. */
const NOW_MS = Date.UTC(2026, 0, 2, 3, 4);

export function theaterBed() {
  const root = new MockOPFSDirectoryHandle("theater");
  const disk = sceneFilesIn(root);
  const held = new Map<string, () => void>();
  let tick = 0;

  function page(now: () => number = () => NOW_MS + tick++): TheaterPage {
    let isDead = false;
    let waiting: { readonly text: string; readonly go: () => void }[] = [];
    const mine = new Set<string>();
    const alive = (): void => {
      if (isDead) throw new Error("the page is gone");
    };
    async function step(text: string): Promise<void> {
      alive();
      if (self.dieAt !== null && self.steps.length >= self.dieAt) self.die();
      alive();
      self.steps.push(text);
      if (self.holdOf?.test(text)) {
        await new Promise<void>((go) => waiting.push({ text, go }));
        alive();
      }
      if (self.failOf?.test(text)) {
        throw failure("the disk is full", "QuotaExceededError");
      }
    }
    const files: SceneFiles = {
      async list(folder) {
        alive();
        return disk.list(folder);
      },
      async read(path) {
        alive();
        self.reads.push(path);
        if (self.unreadable?.test(path)) {
          throw failure("bad sector", "NotReadableError");
        }
        return disk.read(path);
      },
      async write(path, data) {
        if ((await disk.read(path)) === null) {
          await step(`create ${path}`);
          await disk.write(path, "");
        }
        await step(`write ${path}`);
        await disk.write(path, data);
      },
      async remove(path) {
        // The first one last: a browser promises no order.
        for (const name of [...(await disk.list(path)).files].reverse()) {
          await step(`remove ${path}/${name}`);
          await disk.remove(`${path}/${name}`);
        }
        await step(`remove ${path}`);
        await disk.remove(path);
      },
    };
    const request = async (
      name: string,
      _options: LockOptions,
      run: (lock: Lock | null) => unknown,
    ): Promise<unknown> => {
      await Promise.resolve();
      if (held.has(name)) return run(null);
      return new Promise((resolve) => {
        const letGo = (): void => {
          held.delete(name);
          mine.delete(name);
          resolve(undefined);
        };
        held.set(name, letGo);
        mine.add(name);
        void Promise.resolve(run({ name, mode: "exclusive" })).then(letGo);
      });
    };
    const log = createTheaterLog(new Date(NOW_MS), () => 0);
    const troubles: (string | null)[] = [];
    const keeps: boolean[] = [];
    const query = (): Promise<LockManagerSnapshot> =>
      Promise.resolve({
        held: [...held.keys()].map((name) => ({ name })),
        pending: [],
      });
    const locks = { request, query } as unknown as LockManager;
    const self: TheaterPage = {
      files,
      locks,
      log,
      troubles,
      keeps,
      store: createTheaterStore({
        files,
        locks,
        log,
        persist: () => {
          self.asked += 1;
          return self.persist();
        },
        onPersisted: (isKept) => keeps.push(isKept),
        onTrouble: (trouble) => troubles.push(trouble?.message ?? null),
        now,
        random: () => 0.5,
      }),
      steps: [],
      reads: [],
      asked: 0,
      persist: () => Promise.resolve(true),
      dieAt: null,
      failOf: null,
      unreadable: null,
      holdOf: null,
      release(of) {
        if (of === undefined) self.holdOf = null;
        const free = waiting.filter(({ text }) => of?.test(text) ?? true);
        waiting = waiting.filter((one) => !free.includes(one));
        for (const { go } of free) go();
      },
      die() {
        isDead = true;
        for (const name of mine) held.get(name)?.();
        self.release();
      },
    };
    return self;
  }
  return { page, disk };
}

/** The scene of a folder as its file has it; throws when a value of it is not
 *  usable. */
export async function storedScene(
  disk: Pick<SceneFiles, "read">,
  sceneId: string,
): Promise<TheaterScene> {
  const file = await disk.read(`${sceneId}/${PLAY_FILE}`);
  if (file === null) throw new Error("there is no play");
  return playOf(PLAY_FILE, await file.text(), (where) => {
    throw new Error(where);
  }).scene;
}

/** Puts `scene` into a folder as a page of before there was a `PLAY_FILE` left
 *  it; gives its text. */
export async function writeOldScene(
  disk: Pick<SceneFiles, "remove" | "write">,
  sceneId: string,
  scene: unknown,
): Promise<string> {
  const text = typeof scene === "string" ? scene : JSON.stringify(scene);
  await disk.remove(`${sceneId}/${PLAY_FILE}`);
  await disk.write(`${sceneId}/${SCENE_FILE}`, text);
  return text;
}

/** A disk that refuses the step with this number, counted from now on, and no
 *  other. */
export function refusing(step: number): RegExp {
  let taken = 0;
  return { test: () => taken++ === step } as unknown as RegExp;
}

/** The last scene, which nobody else has. */
export async function openLast({ store }: TheaterPage): Promise<HeldScene> {
  const opened = await store.openLast();
  if (opened === "busy") throw new Error("the scene is busy");
  return opened;
}

// ---- takes that nobody acted ----

export const startOf = (over: Partial<TakeStart> = {}): TakeStart => ({
  actorId: "king",
  startS: 4,
  againId: null,
  stand: { surfaceY: 0.45, startPoint: [1.5, -2] },
  mimeType: "audio/webm;codecs=opus",
  sliceS: 1,
  clocks: { voiceS: 12.5, poseMs: 60_000 },
  baseLatencyS: 0.01,
  outputLatencyS: null,
  ...over,
});

/** Frames a second: numbers that single precision holds as they are. */
const FRAMES = 4;

/** The track of the first `seconds` of a take, its first frame at 0. */
export function trackOf(seconds: number): PoseTrack {
  const times = Array.from({ length: seconds * FRAMES + 1 }, (_, i) =>
    i === 0 ? 0 : i / FRAMES,
  );
  const poseAt = (t: number): Pose => ({
    position: [t, 1.5, 0],
    rotation: [0, 0, 0, 1],
  });
  return { times, poses: times.map(poseAt) };
}

/** The n-th slice of a voice: bytes that count. */
export const sliceOf = (n: number): Blob =>
  new Blob([new Uint8Array([n, n + 1, n + 2])]);

/** The bytes of the first `slices` slices. */
export const voiceOf = (slices: number): number[] =>
  Array.from({ length: slices }, (_, n) => [n, n + 1, n + 2]).flat();

export const bytesOf = async (blob: Blob): Promise<number[]> => [
  ...new Uint8Array(await blob.arrayBuffer()),
];

/** What is heard and seen of a take. */
export async function playedOf(take: StoredTake | null): Promise<unknown> {
  return (
    take && {
      isWhole: take.isWhole,
      lengthS: take.recordedS,
      voice: await bytesOf(take.voice),
      frames: take.track.times.length,
    }
  );
}

/** A take of `slices` seconds, recorded to its end but not saved. */
export async function record(
  scene: HeldScene,
  slices: number,
  over: Partial<TakeStart> = {},
  movedFor = trackOf,
): Promise<NewTake> {
  const start = startOf(over);
  const live = await scene.begin(start);
  for (let n = 0; n < slices; n++) live.add(sliceOf(n), movedFor(n + 1));
  const clocks = { voiceS: 12.5 + slices, poseMs: 60_000 + slices * 1000 };
  const lengthS = live.end(slices, clocks, movedFor(slices));
  const { actorId, startS, againId } = start;
  return { takeId: live.takeId, actorId, startS, lengthS, againId };
}

/** `scene` with `take` in it. */
export const withTake = (
  scene: TheaterScene,
  take: NewTake,
  status: TheaterScene["takes"][number]["status"] = "kept",
): TheaterScene => ({ ...scene, takes: [...scene.takes, { ...take, status }] });

/** The entries of a page's log, without their times. */
export function logged(
  { log }: Pick<TheaterPage, "log">,
  kind?: string,
): Record<string, unknown>[] {
  const { pages } = JSON.parse(log.text()) as {
    pages: { entries: Record<string, unknown>[] }[];
  };
  return pages
    .at(-1)!
    .entries.filter((entry) => kind === undefined || entry["kind"] === kind)
    .map(({ at: _at, ...entry }) => entry);
}
