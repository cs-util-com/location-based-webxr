// @vitest-environment jsdom
/**
 * Why these tests matter: opening a saved splat is the one tap on this page
 * that could lose a quarter of an hour's work, because a run that was never
 * saved may lie behind it. Everything here goes through the real page, the
 * real run, its real keeper and real files; only the picture and the trainer
 * are stand-ins.
 */
import { Blob as NodeBlob, File as NodeFile } from "node:buffer";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { plyOf, tinyPackage } from "../checks/splat-view/tiny-package.js";
import type { GpuProbe } from "../splat-trainer/trainer-adapter.js";
import type { WalkedLine } from "../splat-view/splat-package-format.js";
import { viewerActions as V } from "../splat-viewer/viewer-slice.js";
import type { ViewerStage } from "../splat-viewer/viewer-stage.js";
import { TROUBLES } from "../splat-viewer/viewer-words.js";
import { keptBed } from "../test-support/kept-run-bed.js";
import { idle, LIVE_DIR } from "../test-support/live-run-bed.js";
import {
  type LiveVisit,
  settled,
  visit,
} from "../test-support/live-visit-bed.js";
import { buildSyntheticRecording } from "../test-support/synthetic-recording.js";
import {
  type AddStretch,
  fakeStage,
} from "../test-support/viewer-stage-fake.js";
import { LINE as MEASURED } from "../test-support/measured-line.js";
import { createLiveOpening, type LiveOpening } from "./live-opening.js";
import { type LivePage, mountLivePage } from "./live-page.js";
import { liveActions as A } from "./live-slice.js";

let mounted: { page: LivePage; opening: LiveOpening } | null = null;
beforeEach(() => {
  // jsdom's own cannot be read as a stream, which the zip needs.
  vi.stubGlobal("Blob", NodeBlob);
  vi.stubGlobal("File", NodeFile);
  vi.stubGlobal("matchMedia", () =>
    Object.assign(new EventTarget(), { matches: false }),
  );
  Element.prototype.setPointerCapture = () => undefined;
});
afterEach(() => {
  mounted?.opening.dispose();
  mounted?.page.dispose();
  mounted = null;
  document.body.textContent = "";
  vi.unstubAllGlobals();
});

const LINE: WalkedLine = [
  Array.from({ length: 61 }, (_, i) => ({
    atM: i,
    position: [0, 1.5, -i] as const,
    look: [0, 0, -1] as const,
  })),
];
const splat = () =>
  plyOf([{ position: [0, 0, 0], colour: [1, 0, 0], radiusM: 1 }]);
const walk = () => tinyPackage([splat(), splat()], "gpu", LINE);

/** The page over `v`'s run. */
async function onPage(
  v: LiveVisit,
  {
    gpu = { kind: "ready" },
    canDraw = true,
    add,
    loads = true,
    onLoad,
  }: {
    gpu?: GpuProbe;
    canDraw?: boolean;
    add?: AddStretch;
    /** Whether the part that makes splats can be fetched. */
    loads?: boolean;
    onLoad?: (v: LiveVisit) => void;
  } = {},
) {
  await settled(v);
  const store = v.whole;
  const root = document.createElement("div");
  document.body.append(root);
  const stages: ViewerStage[] = [];
  let lose = (): void => {};
  const [stepAside, comeForward] = [
    vi.spyOn(v.run, "stepAside"),
    vi.spyOn(v.run, "comeForward"),
  ];
  const page: LivePage = mountLivePage(root, {
    store: {
      getState: () => store.getState().live,
      subscribe: (f) => store.subscribe(f),
      dispatch: store.dispatch,
    },
    viewer: () => store.getState().viewer,
    ...{ scan: () => store.getState().scan, onScan() {}, clock: () => 0 },
    onFile: (file) => void opening.choose(file),
    onTrouble: () => opening.again(),
    onHome: () => void opening.leave(),
    onPlay: () => opening.play(),
    onSlide: (atM) => opening.slideTo(atM),
    ...{ onAr() {}, onCopyLog() {}, onPause: v.run.pause },
    ...{ onContinue: v.run.goOn, onChoose: v.run.choose },
    ...{ onGoOn: () => void v.run.resume(), onEnough: v.run.goodEnough },
    ...{ onSharpen: () => void v.run.sharpen(), onSwitch: v.run.switchSplat },
    onLines: () => void store.dispatch(V.linesSwitched()),
    onSave: () => Promise.resolve(true),
    onExportFiles: () => Promise.reject(new Error("not here")),
    onExport: () => Promise.resolve(true),
  });
  const opening = createLiveOpening({
    ...{ win: window, root, store, page, log: v.log, run: () => v.run },
    make: () => {
      onLoad?.(v);
      return loads ? Promise.resolve(v.run) : Promise.reject(new Error("off"));
    },
    ...{ keep: 2, touch: true, canDraw: () => canDraw, calm: () => false },
    probe: () => Promise.resolve(gpu),
    makeStage: (hooks) => {
      lose = hooks.onLost;
      const stage = fakeStage(add);
      stages.push(stage);
      return stage;
    },
  });
  mounted = { page, opening };
  const ref = (name: string): HTMLElement => {
    const el = root.querySelector<HTMLElement>(`[data-ref="${name}"]`);
    if (el === null) throw new Error(`no ${name}`);
    return el;
  };
  return {
    ...{ v, root, ref, stages, opening, stepAside, comeForward, page },
    lose: () => lose(),
    open: (blob: Blob, name = "walk-splat.zip") =>
      opening.choose(new File([blob], name)),
    shows: (name: string) => ref(name).closest("[hidden]") === null,
    phase: (name: string) =>
      vi.waitFor(() => expect(root.dataset["phase"]).toBe(name), {
        ...{ timeout: 4000, interval: 5 },
      }),
    live: () => store.getState().live,
    viewer: () => store.getState().viewer,
  };
}

/** A browser in which a run died after its splat of step 3000. */
async function died() {
  const bed = keptBed(LIVE_DIR);
  const first = await settled(visit(bed));
  await first.open("walk.zip");
  await first.splat(500);
  await first.splat(3000);
  first.run.hidden();
  await first.dies();
  return bed;
}

describe("the measured lines of a saved splat", () => {
  // Why: the switch is the only way to see a splat without them, and it has to
  // stay where it is: the card has no words of its own here.
  it("are in the picture until the switch hides them", async () => {
    const p = await onPage(visit(keptBed(LIVE_DIR)));
    const measured = { 1: [MEASURED] };
    await p.open(await tinyPackage([splat(), splat()], "gpu", LINE, measured));
    await p.phase("view");
    const { marks } = p.stages[0]!;
    expect(marks.set).toHaveBeenCalledWith(1, [MEASURED]);
    expect(marks.show).toHaveBeenLastCalledWith([1]);
    expect(p.shows("lines")).toBe(true);
    expect(p.ref("lines").textContent).toBe("Hide measurements");
    p.ref("lines").click();
    expect(p.ref("lines").textContent).toBe("Show measurements");
    await vi.waitFor(() => expect(marks.show).toHaveBeenLastCalledWith([]));
    p.ref("lines").click();
    await vi.waitFor(() => expect(marks.show).toHaveBeenLastCalledWith([1]));
  });

  it("have no switch where nothing was measured", async () => {
    const p = await onPage(visit(keptBed(LIVE_DIR)));
    await p.open(await walk());
    await p.phase("view");
    expect(p.shows("lines")).toBe(false);
    expect(p.shows("say")).toBe(false);
  });
});

describe("a saved splat over a run that was never saved", () => {
  it("leaves the run as it was, and on the disk", async () => {
    const bed = await died();
    const keys = await bed.keys();
    const p = await onPage(visit(bed));
    const was = p.live();
    expect(was.phase).toBe("returned");
    expect(p.shows("other")).toBe(true);

    await p.open(await walk());
    await p.phase("view");
    expect(p.live().open).toBe("saved");
    expect(p.shows("knob")).toBe(false);
    expect(p.v.disposed).toHaveBeenCalledOnce();
    expect(await bed.keys()).toEqual(keys);

    p.root.querySelector<HTMLElement>("#home")?.click();
    await idle();
    expect(p.live()).toEqual(was);
    expect(p.shows("knob")).toBe(true);
    // Its splat is in the picture again.
    expect(await p.v.shown.at(-1)?.text()).toBe("splat 3000");
    // And it goes on, and keeps what it did before in its log.
    await p.v.run.resume();
    await p.v.end(8000);
    expect(p.live().phase).toBe("ended");
    expect(p.v.log.text()).toMatch(/came back at step 3000.*opening a file/s);
    await p.v.dies();
    const again = await settled(visit(bed));
    expect(again.store.getState().kept?.step).toBe(8000);
  });

  // Why: the tab can be closed or die while the saved one is open.
  it("is still there when the page dies meanwhile", async () => {
    const bed = await died();
    const p = await onPage(visit(bed));
    await p.open(await walk());
    await p.phase("view");
    await p.v.dies();
    const again = await settled(visit(bed));
    expect(again.phase()).toBe("returned");
    expect(await again.shown[0]?.text()).toBe("splat 3000");
  });

  // Why: the page says that another recording takes the run's place only while
  // the run is in the picture. Behind a saved splat nobody can know.
  it("is shown before a recording may take its place", async () => {
    const bed = await died();
    const keys = await bed.keys();
    const p = await onPage(visit(bed));
    await p.open(await walk());
    await p.phase("view");
    const { file } = await buildSyntheticRecording({ frames: 6 });
    await p.open(file, "other.zip");
    await idle();
    expect(p.live()).toMatchObject({
      ...{ phase: "returned", open: "run", sorting: false },
    });
    expect(p.v.read).not.toHaveBeenCalled();
    expect(await bed.keys()).toEqual(keys);
    expect(await p.v.shown.at(-1)?.text()).toBe("splat 3000");
    expect(p.shows("other")).toBe(true);
    expect(p.shows("knob")).toBe(true);
    // Chosen once more, with that in view, it does.
    await p.open(file, "other.zip");
    expect(p.v.read).toHaveBeenCalledOnce();
    expect(p.live().phase).toBe("preparing");
  });

  // Why: "Go on" pressed while the file is looked into would start the run
  // that the file is about to replace or cover.
  it("offers nothing of the run while a file is looked into", async () => {
    const p = await onPage(visit(await died()));
    expect(p.shows("knob")).toBe(true);
    p.v.whole.dispatch(A.sortingStarted());
    expect(p.shows("knob")).toBe(false);
    p.v.whole.dispatch(A.sorted("recording"));
    expect(p.shows("knob")).toBe(true);
  });

  // Why: a damaged file, or a recording this browser cannot train, must not
  // cost the splat that is there either.
  it("stays when the file is refused", async () => {
    const bed = await died();
    const p = await onPage(visit(bed), {
      gpu: { kind: "no-adapter", detail: "" },
    });
    await p.open(new Blob(["no zip"]));
    expect(p.live()).toMatchObject({ phase: "returned", open: "run" });
    expect(p.ref("words").textContent).toMatch(/neither/);
    const { file } = await buildSyntheticRecording({ frames: 6 });
    await p.open(file, "other.zip");
    expect(p.live()).toMatchObject({ phase: "returned", open: "run" });
    expect(p.ref("words").textContent).toMatch(/no graphics card/);
    expect(p.v.disposed).not.toHaveBeenCalled();
  });
});

describe("a file from the start page", () => {
  const start = (options?: Parameters<typeof onPage>[1]) =>
    onPage(visit(keptBed(LIVE_DIR)), options);

  it("opens as a saved splat without WebGPU, and logs it", async () => {
    const p = await start({ gpu: { kind: "no-webgpu" } });
    await p.open(await walk());
    await p.phase("view");
    expect(p.v.read).not.toHaveBeenCalled();
    await vi.waitFor(() =>
      expect(p.v.log.text()).toMatch(
        /opening a file.*2 of 2 stretches.*stretch 1: .*stretch 2: /s,
      ),
    );
    expect(p.v.log.text()).not.toContain("walk-splat");
    p.opening.leave();
    await p.phase("empty");
    expect(p.shows("choose")).toBe(true);
  });

  it("opens as a recording where the card can train, else says so", async () => {
    const { file } = await buildSyntheticRecording({ frames: 6 });
    const p = await start();
    await p.open(file, "walk.zip");
    expect(p.v.read).toHaveBeenCalledOnce();
    expect(p.live().phase).toBe("preparing");
    mounted?.opening.dispose();
    mounted?.page.dispose();
    document.body.textContent = "";
    const q = await start({ gpu: { kind: "no-webgpu" } });
    await q.open(file, "walk.zip");
    expect(q.v.read).not.toHaveBeenCalled();
    expect(q.ref("head").textContent).toBe("This browser cannot make splats");
    expect(q.ref("body").textContent).toMatch(/saved opens here all the same/);
    expect(q.shows("choose")).toBe(true);
  });

  it("says what is wrong with it, and takes the next one", async () => {
    const p = await start();
    await p.open(new Blob(["no zip"]));
    expect(p.ref("head").textContent).toMatch(/neither a recording nor/);
    const whole = await walk();
    await p.open(whole.slice(0, whole.size * 0.6));
    expect(p.ref("head").textContent).toBe(TROUBLES.damaged.title);
    await p.open(await tinyPackage([splat()], "practice"));
    await p.phase("trouble");
    expect(p.ref("trouble-title").textContent).toBe(TROUBLES.practice.title);
    await p.open(whole);
    await p.phase("view");
    const { file } = await buildSyntheticRecording({ frames: 6 });
    await p.open(file, "walk.zip");
    expect(p.live()).toMatchObject({ open: "run", phase: "preparing" });
  });

  // Why: that part comes over the network only now. Without a word the page
  // would hang at "Opening your file" on a train.
  it("says when what makes splats could not be fetched", async () => {
    const { file } = await buildSyntheticRecording({ frames: 6 });
    const p = await start({ loads: false });
    await p.open(file, "walk.zip");
    expect(p.ref("head").textContent).toMatch(/could not be loaded/);
    expect(p.shows("choose")).toBe(true);
  });

  // Why: another tab can store a run and be closed while this one stands at
  // its start page. The recording would take the place of a splat unseen.
  it("does not replace a run that turned up meanwhile", async () => {
    const { file } = await buildSyntheticRecording({ frames: 6 });
    const p = await start({
      onLoad: ({ store }) => {
        store.dispatch(A.earlierRun("looking"));
        setTimeout(() => {
          store.dispatch(A.earlierRun("opening"));
          store.dispatch(
            A.cameBack({
              ...{ step: 3000, until: 8000, over: null, result: null },
              stopped: 1,
            }),
          );
        }, 20);
      },
    });
    await p.open(file, "other.zip");
    expect(p.live()).toMatchObject({ phase: "returned", sorting: false });
    expect(p.v.read).not.toHaveBeenCalled();
  });

  // Why: the page looks again for an earlier splat when somebody comes back to
  // it, and closing the file dialog is such a return: the file can arrive
  // before that look is over.
  it("opens a file that arrives while it looks for an earlier splat", async () => {
    const { file } = await buildSyntheticRecording({ frames: 6 });
    const p = await start();
    p.v.whole.dispatch(A.earlierRun("looking"));
    const opened = p.open(file, "walk.zip");
    await idle();
    expect(p.live()).toMatchObject({ phase: "start", sorting: false });
    p.v.whole.dispatch(A.earlierRun("none"));
    await opened;
    expect(p.v.read).toHaveBeenCalledOnce();
    expect(p.live().phase).toBe("preparing");
  });

  // Why: the file was chosen on a page that knew of no splat, so it must not
  // take the place of one that this look finds.
  it("shows a splat that this look finds before the file", async () => {
    const { file } = await buildSyntheticRecording({ frames: 6 });
    const p = await start();
    p.v.whole.dispatch(A.earlierRun("looking"));
    const opened = p.open(file, "walk.zip");
    await idle();
    p.v.whole.dispatch(A.earlierRun("opening"));
    p.v.whole.dispatch(
      A.cameBack({
        ...{ step: 3000, until: 8000, over: null, result: null },
        stopped: 1,
      }),
    );
    await opened;
    expect(p.live()).toMatchObject({ phase: "returned", sorting: false });
    expect(p.comeForward).toHaveBeenCalledOnce();
    expect(p.v.read).not.toHaveBeenCalled();
  });

  it("opens nothing on a page that is gone when the look is over", async () => {
    const { file } = await buildSyntheticRecording({ frames: 6 });
    const p = await start();
    p.v.whole.dispatch(A.earlierRun("looking"));
    const opened = p.open(file, "walk.zip");
    p.opening.dispose();
    p.v.whole.dispatch(A.earlierRun("none"));
    await opened;
    expect(p.live().sorting).toBe(false);
  });

  it("says when the browser cannot draw", async () => {
    const p = await start({ canDraw: false });
    await p.open(await walk());
    await p.phase("trouble");
    expect(p.ref("trouble-title").textContent).toBe(TROUBLES["no-webgl"].title);
    expect(p.shows("trouble-action")).toBe(false);
  });

  it("names a part that cannot be shown", async () => {
    const p = await start();
    const bad = splat().slice(0, -4);
    await p.open(await tinyPackage([splat(), bad, null], "gpu", LINE));
    await p.phase("view");
    await vi.waitFor(() =>
      expect(p.ref("line").textContent).toBe(
        "Splat 2 could not be opened on this device. Splat 3 is not in the file.",
      ),
    );
    await p.open(await tinyPackage([splat()]));
    await vi.waitFor(() =>
      expect(p.ref("words").textContent).toMatch(/does not say where/),
    );
  });

  it("makes the picture anew where it was lost", async () => {
    const p = await start();
    await p.open(await walk());
    await p.phase("view");
    p.lose();
    await p.phase("trouble");
    expect(p.stages[0]?.dispose).toHaveBeenCalled();
    p.ref("trouble-action").click();
    await p.phase("view");
    expect(p.stages).toHaveLength(2);
  });

  // Why: the line is the only way along the walk. Each way of using it has to
  // end the one before, and all of them have to lead back to it.
  it("walks by itself, stops at a touch, and goes where the line is dragged", async () => {
    const p = await start();
    await p.open(await walk());
    await p.phase("view");
    const label = () => p.ref("play").getAttribute("aria-label");
    const slide = p.ref("slide") as HTMLInputElement;
    expect(p.shows("walk")).toBe(true);
    p.ref("play").click();
    expect(label()).toBe("Stop walking");
    await vi.waitFor(() => expect(p.viewer().atM).toBeGreaterThan(0.05));
    p.page.view.dispatchEvent(
      new PointerEvent("pointerdown", { pointerId: 1, clientX: 9 }),
    );
    expect(p.viewer()).toMatchObject({ walking: false, free: {} });
    expect(label()).toBe("Walk along");
    slide.value = "45";
    slide.dispatchEvent(new Event("input"));
    expect(p.viewer().free).toBeNull();
    await vi.waitFor(() =>
      expect(p.viewer()).toMatchObject({ atM: 45, leap: null }),
    );
    expect(p.ref("metres").textContent).toBe("45 m");
    p.lose();
    await p.phase("trouble");
    expect(p.shows("walk")).toBe(false);
    p.ref("trouble-action").click();
    await p.phase("view");
    expect(p.ref("metres").textContent).toBe("45 m");
  });

  it("shows no line where the file has none, or a damaged one", async () => {
    const p = await start();
    const twice: WalkedLine = [LINE[0] ?? [], LINE[0] ?? []];
    for (const line of [null, twice]) {
      await p.open(await tinyPackage([splat()], "gpu", line));
      await p.phase("view");
      expect(p.shows("walk")).toBe(false);
      expect(p.ref("line").textContent).toMatch(/from outside/);
    }
  });

  it("leaves the walk at a touch, one finger to look, and can go back", async () => {
    const p = await start();
    await p.open(await walk());
    await p.phase("view");
    await vi.waitFor(() => {
      p.page.view.dispatchEvent(
        new PointerEvent("pointerdown", { pointerId: 1, clientX: 9 }),
      );
      expect(p.viewer().free?.way).toBe("glide");
    });
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(p.viewer().free).toBeNull();
  });
});

describe("the line of a run", () => {
  /** A run of three pieces of which `finished` are over. */
  async function made(finished: number, add?: AddStretch) {
    const v = visit(keptBed(LIVE_DIR), { line: () => LINE });
    const p = await onPage(v, { ...(add === undefined ? {} : { add }) });
    await v.open("walk.zip", 48);
    v.run.choose("all");
    await idle();
    for (let n = 1; n <= finished; n++) {
      await v.splat(500);
      expect(p.shows("walk")).toBe(false);
      await v.end(8000, splat());
    }
    return p;
  }

  // Why: at the end of an hour the newest piece alone is in the picture. The
  // line leads through all of them, and must take nothing from Save.
  it("walks through all pieces at the end, and gives the picture back", async () => {
    const p = await made(3);
    await vi.waitFor(() => expect(p.shows("walk")).toBe(true));
    expect(p.live()).toMatchObject({ phase: "ended", walks: false });
    expect(p.stepAside).not.toHaveBeenCalled();
    const was = p.live();

    p.ref("play").click();
    await vi.waitFor(() => expect(p.viewer().atM).toBeGreaterThan(0.05));
    expect(p.viewer().stretches.map((s) => s.number)).toEqual([1, 2, 3]);
    expect(p.ref("play").getAttribute("aria-label")).toBe("Stop walking");
    expect(p.ref("main").getAttribute("aria-label")).toBe("Save");
    // The run's log goes on: it goes into the saved file.
    expect(p.v.log.text()).toMatch(/3 pieces.*walking through what is/s);
    expect(p.v.run.pack()).not.toBeNull();

    expect(p.opening.leave()).toBe(true);
    await idle();
    expect(p.live()).toEqual(was);
    expect(await p.v.shown.at(-1)?.arrayBuffer()).toEqual(splat());
  });

  // Why: the walk has the picture and its memory. Once it goes on the trainer
  // needs both back, and its splats must be seen again.
  it("is there in the pause once a piece is finished, and gone when it goes on", async () => {
    const p = await made(1);
    await p.v.splat(700);
    p.v.run.pause();
    await vi.waitFor(() => expect(p.shows("walk")).toBe(true));
    const slide = p.ref("slide") as HTMLInputElement;
    slide.value = "3";
    slide.dispatchEvent(new Event("input"));
    await p.phase("view");
    await vi.waitFor(() => expect(p.viewer().seen).toBe(true));
    expect(p.viewer().atM).toBe(3);
    expect(p.viewer().keep).toBe(2);

    p.v.run.goOn();
    expect(p.shows("walk")).toBe(false);
    expect(p.live()).toMatchObject({ phase: "training", walks: false });
    await idle();
    expect(p.stages[0]?.dispose).toHaveBeenCalled();
    expect(await p.v.shown.at(-1)?.text()).toBe("splat 700");
    await p.v.splat(900);
    expect(await p.v.shown.at(-1)?.text()).toBe("splat 900");
    expect(p.live().kept?.step).toBe(900);
  });

  // Why: a splat of the piece in progress may still be on its way when the
  // pause comes. It is not on the line, so it must not end a walk there.
  it("goes on when a late splat of the piece in progress arrives", async () => {
    const p = await made(1);
    await p.v.splat(700);
    p.v.run.pause();
    await vi.waitFor(() => expect(p.shows("walk")).toBe(true));
    p.opening.slideTo(3);
    await vi.waitFor(() => expect(p.viewer().seen).toBe(true));
    await p.v.splat(800);
    expect(p.live()).toMatchObject({ walks: true, kept: { step: 800 } });
  });

  it("is not there in a pause without a finished piece", async () => {
    const p = await made(0);
    await p.v.splat(700);
    p.v.run.pause();
    await idle();
    expect(p.shows("walk")).toBe(false);
  });

  // Why: held between two pieces, the next one brings its own place. The old
  // one shown over it would be the picture of somewhere else.
  it("leaves the picture to the next piece where the pause was between two", async () => {
    const p = await made(0);
    await p.v.splat(500);
    p.v.run.pause();
    await p.v.end(8000, splat());
    expect(p.live().between).toBe(true);
    await vi.waitFor(() => expect(p.shows("walk")).toBe(true));
    p.ref("play").click();
    await vi.waitFor(() => expect(p.viewer().seen).toBe(true));
    const stood = p.v.stood.length;
    p.v.run.goOn();
    await idle();
    expect(p.v.stood).toHaveLength(stood + 1);
    expect(p.v.opens()).toHaveLength(2);
  });

  // Why: a phone can take the memory back while one walks. The run is whole;
  // nobody may read that it is lost, and the line goes on where it was.
  it("comes back at the same place after the picture was lost", async () => {
    const p = await made(3);
    await vi.waitFor(() => expect(p.shows("walk")).toBe(true));
    p.opening.slideTo(5);
    await vi.waitFor(() => expect(p.viewer().seen).toBe(true));
    p.lose();
    await idle();
    expect(p.live()).toMatchObject({ phase: "ended", walks: false });
    expect(p.ref("words").textContent).toBe("The walk could not be shown");
    expect(p.ref("metres").textContent).toBe("5 m");
    expect(p.ref("main").getAttribute("aria-label")).toBe("Save");
    p.ref("play").click();
    await vi.waitFor(() => expect(p.viewer().atM).toBeGreaterThan(5));
    expect(p.live().walkFailed).toBe(false);
  });

  // Why: "Good enough" finishes one more piece while somebody walks. A line
  // that still ends before it hides what Save is about to write.
  it("reaches the piece that Good enough finishes meanwhile", async () => {
    const bed = keptBed(LIVE_DIR);
    const first = await settled(visit(bed, { line: () => LINE }));
    await first.open("walk.zip", 32);
    first.run.choose("all");
    await idle();
    await first.splat(500);
    await first.end(8000, splat());
    await first.splat(3000);
    first.run.hidden();
    await first.dies();
    const p = await onPage(visit(bed));
    expect(p.live()).toMatchObject({ phase: "returned", finished: [1] });
    await vi.waitFor(() => expect(p.shows("walk")).toBe(true));
    const there = () => p.viewer().stretches.map((s) => s.splat !== null);
    p.opening.slideTo(3);
    await vi.waitFor(() => expect(p.viewer().seen).toBe(true));

    expect(there()).toEqual([true, false]);

    p.v.run.goodEnough();
    await idle();
    expect(p.live()).toMatchObject({ phase: "ended", walks: false });
    expect(p.ref("metres").textContent).toBe("3 m");
    p.ref("play").click();
    await vi.waitFor(() => expect(p.live().walks).toBe(true));
    expect(there()).toEqual([true, true]);
  });

  // Why: the walk shows the splat that was there when it was opened. Left open,
  // it would be the picture of another one than "Save" takes.
  it("closes when the splat is made sharper, or the other one is shown", async () => {
    const longer = plyOf([
      { position: [0, 0, 0], colour: [0, 1, 0], radiusM: 1 },
    ]);
    const v = visit(keptBed(LIVE_DIR), { line: () => LINE });
    const p = await onPage(v);
    await v.open("walk.zip");
    await v.splat(500);
    await v.end(8000, splat());
    const walks = async () => {
      await vi.waitFor(() => expect(p.shows("walk")).toBe(true));
      p.ref("play").click();
      await vi.waitFor(() => expect(p.viewer().seen).toBe(true));
      expect(p.live().walks).toBe(true);
    };
    const inPicture = () => v.shown.at(-1)?.arrayBuffer();

    await walks();
    await v.run.sharpen();
    await idle();
    expect(p.live()).toMatchObject({ phase: "preparing", walks: false });
    expect(p.shows("walk")).toBe(false);
    expect(await inPicture()).toEqual(splat());

    await v.end(16_000, longer);
    expect(p.live().sharper?.shows).toBe("first");
    await walks();
    v.run.switchSplat();
    await idle();
    expect(p.live()).toMatchObject({
      ...{ walks: false, sharper: { shows: "sharper" } },
    });
    expect(await inPicture()).toEqual(longer);
    await walks();
    v.run.switchSplat();
    await idle();
    expect(await inPicture()).toEqual(splat());
  });

  // Why: with a run that came back, all three can be in the picture in turn.
  it("gives way to a saved splat, and the run is there after it", async () => {
    const bed = keptBed(LIVE_DIR);
    const first = await settled(visit(bed, { line: () => LINE }));
    await first.open("walk.zip");
    await first.splat(500);
    await first.end(8000, splat());
    await first.dies();
    const p = await onPage(visit(bed));
    await vi.waitFor(() => expect(p.shows("walk")).toBe(true));
    p.ref("play").click();
    await vi.waitFor(() => expect(p.live().walks).toBe(true));
    await p.open(await walk());
    await p.phase("view");
    expect(p.live()).toMatchObject({ open: "saved", walks: false });
    expect(p.viewer().stretches).toHaveLength(2);
    p.opening.leave();
    await idle();
    expect(p.live()).toMatchObject({ open: "run", phase: "ended" });
    expect(p.shows("walk")).toBe(true);
    expect(await p.v.shown.at(-1)?.arrayBuffer()).toEqual(splat());
  });
});
