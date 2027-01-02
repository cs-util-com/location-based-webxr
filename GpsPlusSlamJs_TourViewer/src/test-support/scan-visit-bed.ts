/**
 * Test-only: one visit to the live splat page with a scan of this phone: the
 * real page, run, keeper, opening and scan over one browser's storage. Only
 * the picture, the trainer, the graphics card and the dialogs are stand-ins.
 */
import { handOverScan } from "gps-plus-slam-app-framework/storage/scan-handover";
import { vi } from "vitest";

import { createLiveOpening } from "../splat-live/live-opening.js";
import { mountLivePage } from "../splat-live/live-page.js";
import { createLiveScan } from "../splat-live/live-scan.js";
import { liveActions as A } from "../splat-live/live-slice.js";
import { saveRun } from "../splat-live/save-run.js";
import type { GpuProbe } from "../splat-trainer/trainer-adapter.js";
import type { keptBed } from "./kept-run-bed.js";
import { idle } from "./live-run-bed.js";
import { visit, type Visit } from "./live-visit-bed.js";
import { buildSyntheticRecording } from "./synthetic-recording.js";
import { fakeStage } from "./viewer-stage-fake.js";

export const SCANS = "splat-handover";
type Bed = ReturnType<typeof keptBed>;

const recordings = new Map<number, Promise<File>>();
/** A recording of so many photos, built once. */
export const recordingOf = (frames = 6): Promise<File> => {
  const known = recordings.get(frames);
  if (known !== undefined) return known;
  const made = buildSyntheticRecording({ frames }).then(({ file }) => file);
  recordings.set(frames, made);
  return made;
};

/** The recorder hands a scan over, whose zip is proven in `${id}.zip`. */
export async function handOver(
  bed: Bed,
  id: string,
  { at = 1000, tab = bed.tab(), frames = 6 } = {},
) {
  const zip = await recordingOf(frames);
  return handOverScan(
    tab.nav,
    { id, fileName: `${id}.zip`, zip },
    { now: () => at, timer: () => 0 },
  );
}

/** The files people chose for their scans, as the browser keeps them. */
export function fileShelf() {
  const kept = new Map<string, FileSystemFileHandle>();
  return {
    kept,
    recall: (id: string) => Promise.resolve((kept.get(id) as never) ?? null),
    forget: (id: string) => Promise.resolve(void kept.delete(id)),
    /** `allowed`: what the browser's question is answered with. */
    put(id: string, file: File, allowed: PermissionState = "granted") {
      kept.set(id, {
        ...{ kind: "file", name: `${id}.zip` },
        requestPermission: () => Promise.resolve(allowed),
        getFile: () => Promise.resolve(file),
      } as unknown as FileSystemFileHandle);
    },
  };
}

export interface ScanVisit extends Omit<Visit, "scanDone"> {
  /** The page's address after the path. */
  readonly search?: string;
  readonly files?: ReturnType<typeof fileShelf>;
  readonly gpu?: GpuProbe;
  readonly share?: (file: File) => Promise<unknown>;
  /** Of the tab, before anything looks into the storage. */
  readonly before?: (tab: ReturnType<Bed["tab"]>) => void;
}

/** A visit to the page; `settle` it before looking. */
export function scanVisit(
  bed: Bed,
  {
    search = "",
    files = fileShelf(),
    gpu = { kind: "ready" },
    share = () => Promise.resolve(),
    before,
    ...over
  }: ScanVisit = {},
) {
  const visiting = {
    ...bed,
    tab: () => {
      const tab = bed.tab();
      before?.(tab);
      return tab;
    },
  };
  /** Where the person saves: while it is full a chosen file is not written,
   *  and the zip goes to the downloads instead. */
  const disk = { full: false };
  const v = visit(visiting, {
    ...{ gpu, ...over },
    scanDone: (id) => scan.splatSaved(id),
  });
  const store = v.whole;
  // Not in the document: two pages would have the same ids there.
  const root = document.createElement("div");
  const page = mountLivePage(root, {
    store: {
      getState: () => store.getState().live,
      subscribe: (f) => store.subscribe(f),
      dispatch: store.dispatch,
    },
    viewer: () => store.getState().viewer,
    scan: () => store.getState().scan,
    onScan: (does) => void scan.use(does),
    clock: () => 1000,
    onFile: (file) => void opening.choose(file),
    onTrouble: () => opening.again(),
    onHome: () => void opening.leave(),
    onPlay: () => opening.play(),
    onLines() {},
    onSlide: (atM) => opening.slideTo(atM),
    ...{ onAr() {}, onCopyLog() {}, onPause: () => v.run.pause() },
    onContinue: () => v.run.goOn(),
    onChoose: (n) => v.run.choose(n),
    ...{
      onGoOn: () => void v.run.resume(),
      onEnough: () => v.run.goodEnough(),
      onSharpen: () => undefined,
      onSwitch: () => undefined,
    },
    onSave: () =>
      saveRun(v.run, v.log, (_blob, _name, _type, onWriteFailed) => {
        if (disk.full) onWriteFailed?.();
        return Promise.resolve(true);
      }),
    onExportFiles: () => Promise.reject(new Error("not here")),
    onExport: () => Promise.resolve(true),
  });
  const opening = createLiveOpening({
    ...{ win: window, root, store, page, log: v.log, run: () => v.run },
    make: () => Promise.resolve(v.run),
    ...{ keep: 2, canDraw: () => true, calm: () => false },
    probe: () => Promise.resolve(gpu),
    makeStage: () => fakeStage(),
  });
  const address = { search };
  const asked = new URLSearchParams(search).get("scan");
  const scan = createLiveScan(asked, {
    ...{ nav: v.tab.nav, files, store, log: v.log, opening, share },
    lookForRun: () => v.run.lookAgain(),
    runName: () => v.run.name(),
    address: {
      search: () => address.search,
      replace: (to) => void (address.search = to),
    },
    now: () => 0,
  });
  store.dispatch(A.probed(gpu.kind));
  store.dispatch(A.scanAsked(true));
  const ref = (name: string): HTMLElement => {
    const el = root.querySelector<HTMLElement>(`[data-ref="${name}"]`);
    if (el === null) throw new Error(`no ${name}`);
    return el;
  };
  const shows = (name: string): boolean =>
    ref(name).closest("[hidden]") === null;
  /** Until the page has nothing left to look at, to open or to read. */
  const settle = (): Promise<void> =>
    vi.waitFor(
      async () => {
        await idle();
        const { live, scan: its } = store.getState();
        const looks = ["looking", "opening"].includes(live.earlier);
        if (
          looks ||
          its.look === "looking" ||
          its.busy !== null ||
          live.sorting
        )
          throw new Error("the page still works");
        if (live.phase === "reading") throw new Error("it still reads");
      },
      { timeout: 8000, interval: 1 },
    );
  let left = false;
  return {
    ...{ v, page, scan, opening, files, address, ref, shows, settle, disk },
    live: () => store.getState().live,
    waiting: () => store.getState().scan,
    /** All that can be read on the page. */
    text: () =>
      [...root.querySelectorAll("h1, p, strong, span, button, a")]
        .filter((el) => el.closest("[hidden]") === null)
        .map((el) => el.textContent)
        .join(" | "),
    /** Taps what is there; throws where it is not. */
    async tap(name: string) {
      if (!shows(name)) throw new Error(`${name} is not there`);
      // The page takes no tap on what has only just come up.
      const clock = vi
        .spyOn(performance, "now")
        .mockReturnValue(1e9 + Math.random() * 1e12);
      ref(name).click();
      clock.mockRestore();
      await settle();
    },
    /** The page is gone, as when the browser kills it. */
    async dies() {
      await v.dies();
      this.leaves();
    },
    /** What is left of it in this process. */
    leaves() {
      if (left) return;
      left = true;
      scan.dispose();
      opening.dispose();
      page.dispose();
    },
  };
}
export type ScanPage = ReturnType<typeof scanVisit>;
