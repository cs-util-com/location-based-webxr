/**
 * Brings a scan of this phone to its splat on the live page: looks for the
 * copy the recorder handed over, starts it by itself where that is allowed or
 * at a tap, and lets the copy go once its splat is in a file. It holds the
 * copy's lock; what the page shows of all this is in the store.
 *
 * @see live-scan.ts.md
 */

import type { KeptFileHandles } from "gps-plus-slam-app-framework/storage/kept-file-handles";
import {
  findScan,
  noteReplacedTold,
  removeScan,
  type ScanHandoverNavigator,
  type TakenScan,
  takeScan,
  withoutAskedScan,
} from "gps-plus-slam-app-framework/storage/scan-handover";
import { hasUnfinishedScan } from "gps-plus-slam-app-framework/storage/unfinished-scans";
import { createKeyedChain } from "gps-plus-slam-app-framework/utils/keyed-chain";

import type { RunLog } from "../splat-trainer/run-log.js";
import { within } from "../splat-viewer/time-limit.js";
import type { LiveOpening } from "./live-opening.js";
import { isOver, type LiveState } from "./live-slice.js";
import {
  automatic,
  scanActions as S,
  type ScanFound,
  type ScanState,
} from "./scan-slice.js";
import type { ScanAction } from "./scan-words.js";

/** The page waits no longer for the storage, ms: a phone reads the list of a
 *  large zip in less. */
const LOOK_MS = 10_000;
const NOTE_MS = 5000;

export interface LiveScanDeps {
  readonly nav: ScanHandoverNavigator;
  /** The files the scans were saved in. */
  readonly files: Pick<KeptFileHandles, "recall" | "forget">;
  readonly store: {
    getState(): { readonly live: LiveState; readonly scan: ScanState };
    dispatch(action: ReturnType<(typeof S)[keyof typeof S]>): unknown;
    subscribe(heard: () => void): () => void;
  };
  readonly log: Pick<RunLog, "fact" | "line">;
  readonly opening: Pick<LiveOpening, "choose">;
  /** Looks again for a run that another tab had, or left meanwhile. */
  readonly lookForRun: () => Promise<void>;
  /** The file name of the recording the run is made from. */
  readonly runName: () => string | null;
  /** Hands the recording over; rejects when that did not work. */
  readonly share: (file: File) => Promise<unknown>;
  /** The part of the page's address after the path. */
  readonly address: {
    readonly search: () => string;
    readonly replace: (search: string) => void;
  };
  readonly now: () => number;
}

export interface LiveScan {
  /** The person tapped what the page offers of the scan. */
  use(action: Exclude<ScanAction, "choose">): Promise<void>;
  /** Somebody came back to the page: another tab may have changed all of it.
   *  Nothing while the page works. */
  lookAgain(): Promise<void>;
  /** The splat made of this scan is whole in a file: its copy goes. */
  splatSaved(id: string): Promise<void>;
  dispose(): void;
}

type Trouble = NonNullable<ScanState["trouble"]>;

const megabytes = (bytes: number): string => `${(bytes / 1e6).toFixed(1)} MB`;
/** A page out of sight waits as long: its storage works all the same. */
const inTime = <T>(work: Promise<T>, ms: number): Promise<T | "late"> =>
  within(work, ms, () => false);

/** Looks for the scan at once; `asked`: the one the address asks for. */
export function createLiveScan(
  asked: string | null,
  deps: LiveScanDeps,
): LiveScan {
  const { nav, files, store, log, address, now } = deps;
  const live = (): LiveState => store.getState().live;
  const scan = (): ScanState => store.getState().scan;
  /** The copy the run is made from, or about to be. */
  let mine: TakenScan | null = null;
  let disposed = false;

  const chain = createKeyedChain();
  /** One step after the other: they share the copy's lock. */
  const queued = <T>(step: () => Promise<T>): Promise<T> =>
    chain.run("scan", step);

  async function letGo(): Promise<void> {
    const had = mine;
    mine = null;
    await had?.letGo();
  }

  /* ----- looking ----- */

  /** Without a copy that can be used the file is the way, by itself where it
   *  is known. */
  async function without(
    look: "damaged" | "gone" | "unreadable",
    id: string | null,
    fileName: string | null = null,
  ): Promise<ScanFound> {
    const kept = id === null ? null : await inTime(files.recall(id), NOTE_MS);
    const handle = kept === "late" ? null : kept;
    return {
      ...{ look, id, fileName: fileName ?? handle?.name ?? null },
      reopens: handle !== null,
    };
  }
  async function find(): Promise<ScanFound> {
    const { asked: wanted } = scan();
    const found = await inTime(findScan(nav, wanted), LOOK_MS);
    if (found === "late") return without("unreadable", wanted);
    switch (found.kind) {
      case "found": {
        const { id, fileName, handedAt, tries, replaced } = found.scan;
        if (wanted !== null && wanted !== id) {
          // Another one is no answer while the wanted one can still be opened.
          const file = await without("gone", wanted);
          if (file.reopens === true) return file;
        }
        return { look: "found", id, fileName, handedAt, tries, replaced };
      }
      case "none": {
        const unfinished = await inTime(hasUnfinishedScan(nav), LOOK_MS);
        return { look: "none", unfinished: unfinished === true };
      }
      case "damaged":
        return without("damaged", found.id, found.fileName);
      default:
        return without(found.kind, wanted);
    }
  }
  const look = (): Promise<void> =>
    queued(async () => {
      const found = await find();
      if (disposed) return;
      store.dispatch(S.looked(found));
      const { id, look: what, replaced, busy } = scan();
      const { phase, earlier } = live();
      if (what !== "found" || id === null || replaced === null) return;
      // Told by now, where the page shows it.
      if (busy === null && phase === "start" && earlier === "none")
        await inTime(noteReplacedTold(nav, id), NOTE_MS);
    });

  /* ----- making a splat of it ----- */

  async function take(
    id: string,
  ): Promise<Awaited<ReturnType<typeof takeScan>>> {
    const work = takeScan(nav, id);
    const got = await inTime(work, LOOK_MS);
    if (got !== "late") return got;
    void work.then((late) => (late.kind === "taken" ? late.letGo() : null));
    return { kind: "unreadable" };
  }
  /** Why the copy could not be taken; the page is told where to go then. */
  async function notTaken(
    kind: "held" | "gone" | "damaged" | "unreadable",
    id: string,
  ): Promise<Trouble | undefined> {
    log.line(`the scan could not be opened: ${kind}`);
    if (kind === "held") return "in-use";
    store.dispatch(S.looked(await without(kind, id, scan().fileName)));
    return undefined;
  }

  /** Whether the recording may still be opened once everything is loaded:
   *  what the person saw when it was asked for must be all there is. */
  const stillMay = (byItself: boolean): (() => boolean) => {
    const { earlier: seen } = live();
    return () => {
      const { earlier } = live();
      return earlier === "none" || (!byItself && earlier === seen);
    };
  };

  async function make(id: string, byItself: boolean) {
    const may = stillMay(byItself);
    const from = now();
    const got = await queued(() => take(id));
    if (got.kind !== "taken") return notTaken(got.kind, id);
    await letGo();
    mine = got;
    log.fact(
      `scan of ${megabytes(got.scan.sizeBytes)}: its copy was written in ${(got.scan.writeMs / 1000).toFixed(1)} s and found in ${((now() - from) / 1000).toFixed(1)} s, try ${String(got.scan.tries + 1)}`,
    );
    // Before the graphics card is touched, for the case that this ends the
    // page.
    const noted = (await queued(() => inTime(got.noteTry(), NOTE_MS))) === true;
    if (noted) store.dispatch(S.tried());
    else log.line("the try could not be noted");
    // Without the note every visit would start it again.
    if (noted || !byItself)
      await deps.opening.choose(got.file, { scan: id, may });
    return undefined;
  }

  /** From the person's own file, which may ask for permission. */
  async function reopen(id: string): Promise<Trouble | undefined> {
    const may = stillMay(false);
    let file: File;
    try {
      const handle = await files.recall(id);
      const allowed = await handle?.requestPermission?.({ mode: "read" });
      if (handle === null || (allowed ?? "granted") !== "granted")
        return "no-file";
      file = await handle.getFile();
    } catch (err) {
      log.line(`the scan's file did not open: ${String(err)}`);
      return "no-file";
    }
    await deps.opening.choose(file, { scan: id, may });
    return undefined;
  }

  /* ----- letting it go ----- */

  function unask(id: string): void {
    if (scan().asked !== id) return;
    address.replace(withoutAskedScan(address.search()));
    store.dispatch(S.unasked());
  }
  /** Deletes the copy; false where something of it is left. */
  const remove = (id: string): Promise<boolean> =>
    queued(async () => {
      const work = mine?.scan.id === id ? mine.remove() : removeScan(nav, id);
      if ((await inTime(work, LOOK_MS)) !== true) return false;
      if (mine?.scan.id === id) await letGo();
      await inTime(files.forget(id), NOTE_MS);
      return true;
    });

  async function drop(id: string): Promise<Trouble | undefined> {
    if (!(await remove(id))) return "not-removed";
    log.line("the scan was removed");
    unask(id);
    await look();
    return undefined;
  }

  async function shareIt(id: string): Promise<Trouble | undefined> {
    const got = await queued(() => take(id));
    if (got.kind !== "taken") return notTaken(got.kind, id);
    try {
      await deps.share(got.file);
      return undefined;
    } catch (err) {
      log.line(`the recording could not be shared: ${String(err)}`);
      return "not-shared";
    } finally {
      await got.letGo();
    }
  }

  /** One thing at a time, and what came of it. */
  async function busyWith(
    what: NonNullable<ScanState["busy"]>,
    work: (id: string) => Promise<Trouble | undefined>,
  ): Promise<void> {
    const { busy, id } = scan();
    if (busy !== null || id === null) return;
    store.dispatch(S.began(what));
    const trouble = await work(id);
    if (!disposed) store.dispatch(S.done(trouble));
  }

  /** The asked scan, where its copy cannot be used and the file the person
   *  chose instead can be the scan's; null for one with another name. */
  function chosenFor(): string | null {
    const { asked: wanted, look: what, fileName } = scan();
    if (what !== "gone" && what !== "damaged") return null;
    // An earlier run that goes on is none of it.
    if (live().back !== null) return null;
    return fileName === null || fileName === deps.runName() ? wanted : null;
  }
  const follow = (): void => {
    if (disposed) return;
    if (scan().mayStart) {
      const what = automatic(live(), scan());
      if (what === "wait") return;
      store.dispatch(S.startSpent());
      if (what === "start") void busyWith("opening", (id) => make(id, true));
      return;
    }
    const { phase, scan: its } = live();
    // No run came of it, or another recording took that run's place.
    if (mine !== null && scan().busy === null && its !== mine.scan.id)
      void letGo();
    // From now on a reload finds the run, and must not ask for the scan.
    const made = phase === "training" ? (its ?? chosenFor()) : null;
    if (made !== null) unask(made);
  };
  const unsubscribe = store.subscribe(follow);
  store.dispatch(S.visited(asked));
  void look();

  return {
    use(action) {
      switch (action) {
        case "make":
          return busyWith("opening", (id) => make(id, false));
        case "reopen":
          return busyWith("opening", reopen);
        case "remove":
          return busyWith("removing", drop);
        case "share":
          return busyWith("sharing", shareIt);
      }
    },
    async lookAgain() {
      const { look: what, busy } = scan();
      const { phase, sorting, earlier, open } = live();
      if (busy !== null || what === "looking" || sorting) return;
      if (phase !== "start" && phase !== "returned" && !isOver(live())) return;
      // One that was left since must not be replaced unseen. A saved splat has
      // the picture for itself.
      if ((earlier === "held" || earlier === "none") && open === "run")
        await deps.lookForRun();
      await look();
    },
    async splatSaved(id) {
      const gone = await remove(id);
      log.line(
        gone
          ? "the scan's splat is saved, so its copy is gone"
          : "the scan's splat is saved, but its copy could not be deleted",
      );
      if (gone) unask(id);
      void look();
    },
    dispose() {
      disposed = true;
      unsubscribe();
      void letGo();
    },
  };
}
