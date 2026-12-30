/**
 * Test-only: one browser's storage for the kept stretches, or for the live
 * page's kept run (`dirName`), opened by several tabs. A tab goes through the real draft store onto the
 * framework's in-memory file system, and every single change it makes there
 * (a file created empty, written, committed, removed) is a step at which it
 * can fail once, die, or be held. Every look at the disk (a file looked up,
 * a listing) can fail too, while the tab lives on. As real storage does, a
 * name that is not there is refused with `NotFoundError`, and any other
 * trouble with another error. Tabs share one lock manager; a tab that dies
 * lets go of its locks, as a browser does.
 */
import { MockOPFSDirectoryHandle } from "gps-plus-slam-app-framework/test-utils/browser-mocks";

import type { FinishedStretch } from "../splat-trainer/kept-job.js";
import type { KeptNavigator } from "../splat-trainer/kept-lock.js";
import type { StretchFacts } from "../splat-trainer/kept-records.js";
import type { WalkedLine } from "../splat-view/splat-package-format.js";
import { CENSUS, judged } from "./splat-trainer-fixtures.js";

export interface Tab {
  readonly nav: KeptNavigator;
  /** Every step taken: `create|write|close|remove <store key>`. */
  readonly steps: string[];
  /** The tab dies as it is about to take this step (0-based). */
  dieAt: number | null;
  /** This one step fails; later ones work. */
  failAt: number | null;
  /** Every step whose text this matches fails. */
  failOf: RegExp | null;
  /** A commit of a key this matches lands and then reports an error. */
  tornOf: RegExp | null;
  /** A file of a key this matches is there but cannot be opened. */
  unreadable: RegExp | null;
  /** A file of a key this matches opens, but its text cannot be read. */
  garbled: RegExp | null;
  /** Every look taken: `find <store key>` or `list`. */
  readonly looks: string[];
  /** From this look on (0-based) `failLooks` of them fail; later ones
   *  work. A listing breaks off after its first name. */
  failLookAt: number | null;
  failLooks: number;
  /** Every look whose text this matches fails. */
  failLookOf: RegExp | null;
  /** A step whose text this matches waits for `release`. */
  holdOf: RegExp | null;
  readonly release: () => void;
  readonly die: () => void;
}

const DIR = "splat-trainer";
const keyOf = (fileName: string): string =>
  decodeURIComponent(fileName.replace(/\.blob$/, ""));

/** Whether `dir` holds a file `name`. */
const holds = (dir: MockOPFSDirectoryHandle, name: string): Promise<boolean> =>
  dir.getFileHandle(name).then(
    () => true,
    () => false,
  );

/** `inner` as one tab sees it: each change passes `step` first. */
function gated(
  inner: MockOPFSDirectoryHandle,
  step: (text: string) => Promise<void>,
  alive: () => void,
  landed: (key: string) => void,
  opened: (key: string, file: File) => File,
  look: (text: string) => void,
): FileSystemDirectoryHandle {
  const file = (handle: FileSystemFileHandle, key: string) => ({
    getFile: async () => {
      alive();
      return opened(key, await handle.getFile());
    },
    createWritable: async () => {
      alive();
      const w = await handle.createWritable();
      return {
        write: async (data: Blob | string) => {
          await step(`write ${key}`);
          return w.write(data);
        },
        close: async () => {
          await step(`close ${key}`);
          await w.close();
          landed(key);
        },
        abort: () => w.abort(),
      };
    },
  });
  return {
    getDirectoryHandle: async (
      name: string,
      options?: FileSystemGetDirectoryOptions,
    ) => {
      alive();
      const next = await inner.getDirectoryHandle(name, options);
      return gated(
        next as unknown as MockOPFSDirectoryHandle,
        step,
        alive,
        landed,
        opened,
        look,
      );
    },
    getFileHandle: async (name: string, options?: FileSystemGetFileOptions) => {
      alive();
      const key = keyOf(name);
      if (options?.create !== true) look(`find ${key}`);
      else if (!(await holds(inner, name))) await step(`create ${key}`);
      return file(await inner.getFileHandle(name, options), key);
    },
    keys: async function* () {
      alive();
      let broken: Error | undefined;
      try {
        look("list");
      } catch (err) {
        broken = err as Error;
      }
      for await (const name of inner.keys()) {
        yield name;
        if (broken !== undefined) break;
      }
      if (broken !== undefined) throw broken;
    },
    removeEntry: async (name: string) => {
      await step(`remove ${keyOf(name)}`);
      if (!(await holds(inner, name))) {
        throw new DOMException("no such file", "NotFoundError");
      }
      return inner.removeEntry(name);
    },
  } as unknown as FileSystemDirectoryHandle;
}

export function keptBed(dirName: string = DIR) {
  const root = new MockOPFSDirectoryHandle("");
  const held = new Map<string, () => void>();

  const dir = async (): Promise<MockOPFSDirectoryHandle> => {
    const drafts = await root.getDirectoryHandle("drafts", { create: true });
    const found = await drafts.getDirectoryHandle(dirName, { create: true });
    return found as unknown as MockOPFSDirectoryHandle;
  };

  function tab(): Tab {
    let dead = false;
    let waiting: (() => void)[] = [];
    const mine = new Set<string>();
    const alive = (): void => {
      if (dead) throw new Error("the tab is gone");
    };
    const step = async (text: string): Promise<void> => {
      alive();
      const n = self.steps.length;
      if (self.dieAt !== null && n >= self.dieAt) self.die();
      alive();
      self.steps.push(text);
      if (self.holdOf?.test(text) === true) {
        await new Promise<void>((go) => waiting.push(go));
        alive();
      }
      if (n === self.failAt || self.failOf?.test(text) === true) {
        throw new DOMException("the disk is full", "QuotaExceededError");
      }
    };
    const landed = (key: string): void => {
      if (self.tornOf?.test(key) === true) throw new Error("no answer");
    };
    const broken = (): DOMException =>
      new DOMException("bad sector", "NotReadableError");
    const opened = (key: string, file: File): File => {
      if (self.unreadable?.test(key) === true) throw broken();
      return self.garbled?.test(key) === true
        ? Object.assign(file, { text: () => Promise.reject(broken()) })
        : file;
    };
    const look = (text: string): void => {
      const since = self.looks.length - (self.failLookAt ?? Infinity);
      self.looks.push(text);
      if (
        (since >= 0 && since < self.failLooks) ||
        self.failLookOf?.test(text) === true
      ) {
        throw broken();
      }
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
    const self: Tab = {
      nav: {
        storage: {
          getDirectory: () =>
            Promise.resolve(gated(root, step, alive, landed, opened, look)),
        },
        locks: {
          request,
          query: () =>
            Promise.resolve({
              held: [...held.keys()].map((name) => ({ name })),
              pending: [],
            }),
        } as unknown as LockManager,
      },
      steps: [],
      dieAt: null,
      failAt: null,
      failOf: null,
      tornOf: null,
      unreadable: null,
      garbled: null,
      looks: [],
      failLookAt: null,
      failLooks: 1,
      failLookOf: null,
      holdOf: null,
      release: () => {
        self.holdOf = null;
        const going = waiting;
        waiting = [];
        for (const go of going) go();
      },
      die: () => {
        dead = true;
        for (const name of [...mine]) held.get(name)?.();
      },
    };
    return self;
  }

  return {
    tab,
    /** Every store key on the disk, sorted. */
    keys: async (): Promise<string[]> => {
      const out: string[] = [];
      for await (const name of (await dir()).keys()) out.push(keyOf(name));
      return out.sort();
    },
    text: async (key: string): Promise<string | undefined> =>
      (await dir()).getStoredContentAsString(`${encodeURIComponent(key)}.blob`),
    write: async (key: string, text: string): Promise<void> => {
      (await dir()).setStoredContent(`${encodeURIComponent(key)}.blob`, text);
    },
  };
}

/** A recording's content key, as the reader makes one. */
export const RECORDING = `local-file:${"ab".repeat(16)}`;
/** The key of the n-th stretch. */
export const sk = (n: number): string => String(n).padStart(64, "0");

export const facts = (over: Partial<StretchFacts> = {}): StretchFacts => ({
  index: 0,
  fromM: 0,
  toM: 30,
  frames: 5,
  trainer: "gpu",
  attempt: 1,
  outcome: "finished",
  metrics: { atCameraDb: 29, heldOutDb: 23, photosUsed: 5 },
  judgement: judged("poor"),
  trainingS: 60,
  decision: null,
  madeBy: { page: "test", settings: { windowM: 30 } },
  ...over,
});

/** A finished stretch whose two files say `what`. */
export const finishedStretch = (
  what: string,
  over: Partial<StretchFacts> = {},
): FinishedStretch => ({
  ply: new Blob([`ply of ${what}`]),
  look: new Blob([`look of ${what}`]),
  facts: facts(over),
});

/** A plan of the given stretches, with a line broken once. */
export const planOf = (...stretches: string[]) => ({
  name: "walk.zip",
  census: CENSUS,
  stretches,
  line: [
    [
      { atM: 0, position: [0, 0, 0], look: [0, 0, -1] },
      { atM: 1.12, position: [1, 0, 0.5], look: [0.6, 0, -0.8] },
    ],
    [{ atM: 7.62, position: [7, 0, 3], look: [1, 0, 0] }],
  ] as WalkedLine,
});
