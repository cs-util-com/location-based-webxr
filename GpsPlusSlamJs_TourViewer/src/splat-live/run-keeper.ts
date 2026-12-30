/**
 * Keeps the live page's run in the browser's storage while it goes on: when a
 * splat is stored, one write after the other, the lock that keeps other tabs
 * away, and what the log and the page hear of it. No call here throws or
 * holds up the training; where nothing can be stored the run goes on without.
 *
 * @see run-keeper.ts.md
 */

import type { CheckedDraftFileStore } from "gps-plus-slam-app-framework/storage";
import { createKeyedChain } from "gps-plus-slam-app-framework/utils/keyed-chain";

import {
  type KeptNavigator,
  type TakenJob,
  takeJob,
} from "../splat-trainer/kept-lock.js";
import { within } from "../splat-viewer/time-limit.js";
import {
  findRun,
  type Found,
  type KeepOutcome,
  type KeptSplat,
  noteRun,
  removeRun,
  type StoredStart,
  sweep,
  writeSplat,
  writeStart,
} from "./kept-run.js";
import type { RunOver, RunStart } from "./kept-run-format.js";

const NAMESPACE = "splat-live";
/** One run is kept, so there is one lock. */
const LOCK = "run";
/** The newest splat is stored at most this often by itself, ms. */
const APART_MS = 60_000;
/** A storage that takes longer than this is told of, ms: 200 MB on a slow
 *  phone take less. What was asked of it is still waited for. */
const SILENT_MS = 60_000;
/** The page waits no longer than this for what it asks at its opening and
 *  before it goes on, ms. */
const ANSWER_MS = 5000;
/** A page that reloads can find its own old lock for a moment: so many looks,
 *  so far apart, ms. */
const LOOKS = 5;
const LOOK_AGAIN_MS = 400;

export interface RunKeeperDeps {
  readonly nav: KeptNavigator;
  readonly now: () => number;
  readonly log: (line: string) => void;
  /** The run's log so far. */
  readonly logText: () => string;
  /** Whether a crash would leave the newest stored splat, or lose the run. */
  readonly onKept: (kept: boolean) => void;
}

/** `held`: another tab works on a run. `unavailable`: nothing can be kept. */
export type Look = Found | { readonly kind: "held" | "unavailable" };

export interface RunKeeper {
  /** What an earlier visit left. A run that is found stays taken by this tab. */
  look(): Promise<Look>;
  /** A new run trains from now on. The one found stays on the disk until this
   *  one's first splat is there; one that was not found here is not replaced. */
  begin(start: RunStart): void;
  /** The run that was found goes on; resolves once that is noted, or cannot
   *  be. */
  goOn(): Promise<void>;
  /** The run that was found ends with the splat it has. */
  enough(): void;
  /** The newest splat; stored at once when it is the first or `now` is asked,
   *  else when the last one is a minute old. */
  splat(splat: KeptSplat, now?: "now"): void;
  /** Stores the newest splat if it is not yet. */
  flush(): void;
  /** The run was saved as a file: it goes from here for good. */
  saved(): Promise<void>;
}

const errorText = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);
const megabytes = (bytes: number): string => `${(bytes / 1e6).toFixed(1)} MB`;

const WHY: Readonly<Record<Exclude<KeepOutcome, "kept">, string>> = {
  "storage-failed": "the browser's storage is full or refuses",
  "not-allowed": "another version of this page keeps a run here",
  "another-run": "another run that was not saved lies here",
};

export function createRunKeeper(deps: RunKeeperDeps): RunKeeper {
  const { nav, now, log } = deps;
  const chain = createKeyedChain();
  let taken: Extract<TakenJob, { kind: "taken" }> | null = null;
  /** The run's start until it is on the disk, then where it lies. */
  let start: RunStart | null = null;
  let stored: StoredStart | null = null;
  /** The start of the run this tab was shown or stored: only that one may be
   *  replaced.
   *  Another tab can have left one since, that nobody here has seen. */
  let seen: string | null = null;
  let newest: KeptSplat | null = null;
  /** The one of them that is on the disk. */
  let onDisk: KeptSplat | null = null;
  let askedAt = -Infinity;
  /** A write of the newest splat waits for its turn. */
  let waiting = false;
  let over = false;

  let told: string | null = null;
  function lost(why: string): void {
    if (told !== why) log(`not stored: ${why}`);
    told = why;
    deps.onKept(false);
  }
  const took = (from: number): string =>
    `${((now() - from) / 1000).toFixed(1)} s`;

  /** Runs `step` once all before it have ended. */
  const queued = <T>(failed: T, step: () => Promise<T>): Promise<T> =>
    chain.run(LOCK, async () => {
      const silent = setTimeout(
        () => lost("the browser's storage does not answer"),
        SILENT_MS,
      );
      try {
        return await step();
      } catch (err) {
        lost(errorText(err));
        return failed;
      } finally {
        clearTimeout(silent);
      }
    });

  async function take(): Promise<CheckedDraftFileStore | "held" | "none"> {
    if (taken !== null) return taken.store;
    const got = await takeJob(nav, LOCK, NAMESPACE);
    if (got.kind !== "taken") return got.kind === "held" ? "held" : "none";
    taken = got;
    return got.store;
  }
  async function letGo(): Promise<void> {
    const had = taken;
    taken = null;
    await had?.letGo();
  }

  async function lookOnce(): Promise<Look> {
    const store = await take();
    if (store === "held") return { kind: "held" };
    if (store === "none") return { kind: "unavailable" };
    // What a crash left half done goes, before anything new is written.
    await sweep(store);
    const found = await findRun(store);
    if (found.kind !== "found") await letGo();
    return found;
  }

  /** The store with this run's start in it, or null. */
  async function ready(): Promise<CheckedDraftFileStore | null> {
    const store = await take();
    if (typeof store === "string") {
      lost(
        store === "held"
          ? "another tab keeps its run"
          : "this browser has no storage or no locks for it",
      );
      return null;
    }
    if (stored !== null) return store;
    if (start === null) return null;
    const from = now();
    stored = await writeStart(store, start);
    if (stored === null) {
      lost(WHY["storage-failed"]);
      return null;
    }
    log(
      `stored ${String(start.photos.length)} photos, ${megabytes(stored.startBytes)} in ${took(from)}`,
    );
    start = null;
    return store;
  }

  async function writeNewest(): Promise<void> {
    waiting = false;
    const splat = newest;
    if (splat === null || splat === onDisk || over) return;
    const store = await ready();
    if (store === null || stored === null) return;
    const from = now();
    const outcome = await writeSplat(
      store,
      stored,
      splat,
      deps.logText(),
      seen,
    );
    if (outcome !== "kept") return lost(WHY[outcome]);
    onDisk = splat;
    seen = stored.start;
    told = null;
    log(
      `stored the splat of step ${String(splat.step)}, ${megabytes(splat.ply.size)} in ${took(from)}`,
    );
    deps.onKept(true);
  }
  function ask(): void {
    askedAt = now();
    if (waiting) return;
    waiting = true;
    void queued(undefined, writeNewest);
  }

  const note = (change: Parameters<typeof noteRun>[2]): Promise<void> =>
    queued(undefined, async () => {
      if (taken === null || stored === null) return;
      const outcome = await noteRun(taken.store, stored, change);
      if (outcome !== "kept") lost(WHY[outcome]);
    });
  const inTime = <T>(work: Promise<T>): Promise<T | "late"> =>
    within(work, ANSWER_MS, () => false);

  return {
    async look() {
      for (let i = 1; ; i++) {
        const found = await inTime(
          queued<Look>({ kind: "unreadable" }, lookOnce),
        );
        if (found === "late") return { kind: "unreadable" };
        if (found.kind === "found") {
          ({ stored } = found.run);
          seen = stored.start;
          newest = onDisk = found.run.splat;
        }
        if (found.kind === "damaged") seen = found.start;
        if (found.kind !== "held" || i === LOOKS) return found;
        await new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_MS));
      }
    },
    begin(next) {
      over = false;
      newest = onDisk = null;
      askedAt = -Infinity;
      void queued(undefined, async () => {
        start = next;
        stored = null;
        await ready();
      });
    },
    async goOn() {
      await inTime(note((was) => ({ tries: was.tries + 1 })));
    },
    enough() {
      const ended: RunOver = "enough";
      void note(() => ({ over: ended, log: deps.logText() }));
    },
    splat(splat, at) {
      if (over) return;
      newest = splat;
      if (at === "now" || now() - askedAt >= APART_MS) ask();
    },
    flush() {
      if (newest !== onDisk) ask();
    },
    async saved() {
      over = true;
      await queued(undefined, async () => {
        const gone =
          taken === null ||
          stored === null ||
          (await removeRun(taken.store, stored));
        log(
          gone
            ? "saved, so nothing of it is stored any more"
            : "saved, but what is stored of it could not be deleted",
        );
        await letGo();
      });
    },
  };
}
