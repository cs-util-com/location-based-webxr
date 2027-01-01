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
  type FoundRun,
  type KeepOutcome,
  type KeptSplat,
  noteRun,
  removeRun,
  type StoredStart,
  sweep,
  writeRecording,
  writeSplat,
  writeStart,
} from "./kept-run.js";
import {
  type LeftOut,
  numberOf,
  plannedNumbers,
  type RunStart,
  withoutPhotos,
} from "./kept-run-format.js";
import { RUN_NAMESPACE } from "./stored-run.js";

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
/** The same once a run is known to lie there: every finished splat is read, 620
 *  MB for ten pieces, and nothing else brings an hour's work back. */
const RESTORE_MS = 180_000;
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
  /** Whether a crash would leave all splats as they are, or lose one. */
  readonly onKept: (kept: boolean) => void;
}

/** `held`: another tab works on a run. `unavailable`: nothing can be kept. */
export type Look = Found | { readonly kind: "held" | "unavailable" };

export interface RunKeeper {
  /** What an earlier visit left. A run that is found stays taken by this tab.
   *  `onRun`: one lies there, and is read now. */
  look(onRun?: () => void): Promise<Look>;
  /** A new run trains its first piece from now on. The one found stays on the
   *  disk until this one's first splat is there; one that was not found here is
   *  not replaced. `recording`: for the pieces that come after. */
  begin(start: RunStart, recording?: Blob): void;
  /** The run of one piece is over, and a longer one makes its splat sharper:
   *  the splats that come now are stored beside `first`. A run that was saved,
   *  so that nothing of it is stored any more, is stored anew. */
  sharpen(start: RunStart, first: KeptSplat): void;
  /** The run goes on with this piece, a new one or one that was found. */
  next(start: RunStart): void;
  /** The run goes on without this piece; what is stored of it goes. */
  leaveOut(piece: LeftOut): void;
  /** The run that was found goes on; resolves once that is noted, or cannot
   *  be. */
  goOn(): Promise<void>;
  /** The piece that was found ends with the splat it has. */
  enough(): void;
  /** The piece's newest splat; stored at once when it is the first or `now` is asked,
   *  else when the last one is a minute old. */
  splat(splat: KeptSplat, now?: "now"): void;
  /** One of the first splat and the sharper one is in a file, the other is not:
   *  both stay stored, with the photos. */
  savedOne(which: "first" | "sharper"): void;
  /** Stores every splat that is not yet. */
  flush(): void;
  /** All of the run is in files: it goes from here for good, after `first`,
   *  whatever came of that. */
  saved(first?: () => Promise<void>): Promise<void>;
}

const errorText = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);
const megabytes = (bytes: number): string => `${(bytes / 1e6).toFixed(1)} MB`;

const WHY: Readonly<Record<Exclude<KeepOutcome, "kept">, string>> = {
  "storage-failed": "the browser's storage is full or refuses",
  "not-allowed": "another version of this page keeps a run here",
  "another-run": "another run that was not saved lies here",
};

/** The newest splat of a run, in memory and on the disk. */
interface Newest {
  newest: KeptSplat | null;
  /** The one of them that is on the disk. */
  onDisk: KeptSplat | null;
}

/** One piece of the run, in memory and on the disk. */
interface Piece extends Newest {
  readonly number: number;
  /** Until it is on the disk. */
  start: RunStart | null;
  /** What takes its place once the piece is over; null when it has, or where
   *  the piece may still be made sharper. */
  small: RunStart | null;
  stored: StoredStart | null;
  /** Of the longer run that makes it sharper; null without one. */
  longer: Newest | null;
}

interface Run {
  readonly id: string;
  /** The numbers of all pieces it makes. */
  readonly plan: readonly number[];
  readonly pieces: Map<number, Piece>;
  readonly leftOut: LeftOut[];
  /** For the pieces that wait: not stored yet, on the disk, or given up. */
  recording: Blob | "stored" | null;
  /** The pieces that wait are read from the disk, so it must stay there. */
  readonly readsDisk: boolean;
}

/** A run of one piece can be made sharper once it is over: it keeps its
 *  photos. */
const smallOf = (start: RunStart): RunStart | null =>
  plannedNumbers(start).length > 1 ? withoutPhotos(start) : null;
const pieceOf = (start: RunStart): Piece => ({
  ...{ number: numberOf(start), start, small: smallOf(start) },
  ...{ stored: null, newest: null, onDisk: null, longer: null },
});
/** What of the piece trains now. */
const trains = (piece: Piece): Newest => piece.longer ?? piece;
const isStored = ({ newest, onDisk }: Newest): boolean => newest === onDisk;

/** The run that was found, as it lies on the disk. */
const runOf = ({ id, parts, leftOut, recording }: FoundRun): Run => ({
  id,
  plan: parts[0] === undefined ? [] : plannedNumbers(parts[0].start),
  pieces: new Map(
    parts.map(({ number, start, stored, splat, sharper }) => [
      number,
      {
        ...{ number, start: null, stored, newest: splat, onDisk: splat },
        small: splat.over === null ? smallOf(start) : null,
        longer: sharper && { newest: sharper, onDisk: sharper },
      },
    ]),
  ),
  leftOut: [...leftOut],
  ...{ recording: recording && "stored", readsDisk: recording !== null },
});

export function createRunKeeper(deps: RunKeeperDeps): RunKeeper {
  const { nav, now, log } = deps;
  const chain = createKeyedChain();
  let taken: Extract<TakenJob, { kind: "taken" }> | null = null;
  let run: Run | null = null;
  /** The piece that trains, or comes back. */
  let current: Piece | null = null;
  /** The run this tab was shown or stored: only that one may be replaced.
   *  Another tab can have left one since, that nobody here has seen. */
  let seen: string | null = null;
  let askedAt = -Infinity;
  /** A write of the newest splats waits for its turn. */
  let waiting = false;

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

  async function take(): Promise<
    CheckedDraftFileStore | "held" | "none" | "unanswered"
  > {
    if (taken !== null) return taken.store;
    const got = await takeJob(nav, LOCK, RUN_NAMESPACE);
    if (got.kind !== "taken")
      return got.kind === "unavailable" ? "none" : got.kind;
    taken = got;
    return got.store;
  }
  async function letGo(): Promise<void> {
    const had = taken;
    taken = null;
    await had?.letGo();
  }

  async function lookOnce(onRun: () => void): Promise<Look> {
    const store = await take();
    if (store === "held") return { kind: "held" };
    if (store === "none") return { kind: "unavailable" };
    // Another tab may have a run: nobody can tell.
    if (store === "unanswered") return { kind: "unreadable" };
    // What a crash left half done goes, before anything new is written.
    await sweep(store);
    const found = await findRun(store, onRun);
    if (found.kind !== "found") await letGo();
    return found;
  }

  /** The store, or null where there is none to write to. */
  async function open(): Promise<CheckedDraftFileStore | null> {
    const store = await take();
    if (typeof store !== "string") return store;
    lost(
      store === "held"
        ? "another tab keeps its run"
        : "this browser has no storage or no locks for it",
    );
    return null;
  }
  const kept = (r: Run) => [...r.pieces.values()];
  /** The starts that no record may name yet. */
  const spared = (r: Run): string[] =>
    kept(r).flatMap(({ stored }) => (stored === null ? [] : [stored.start]));
  const unstored = (r: Run) =>
    kept(r).filter(
      (p) => !isStored(p) || (p.longer !== null && !isStored(p.longer)),
    );
  /** Whether a piece has no splat on the disk but for `but`, so that only the
   *  recording could bring it back. */
  const waits = (r: Run, but?: number): boolean =>
    r.plan.some(
      (n) =>
        n !== but &&
        !r.leftOut.some((l) => l.number === n) &&
        (r.pieces.get(n)?.onDisk ?? null) === null,
    );

  /** The piece's start on the disk, the small one for a piece that is over;
   *  null when it could not be written. */
  async function startOf(
    store: CheckedDraftFileStore,
    piece: Piece,
    over: boolean,
  ): Promise<StoredStart | null> {
    if (over && piece.small !== null) {
      const small = await writeStart(store, piece.small);
      if (small !== null) {
        ({ start: piece.start, small: piece.small } = {
          start: null,
          small: null,
        });
        // The one with the photos stays named until the record is written.
        return (piece.stored = small);
      }
    }
    if (piece.stored !== null || piece.start === null) return piece.stored;
    const from = now();
    piece.stored = await writeStart(store, piece.start);
    if (piece.stored === null) return null;
    log(
      `stored ${String(piece.start.photos.length)} photos, ${megabytes(piece.stored.startBytes)} in ${took(from)}`,
    );
    piece.start = null;
    return piece.stored;
  }

  /** Stores the piece's newest splats, the longer run's after its first; why
   *  not, or null. */
  async function write(
    store: CheckedDraftFileStore,
    r: Run,
    piece: Piece,
  ): Promise<string | null> {
    const { longer } = piece;
    return (
      (await writeOne(store, r, piece, piece)) ??
      (longer && (await writeOne(store, r, piece, longer)))
    );
  }
  async function writeOne(
    store: CheckedDraftFileStore,
    r: Run,
    piece: Piece,
    its: Newest,
  ): Promise<string | null> {
    const splat = its.newest;
    if (splat === null || isStored(its)) return null;
    const start = await startOf(store, piece, splat.over !== null);
    if (start === null) return WHY["storage-failed"];
    const from = now();
    const outcome = await writeSplat(store, {
      ...{ id: r.id, number: piece.number, start, splat, leftOut: r.leftOut },
      ...{ more: waits(r, piece.number), log: deps.logText() },
      ...{ replaces: seen, spared: spared(r), longer: its !== piece },
    });
    if (outcome !== "kept") return WHY[outcome];
    its.onDisk = splat;
    seen = r.id;
    log(
      `stored the splat of step ${String(splat.step)}, ${megabytes(splat.ply.size)} in ${took(from)}`,
    );
    return null;
  }

  /** Gives the recording's place to a splat; false when it has none to give. */
  async function makeRoom(
    store: CheckedDraftFileStore,
    r: Run,
  ): Promise<boolean> {
    if (r.recording !== "stored" || r.readsDisk) return false;
    r.recording = null;
    log("the recording made room, so a crash would end the walk early");
    const outcome = await noteRun(
      store,
      r.id,
      () => ({ recording: null }),
      spared(r),
    );
    return outcome === "kept";
  }

  async function keepRecording(
    store: CheckedDraftFileStore,
    r: Run,
  ): Promise<void> {
    const { recording } = r;
    if (!(recording instanceof Blob) || !waits(r)) return;
    const from = now();
    const outcome = await writeRecording(store, r.id, recording, spared(r));
    // Asked once: it is large, and only the pieces that wait need it.
    r.recording = outcome === "kept" ? "stored" : null;
    log(
      outcome === "kept"
        ? `stored the recording, ${megabytes(recording.size)} in ${took(from)}`
        : `the recording is not stored: ${WHY[outcome]}`,
    );
  }

  async function writeNewest(): Promise<void> {
    waiting = false;
    const r = run;
    if (r === null || (unstored(r).length === 0 && seen !== r.id)) return;
    const store = await open();
    if (store === null) return;
    let why: string | null = null;
    // One that does not fit must not keep a smaller one out.
    for (const piece of unstored(r)) {
      let failed = await write(store, r, piece);
      if (failed === WHY["storage-failed"] && (await makeRoom(store, r)))
        failed = await write(store, r, piece);
      why ??= failed;
    }
    if (why !== null) return lost(why);
    told = null;
    deps.onKept(true);
    await keepRecording(store, r);
  }
  function ask(): void {
    askedAt = now();
    if (waiting) return;
    waiting = true;
    void queued(undefined, writeNewest);
  }

  /** Changes what is noted of the run, where it is on the disk. */
  const note = (
    change: (
      r: Run,
      store: CheckedDraftFileStore,
    ) => Promise<Parameters<typeof noteRun>[2]>,
  ): Promise<void> => {
    const r = run;
    return queued(undefined, async () => {
      if (taken === null || r === null || seen !== r.id) return;
      const { store } = taken;
      const outcome = await noteRun(
        store,
        r.id,
        await change(r, store),
        spared(r),
      );
      if (outcome !== "kept") lost(WHY[outcome]);
    });
  };
  const inTime = <T>(work: Promise<T>): Promise<T | "late"> =>
    within(work, ANSWER_MS, () => false);

  /** Puts the start of the current piece on the disk ahead of its splat. */
  const putStart = (r: Run, piece: Piece): Promise<void> =>
    queued(undefined, async () => {
      if (r.pieces.get(piece.number) !== piece) return;
      const place = await open();
      if (place === null) return;
      if ((await startOf(place, piece, false)) === null)
        lost(WHY["storage-failed"]);
    });
  const newRun = (start: RunStart, recording: Blob | null): Run => ({
    ...{ id: crypto.randomUUID(), plan: plannedNumbers(start) },
    ...{ pieces: new Map(), leftOut: [], recording, readsDisk: false },
  });
  function turnTo(r: Run, start: RunStart): void {
    const had = r.pieces.get(numberOf(start));
    current = had ?? pieceOf(start);
    askedAt = -Infinity;
    if (had !== undefined) return;
    r.pieces.set(current.number, current);
    void putStart(r, current);
  }

  return {
    async look(onRun) {
      let there = false;
      const named = (): void => {
        there = true;
        onRun?.();
      };
      for (let i = 1; ; i++) {
        const work = queued<Look>({ kind: "unreadable" }, () =>
          lookOnce(named),
        );
        let found = await inTime(work);
        if (found === "late" && there)
          found = await within(work, RESTORE_MS, () => false);
        if (found === "late") return { kind: "unreadable" };
        if (found.kind === "found") {
          run = runOf(found.run);
          seen = run.id;
          current =
            kept(run).find((p) => trains(p).onDisk?.over === null) ??
            kept(run).at(-1) ??
            null;
        }
        if (found.kind === "damaged") seen = found.id;
        if (found.kind !== "held" || i === LOOKS) return found;
        await new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_MS));
      }
    },
    begin(start, recording) {
      run = newRun(start, recording ?? null);
      turnTo(run, start);
    },
    sharpen(start, first) {
      if (run === null) {
        run = newRun(start, null);
        turnTo(run, start);
      }
      if (current === null) return;
      current.newest ??= first;
      current.longer ??= { newest: null, onDisk: null };
      if (unstored(run).length > 0) ask();
      askedAt = -Infinity;
    },
    next(start) {
      if (run !== null) turnTo(run, start);
    },
    leaveOut(piece) {
      if (run === null) return;
      run.pieces.delete(piece.number);
      run.leftOut.push(piece);
      void note((r) => {
        const leftOut = [...r.leftOut];
        const more = waits(r);
        return Promise.resolve((was) => ({
          ...{ leftOut, recording: more ? was.recording : null },
          parts: was.parts.filter((p) => p.number !== piece.number),
        }));
      });
      // It may have been the one that did not fit.
      if (told !== null) ask();
    },
    async goOn() {
      await inTime(
        note(() => Promise.resolve((was) => ({ tries: was.tries + 1 }))),
      );
    },
    enough() {
      const piece = current;
      if (piece === null) return;
      const its = trains(piece);
      if (its.newest === null) return;
      const was = isStored(its);
      its.newest = { ...its.newest, over: "enough" };
      // The disk has an older one or none, which must not pass for the last.
      if (!was) return ask();
      its.onDisk = its.newest;
      const { longer } = piece;
      void note(async (_, place) => {
        const start = await startOf(place, piece, true);
        return ({ parts }) => ({
          log: deps.logText(),
          parts: parts.map((p) => {
            if (p.number !== piece.number) return p;
            if (longer === null) return { ...p, ...start, over: "enough" };
            const { sharper } = p;
            return { ...p, sharper: sharper && { ...sharper, over: "enough" } };
          }),
        });
      });
    },
    splat(splat, at) {
      if (current === null) return;
      trains(current).newest = splat;
      if (at === "now" || now() - askedAt >= APART_MS) ask();
    },
    savedOne(which) {
      const piece = current;
      const its = which === "first" ? piece : piece?.longer;
      if (!piece || !its?.newest) return;
      const was = isStored(its);
      its.newest = { ...its.newest, saved: true };
      if (!was) return ask();
      its.onDisk = its.newest;
      void note(() =>
        Promise.resolve(({ parts }) => ({
          log: deps.logText(),
          parts: parts.map((p) => {
            if (p.number !== piece.number) return p;
            if (which === "first") return { ...p, saved: true };
            const { sharper } = p;
            return { ...p, sharper: sharper && { ...sharper, saved: true } };
          }),
        })),
      );
    },
    flush() {
      if (run !== null && unstored(run).length > 0) ask();
    },
    async saved(first) {
      const r = run;
      run = current = null;
      await queued(undefined, async () => {
        await inTime(first?.() ?? Promise.resolve()).catch((err: unknown) =>
          log(`the scan could not be let go: ${errorText(err)}`),
        );
        const gone =
          taken === null || r === null || (await removeRun(taken.store, r.id));
        if (gone && taken !== null && r !== null)
          for (const key of spared(r)) await taken.store.remove(key);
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
