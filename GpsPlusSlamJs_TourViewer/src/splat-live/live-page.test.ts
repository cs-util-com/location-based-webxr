// @vitest-environment jsdom
import { configureStore } from "@reduxjs/toolkit";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type LivePageDeps, mountLivePage } from "./live-page.js";
import type { SplatFileKind } from "../splat-view/splat-package-format.js";
import { type FileSizes, liveActions as A, liveReducer } from "./live-slice.js";
import { scanReducer, type ScanState } from "./scan-slice.js";
import { initialViewerState } from "../splat-viewer/viewer-slice.js";
import type { RunResult } from "./live-trainer.js";
import type { SaveOutcome } from "./save-run.js";

const result: RunResult = {
  ...{ step: 8000, splats: 10, heldOutDb: 21, atCameraDb: 25, photosUsed: 20 },
  speed: { steps: 1, s: 1, restedS: 0 },
};

const noScan = scanReducer(undefined, { type: "none" });

beforeEach(() => void vi.useFakeTimers());
let mountedPage: { dispose(): void } | null = null;
afterEach(() => {
  mountedPage?.dispose();
  vi.useRealTimers();
});

/** The page on its real store, with a save the test ends itself. */
function mounted(itsScan: ScanState = noScan) {
  const store = configureStore({ reducer: liveReducer });
  document.body.replaceChildren();
  const root = document.createElement("div");
  document.body.append(root);
  let end: { resolve(done: never): void; reject(err: Error): void } = {
    resolve() {},
    reject() {},
  };
  let made: { resolve(sizes: FileSizes): void; reject(err: Error): void } = {
    resolve() {},
    reject() {},
  };
  const deps = {
    onSave: vi.fn(
      () =>
        new Promise<SaveOutcome>(
          (resolve, reject) => (end = { resolve, reject }),
        ),
    ),
    onPause: vi.fn(() => void store.dispatch(A.paused())),
    onContinue: vi.fn(() => void store.dispatch(A.continued())),
    onEnough: vi.fn(() => void store.dispatch(A.goodEnough())),
    onSharpen: vi.fn(() => void store.dispatch(A.sharpened({ until: 16_000 }))),
    onSwitch: vi.fn(() => void store.dispatch(A.switched())),
    onAr: vi.fn(),
    onChoose: vi.fn((which: "all" | "first") => {
      store.dispatch(A.chosen(which));
    }),
    onExportFiles: vi.fn(
      () =>
        new Promise<FileSizes>(
          (resolve, reject) => (made = { resolve, reject }),
        ),
    ),
    onExport: vi.fn(
      (_kind: SplatFileKind) =>
        new Promise<boolean>((resolve, reject) => (end = { resolve, reject })),
    ),
    onGoOn: vi.fn(() => void store.dispatch(A.wentOn())),
    onFile: vi.fn(),
    ...{ onHome() {}, onCopyLog() {}, onTrouble() {} },
    ...{ onPlay() {}, onSlide() {}, onLines() {} },
    viewer: () => initialViewerState(1),
    ...{
      scan: () => itsScan,
      onScan: vi.fn<LivePageDeps["onScan"]>(),
      clock: () => 0,
    },
  } satisfies Omit<LivePageDeps, "store">;
  mountedPage?.dispose();
  const page = (mountedPage = mountLivePage(root, { store, ...deps }));
  const el = (name: string): HTMLButtonElement => {
    const found = root.querySelector<HTMLButtonElement>(`[data-ref="${name}"]`);
    if (found === null) throw new Error(`no ${name}`);
    return found;
  };
  /** What a person can see: hidden with everything it lies in. */
  const shows = (name: string): boolean =>
    el(name).closest("[hidden]") === null;
  /** The main button's name for a screen reader, the quieter one's words, and
   *  what stands there while it only waits; null for what is not there. */
  const control = () => ({
    main: shows("main") ? el("main").getAttribute("aria-label") : null,
    second: shows("second") ? el("second").textContent : null,
    wait: shows("wait") ? el("wait").textContent : null,
  });
  const prepare = (): void => {
    store.dispatch(A.opening());
    store.dispatch(A.opened({ pieces: 1 }));
    store.dispatch(A.photoShown());
  };
  const train = (): void => {
    prepare();
    store.dispatch(A.splatShown(0));
    store.dispatch(A.stepped({ step: 1200, from: 0, until: 8000 }));
  };
  const settle = () => vi.advanceTimersByTimeAsync(1000);
  return {
    ...{ store, ...deps, page, el, shows, control, prepare, train, settle },
    saveEnds: async (how: SaveOutcome | Error) => {
      if (how instanceof Error) end.reject(how);
      else end.resolve(how as never);
      await vi.advanceTimersByTimeAsync(0);
    },
    filesMade: async (how: FileSizes | Error) => {
      if (how instanceof Error) made.reject(how);
      else made.resolve(how);
      await vi.advanceTimersByTimeAsync(0);
    },
    words: () => `${el("words").textContent} / ${el("line").textContent}`,
    away: () => el("say").classList.contains("away"),
    ring: () => el("ring").getAttribute("stroke-dasharray"),
  };
}

/** What the control offers when the run is over and nothing is saved. */
const OVER = {
  ...{ main: "Save", second: "Export splatfor an editor", wait: null },
};

describe("a scan of this phone beside a splat", () => {
  const waits: ScanState = { ...noScan, look: "found", id: "a" };
  const back = (its: ScanState) => {
    const p = mounted(its);
    p.store.dispatch(A.probed("ready"));
    p.store.dispatch(A.earlierRun("opening"));
    p.store.dispatch(
      A.cameBack({
        ...{ step: 8000, until: 8000, over: "itself", result, stopped: 0 },
      }),
    );
    return p;
  };

  // Why this test matters: the button comes up where "Open another zip file"
  // or nothing was, and its tap lets a splat go that is in no file.
  it("takes no tap in the moment the way that lets the splat go comes up", async () => {
    const p = back(waits);
    expect(p.shows("instead")).toBe(true);
    p.el("instead").click();
    await vi.advanceTimersByTimeAsync(300);
    p.el("instead").click();
    expect(p.onScan).not.toHaveBeenCalled();
    await p.settle();
    // Behind a saved splat it was not there: it comes up anew.
    p.store.dispatch(A.sortingStarted());
    p.store.dispatch(A.sorted("saved"));
    p.store.dispatch(A.savedClosed());
    p.el("instead").click();
    expect(p.onScan).not.toHaveBeenCalled();
    await p.settle();
    p.el("instead").click();
    expect(p.onScan.mock.calls).toEqual([["make"]]);
  });

  // Why this test matters: reading the copy takes seconds on a phone. "Save
  // again" under the finger that just started the scan looks like a tap that
  // did nothing.
  it("shows that the new scan is on its way after its button was tapped", () => {
    const p = back({ ...waits, busy: "opening" });
    p.store.dispatch(A.saveChanged("saving"));
    p.store.dispatch(A.saveChanged("saved"));
    expect(p.control()).toEqual({
      main: "One moment",
      second: null,
      wait: null,
    });
    expect(p.el("main").disabled).toBe(true);
  });

  // Why this test matters: a save begun here would keep the splat, and the
  // scan that was asked for would be dropped without a word.
  it.each([
    [null, true, "Go on"],
    ["opening", false, "One moment"],
  ] as const)("offers Save now, scan %s: %s", (busy, offers, main) => {
    const p = mounted({ ...waits, busy });
    p.store.dispatch(A.probed("ready"));
    p.store.dispatch(A.earlierRun("opening"));
    p.store.dispatch(
      A.cameBack({
        ...{ step: 3000, until: 8000, over: null, result: null, stopped: 1 },
        ...{ pieces: 3, goal: 3, piece: 2, finished: [1] },
      }),
    );
    expect(p.store.getState().phase).toBe("returned");
    expect(p.control().main).toBe(main);
    expect(p.shows("now")).toBe(offers);
  });
});

describe("a finished splat that can be made sharper", () => {
  /** The run is over, and the page knows how long the longer one takes. */
  const over = (minutes = 9) => {
    const p = mounted();
    p.train();
    p.store.dispatch(A.keptChanged(true));
    p.store.dispatch(A.ended(result));
    p.store.dispatch(A.sharpenOffered(minutes));
    return p;
  };
  const longer = { ...result, step: 16_000, heldOutDb: 22 };
  /** The longer run is over too. */
  const both = () => {
    const p = over();
    p.store.dispatch(A.sharpened({ until: 16_000 }));
    p.store.dispatch(A.stepped({ step: 9000, from: 0, until: 16_000 }));
    p.store.dispatch(A.splatShown(9000));
    p.store.dispatch(A.ended(longer));
    return p;
  };

  // Why this test matters: Save stays the one main action. The way on is quiet,
  // says what it costs, and comes up by itself: a tap that was meant for the
  // picture must not start minutes of work.
  it("offers it quietly beside Save, with its minutes", async () => {
    const p = over();
    expect(p.control()).toEqual(OVER);
    expect(p.words()).toBe("Your splat is ready / Save it to keep it.");
    expect(p.el("sharpen").textContent).toBe(
      "Make it sharper, about 9 minutes",
    );
    p.el("sharpen").click();
    expect(p.onSharpen).not.toHaveBeenCalled();
    await p.settle();
    p.el("sharpen").click();
    expect(p.onSharpen).toHaveBeenCalledOnce();
    expect(p.shows("sharpen")).toBe(false);
    expect(over(1).el("sharpen").textContent).toMatch(/about 1 minute$/);
    // A run ended early was measured before its slowest steps.
    const early = mounted();
    early.train();
    early.store.dispatch(A.keptChanged(true));
    early.store.dispatch(A.paused());
    early.store.dispatch(A.goodEnough());
    early.store.dispatch(A.ended(result));
    early.store.dispatch(A.sharpenOffered(9));
    expect(early.el("sharpen").textContent).toBe(
      "Make it sharper, at least 9 minutes",
    );
  });

  // Why this test matters: the longer run ends by itself while a thumb is on
  // its way to "Pause". A save that nobody asked for would start.
  it("takes no tap for Save in the moment it takes the place of Pause", async () => {
    const p = mounted();
    p.train();
    expect(p.control().main).toBe("Pause");
    p.store.dispatch(A.ended(result));
    expect(p.control().main).toBe("Save");
    p.el("main").click();
    expect(p.onSave).not.toHaveBeenCalled();
    await p.settle();
    p.el("main").click();
    expect(p.onSave).toHaveBeenCalledOnce();
  });

  // Why this test matters: a run made sharper under a save or an export would
  // change what is being written, and a button that cannot work must not stand
  // there.
  it("does not offer it while a file is made, or where nothing can train", async () => {
    const p = over();
    await p.settle();
    p.el("main").click();
    expect(p.shows("sharpen")).toBe(false);
    await p.saveEnds(true);
    expect(p.shows("sharpen")).toBe(true);
    p.store.dispatch(A.exportOpened());
    expect(p.shows("sharpen")).toBe(false);
    p.store.dispatch(A.exportEnded("failed"));
    p.store.dispatch(A.probed("no-adapter"));
    expect(p.shows("sharpen")).toBe(false);
    const gone = over();
    gone.store.dispatch(A.sharpenOffered(null));
    expect(gone.shows("sharpen")).toBe(false);
  });

  // Why this test matters: whoever waits again must see the same ring, and that
  // the splat they had is safe.
  it("begins its ring anew and says that the first splat stays", () => {
    const p = over();
    expect(p.ring()).toBe("100.0 100");
    p.store.dispatch(A.sharpened({ until: 16_000 }));
    expect(p.ring()).toBe("0.0 100");
    expect(p.words()).toMatch(/Your first splat stays as it is\.$/);
    p.store.dispatch(A.stepped({ step: 12_000, from: 0, until: 16_000 }));
    expect(p.ring()).toBe("60.0 100");
    expect(p.words()).toMatch(
      /^Getting sharper.*first splat stays as it is\.$/,
    );
    expect(p.control().main).toBe("Pause");
    expect(p.shows("switch")).toBe(false);
  });

  // Why this test matters: two splats and one Save. Which one it takes must be
  // read before the tap and after it.
  it("turns between the two, and says which one is saved", async () => {
    const p = both();
    expect(p.words()).toBe(
      "This is your sharper splat / This is as sharp as it gets. Compare the two. Save keeps the sharper one.",
    );
    expect(p.control()).toEqual({
      ...{ main: "Save, the sharper one", wait: null },
      second: "Export splatthe sharper one",
    });
    p.el("first").click();
    expect(p.control().main).toBe("Save, the first one");
    await p.settle();
    p.el("main").click();
    expect(p.shows("switch")).toBe(false);
    await p.saveEnds(true);
    expect(p.words()).toMatch(/^Saved the first splat/);
    // The other one is in no file yet.
    p.el("sharper").click();
    expect(p.control().main).toBe("Save, the sharper one");
    p.el("first").click();
    expect(p.control().main).toBe("Save again, the first one");
  });

  // Why this test matters: a tap on the word that is marked asks for what is
  // there already. Showing the other splat would be the opposite, and whoever
  // hears the page must be told which one is shown.
  it("has a button for each, and a tap on the shown one does nothing", () => {
    const p = both();
    const pressed = () =>
      ["first", "sharper"].map((n) => p.el(n).getAttribute("aria-pressed"));
    expect(p.el("switch").getAttribute("role")).toBe("group");
    expect(p.el("switch").getAttribute("aria-label")).toBe("Which splat");
    expect(p.el("switch").textContent).toBe("FirstSharper");
    expect(pressed()).toEqual(["false", "true"]);
    p.el("sharper").click();
    expect(p.onSwitch).not.toHaveBeenCalled();
    p.el("first").click();
    expect(p.onSwitch).toHaveBeenCalledOnce();
    expect(pressed()).toEqual(["true", "false"]);
    p.el("first").click();
    expect(p.onSwitch).toHaveBeenCalledOnce();
  });

  // Why this test matters: a longer run that failed is told once, in one
  // sentence, and then the page is as before.
  it("says once that it did not work", async () => {
    const p = over();
    p.store.dispatch(A.sharpened({ until: 16_000 }));
    p.store.dispatch(A.sharperFailed("The card stopped."));
    expect(p.words()).toBe(
      "Making it sharper did not work / Here is your first splat again, as it was.",
    );
    expect(p.control()).toEqual(OVER);
    await p.settle();
    p.el("main").click();
    await p.saveEnds(true);
    expect(p.words()).toMatch(/^Saved \//);
  });
});

describe("the faded card", () => {
  // Why this test matters: a tap where nothing is to be seen must reach the
  // picture under it. A save, a file dialog or minutes of work would start out
  // of nothing.
  it("takes no taps on any of its buttons, and takes them again with new words", () => {
    const p = mounted();
    p.train();
    const style = document.createElement("style");
    style.textContent = readFileSync("src/splat-live/live.css", "utf8");
    document.head.append(style);
    const buttons = [...p.el("say").querySelectorAll(".live-other")].concat(
      ...p.el("switch").querySelectorAll("button"),
    );
    const taking = () =>
      buttons.filter((b) => getComputedStyle(b).pointerEvents !== "none");
    expect(p.away()).toBe(false);
    for (const name of ["now", "other", "sharpen", "first", "sharper"])
      expect(buttons).toContain(p.el(name));
    expect(taking()).toEqual(buttons);
    vi.advanceTimersByTime(10_000);
    expect(p.away()).toBe(true);
    expect(taking()).toEqual([]);
    p.store.dispatch(A.paused());
    expect(taking()).toEqual(buttons);
    style.remove();
  });
});

describe("a scan of this phone on the start page", () => {
  // Why this test matters: both buttons come up by themselves, where a moment
  // before the page still looked for the scan. A tap that was meant for
  // something else must not start a splat, still less delete the copy.
  it("takes no tap in the moment its buttons come up", async () => {
    const p = mounted({
      ...{ ...noScan, look: "found", id: "a", fileName: "garden.zip" },
    });
    p.store.dispatch(A.probed("ready"));
    p.store.dispatch(A.scanAsked(true));
    expect(p.el("use").textContent).toBe("Make the splat");
    expect(p.el("drop").textContent).toBe("Remove this scan");
    p.el("use").click();
    p.el("drop").click();
    expect(p.onScan).not.toHaveBeenCalled();
    await p.settle();
    p.el("drop").click();
    p.el("use").click();
    expect(p.onScan.mock.calls).toEqual([["remove"], ["make"]]);
  });
});

describe("the start page", () => {
  /** The start page as the device's answers leave it. */
  const asked = (scans: boolean, gpu: "ready" | "no-webgpu" = "ready") => {
    const p = mounted();
    p.store.dispatch(A.probed(gpu));
    p.store.dispatch(A.scanAsked(scans));
    return p;
  };
  const said = (p: ReturnType<typeof mounted>): string =>
    `${p.el("head").textContent} / ${p.el("body").textContent}`;

  // Why this test matters: whoever comes here for the first time has no file.
  // The scan must be the one main action, lead to the recorder's mode for it in
  // the same tab, and say what follows and how long it takes.
  it("begins with the scan on a phone that can", () => {
    const p = asked(true);
    expect(said(p)).toBe(
      "Scan something and get it in 3D / 1 Scan it with the camera.2 Your phone makes the splat, about 12 minutes.",
    );
    expect(p.shows("scan")).toBe(true);
    expect(p.el("scan").textContent).toBe("Start scanning");
    expect(p.el("scan").getAttribute("href")).toBe("/recorder/?for=splat");
    expect(p.el("scan").hasAttribute("target")).toBe(false);
    expect(p.el("choose").textContent).toBe("I have a recording or a splat");
    expect(p.el("choose").className).toBe("way");
    expect(p.el("private").textContent).toMatch(/Nothing is uploaded/);
    for (const name of ["about", "long"]) expect(p.shows(name)).toBe(false);
  });

  // Why this test matters: a button that leads to a recorder without AR is a
  // dead end. A computer opens files, and says where a scan is possible.
  it("opens a file where nothing can be scanned, and says where one can", () => {
    const p = asked(false);
    expect(said(p)).toBe(
      "Scan something and get it in 3D / To scan, open gps.csutil.com/splat in Chrome on an Android phone with AR.",
    );
    expect(p.shows("scan")).toBe(false);
    expect(p.el("choose").textContent).toBe("Open a zip file");
    expect(p.el("choose").className).toBe("main");
    expect(p.el("about").textContent).toMatch(/recording.*12 minutes/);
    expect(p.el("long").textContent).toMatch(
      /several splats, .* in one file\.$/s,
    );
    for (const name of ["about", "long", "private"])
      expect(p.shows(name)).toBe(true);
  });

  // Why this test matters: found out after the scan, this is ten lost minutes.
  // The scan itself is still good for a computer, so it stays the main action.
  it("says before the scan that this phone cannot make the splat", () => {
    const p = asked(true, "no-webgpu");
    expect(said(p)).toBe(
      "Scan something and get it in 3D / This phone can scan, but not make the splat. Open the recording on a computer.",
    );
    expect(p.shows("scan")).toBe(true);
  });

  // Why this test matters: a browser without WebGPU shows a saved splat as well
  // as any. Refused at the start, nobody would find that out.
  it("opens files on a computer whatever its graphics card can do", () => {
    const p = asked(false, "no-webgpu");
    expect(p.shows("choose")).toBe(true);
    expect(said(p)).not.toMatch(/This phone/);
  });

  // Why this test matters: the answer about AR can take seconds, and until then
  // a main button would jump away under the finger. A file can be opened at once.
  it("offers only the file until it is known whether this device can scan", () => {
    const p = mounted();
    expect(p.shows("scan")).toBe(false);
    expect(p.el("choose").className).toBe("way");
    expect(p.shows("choose")).toBe(true);
  });

  // Why this test matters: after a refusal the next step is another file; the
  // words about scanning belong to the page it replaced.
  it("makes the file the main way again after a refusal", () => {
    const p = asked(true);
    p.store.dispatch(A.sortingStarted());
    p.store.dispatch(A.turnedAway({ head: "Not a zip", body: ["Another."] }));
    expect(said(p)).toBe("Not a zip / Another.");
    expect(p.el("choose").textContent).toBe("Open a zip file");
    expect(p.el("choose").className).toBe("main");
    for (const name of ["scan", "private"]) expect(p.shows(name)).toBe(false);
  });

  // Why this test matters: a splat nobody saved comes first. A scan is offered
  // beside it, quietly, and only where the device can do one.
  it("offers the scan quietly beside a splat of an earlier visit", () => {
    for (const scans of [true, false]) {
      const p = asked(scans);
      p.store.dispatch(A.earlierRun("opening"));
      expect(p.shows("scan")).toBe(false);
      p.store.dispatch(
        A.cameBack({
          ...{ step: 900, until: 8000, over: null, result: null, stopped: 1 },
        }),
      );
      expect(p.words()).toMatch(/^Your splat is still here/);
      expect(p.shows("rescan")).toBe(scans);
      expect(p.el("rescan").getAttribute("href")).toBe("/recorder/?for=splat");
      p.store.dispatch(A.wentOn());
      expect(p.shows("rescan")).toBe(false);
    }
  });

  // Why this test matters: opening another recording clears the state of the
  // run, but not what the device can do.
  it("still knows that it can scan after another recording was opened", () => {
    const p = asked(true);
    p.store.dispatch(A.earlierRun("opening"));
    p.store.dispatch(
      A.cameBack({
        ...{ step: 900, until: 8000, over: null, result: null, stopped: 1 },
      }),
    );
    p.store.dispatch(A.opening());
    expect(p.store.getState().scans).toBe("here");
  });

  // Why this test matters: a second file chosen now would throw away the reading
  // of the first one.
  it("offers nothing else while it opens or reads", () => {
    const p = mounted();
    p.store.dispatch(A.sortingStarted());
    expect(p.el("reading").textContent).toBe("Opening your file");
    expect(p.shows("choose")).toBe(false);
    p.store.dispatch(A.sorted("recording"));
    p.store.dispatch(A.opening());
    for (const name of ["choose", "scan", "private", "long", "about"])
      expect(p.shows(name)).toBe(false);
  });
});

describe("the control in each state", () => {
  // Why this test matters: this one button is all the person has to run it
  // with. Two that compete, or none, and the run cannot be held or saved.
  it("offers one main action, and the way on that fits", async () => {
    const p = mounted();
    expect(p.shows("knob")).toBe(false);
    p.prepare();
    expect(p.control()).toEqual({
      ...{ main: null, second: null, wait: "first look" },
    });
    p.store.dispatch(A.minutesLeft(3));
    expect(p.control().wait).toBe("first look\n3 min");
    p.store.dispatch(A.splatShown(0));
    expect(p.control().wait).toBe("");
    p.store.dispatch(A.stepped({ step: 1200, from: 0, until: 8000 }));
    // Nothing is measured yet: the ring and the way to hold it, no number.
    expect(p.control()).toEqual({ main: "Pause", second: null, wait: null });
    expect(p.el("main").textContent).toBe("");
    p.store.dispatch(A.minutesLeft(12));
    expect(p.control().main).toBe("Pause, about 12 min left");
    expect(p.el("main").textContent).toBe("12 min");

    p.el("main").click();
    expect(p.onPause).toHaveBeenCalledOnce();
    expect(p.control()).toEqual({
      ...{ main: "Continue", second: "Good enoughends it here", wait: null },
    });
    p.el("main").click();
    expect(p.onContinue).toHaveBeenCalledOnce();
    expect(p.control()).toMatchObject({ second: null });

    p.el("main").click();
    await p.settle();
    p.el("second").click();
    expect(p.onEnough).toHaveBeenCalledOnce();
    expect(p.control()).toEqual({
      ...{ main: null, second: null, wait: "Finishing" },
    });
    p.store.dispatch(A.ended(result));
    expect(p.control()).toEqual(OVER);
    expect(p.ring()).toBe("100.0 100");
  });

  // Why this test matters: "Good enough" opens under the thumb that pressed
  // "Pause". The second half of a double tap would end the run for good.
  it("does not take the second half of a double tap for Good enough", async () => {
    const p = mounted();
    p.train();
    p.el("main").click();
    await vi.advanceTimersByTimeAsync(300);
    p.el("second").click();
    expect(p.onEnough).not.toHaveBeenCalled();
    await p.settle();
    p.el("second").click();
    expect(p.onEnough).toHaveBeenCalledOnce();
  });

  // Why this test matters: in measurement mode the second button is there
  // before the tap: that tap turns "Pause" into "Good enough" under the same
  // finger, and the second half of a double tap would end the run for good.
  it("guards Good enough too where Pause was the second button before", async () => {
    const p = mounted();
    p.store.dispatch(A.arSupported(true));
    p.train();
    await p.settle();
    p.el("second").click();
    expect(p.onPause).toHaveBeenCalledOnce();
    expect(p.control().second).toMatch(/^Good enough/);
    await vi.advanceTimersByTimeAsync(300);
    p.el("second").click();
    expect(p.onEnough).not.toHaveBeenCalled();
    await p.settle();
    p.el("second").click();
    expect(p.onEnough).toHaveBeenCalledOnce();
  });

  // Why this test matters: after a failure the splat in the picture is all
  // that is left; and a Save that gives nothing would be a lie.
  it("offers Save after a failure only where a splat was shown", () => {
    const p = mounted();
    p.train();
    p.store.dispatch(A.failed("The card gave up."));
    expect(p.shows("knob")).toBe(false);
    expect(p.words()).toMatch(/The card gave up/);
    const q = mounted();
    q.train();
    q.store.dispatch(A.splatShown(500));
    q.store.dispatch(A.failed("The card gave up."));
    expect(q.control()).toEqual(OVER);
  });

  // Why this test matters: the measurement is started by hand on a tap, and
  // whoever cannot start it must still be able to end the run.
  it("offers the AR test in measurement mode, and Pause beside it", () => {
    const p = mounted();
    p.store.dispatch(A.arSupported(true));
    p.train();
    expect(p.control()).toMatchObject({
      ...{ main: "Start AR", second: "Pausewithout AR" },
    });
    p.el("main").click();
    expect(p.onAr).toHaveBeenCalledOnce();
    p.store.dispatch(A.arRequested());
    expect(p.control()).toMatchObject({ main: "Starting", second: null });
    expect(p.el("main").disabled).toBe(true);
    p.store.dispatch(A.arStarted(0));
    expect(p.shows("overlay")).toBe(true);
    const part = { fps: 30, losses: 1, stepsPerS: 0 } as never;
    p.store.dispatch(A.arMeasured({ result: part, at: 1, early: true }));
    p.store.dispatch(A.arEnded());
    expect(p.shows("overlay")).toBe(false);
    expect(p.el("results").textContent).toMatch(/30\.0 pictures a second/);
    expect(p.control()).toMatchObject({ main: "Pause", second: null });
  });
});

describe("a walk of several pieces", () => {
  const asked = (measured = true) => {
    const p = mounted();
    p.store.dispatch(A.opening());
    p.store.dispatch(A.opened({ pieces: 4 }));
    p.store.dispatch(A.photoShown());
    p.store.dispatch(A.asked({ minutes: 45, first: 12, measured }));
    return p;
  };
  const step = (n: number) => A.stepped({ step: n, from: 0, until: 8000 });

  // Why this test matters: this one tap decides about an hour. Both ways must
  // be there with what they cost, "Make all" as the one that stands out, and no
  // tap meant for something else may take it.
  it("asks which are made, on the same card and control", async () => {
    const p = asked();
    expect(p.words()).toBe(
      "This walk makes 4\u00a0splats, about 45 minutes / One after the other, by themselves. Keep this page open and in front.",
    );
    expect(p.control()).toEqual({
      ...{ main: "Make all", second: "Only the firstabout 12 min", wait: null },
    });
    expect(p.el("main").classList.contains("strong")).toBe(true);
    expect(p.shows("now")).toBe(false);
    p.el("main").click();
    p.el("second").click();
    expect(p.onChoose).not.toHaveBeenCalled();
    await p.settle();
    p.el("main").click();
    expect(p.onChoose.mock.calls).toEqual([["all"]]);
    p.store.dispatch(A.minutesLeft(44));
    expect(p.control()).toEqual({
      ...{ main: null, second: null, wait: "44 min\nin all" },
    });
    expect(p.words()).toMatch(/^Getting your photos ready \/ Splat 1 of 4\./);
    const q = asked(false);
    expect(q.words()).toMatch(/guess/);
    await q.settle();
    q.el("second").click();
    expect(q.onChoose.mock.calls).toEqual([["first"]]);
    expect(q.words()).toMatch(/only its first part/);
  });

  // Why this test matters: somebody comes back after twenty minutes. The card
  // must say which splat it is at, that the picture went on, and which is
  // missing.
  it("says which splat it is at, and what is missing so far", () => {
    const p = asked();
    p.store.dispatch(A.chosen("all"));
    p.store.dispatch(step(100));
    expect(p.words()).toMatch(/^Getting sharper by itself \/ Splat 1 of 4\./);
    p.store.dispatch(A.leftOut("no memory"));
    p.store.dispatch(A.photoShown());
    expect(p.words()).toMatch(
      /Splat 2 of 4, now in the picture\. Splat 1 could not be made and is left out\./,
    );
    p.store.dispatch(A.ended(result));
    p.store.dispatch(A.leftOut("no memory"));
    p.store.dispatch(A.ended(result));
    expect(p.words()).toMatch(
      /^2 of 4 splats are ready \/ Splats 1 and 3 could not be made and are left out\. Save puts all of it into one file\./,
    );
    expect(p.control()).toEqual(OVER);
  });

  // Why this test matters: whoever has to leave needs what is finished as a
  // file, and must see that the run is not over with it.
  it("offers Save now while it is held, once a splat is finished", async () => {
    const p = asked();
    p.store.dispatch(A.chosen("all"));
    p.store.dispatch(step(100));
    p.store.dispatch(A.paused());
    expect(p.shows("now")).toBe(false);
    p.store.dispatch(A.continued());
    p.store.dispatch(A.ended(result));
    p.store.dispatch(step(100));
    expect(p.shows("now")).toBe(false);
    p.store.dispatch(A.paused());
    expect(p.shows("now")).toBe(true);
    expect(p.words()).toMatch(/Save now gives you splat 1/);
    expect(p.control()).toEqual({
      ...{ main: "Continue", second: "Good enoughthen comes splat 3" },
      wait: null,
    });
    p.el("now").click();
    expect(p.onSave).toHaveBeenCalledOnce();
    expect(p.control()).toMatchObject({ main: "Saving", second: null });
    expect(p.shows("now")).toBe(false);
    await p.saveEnds(true);
    expect(p.words()).toMatch(
      /^Saved \/ Splat 1 is in your downloads.*others can still be made/,
    );
    expect(p.control().main).toBe("Continue");
    await p.settle();
    p.el("main").click();
    expect(p.words()).toMatch(/^Getting sharper/);
  });

  // Why this test matters: a failed save in the pause must be told of, like one
  // at the end; and Continue must still be there.
  it("says when Save now did not work", async () => {
    const p = asked();
    p.store.dispatch(A.chosen("all"));
    p.store.dispatch(A.ended(result));
    p.store.dispatch(step(100));
    p.store.dispatch(A.paused());
    p.el("now").click();
    await p.saveEnds(new Error("no room"));
    expect(p.words()).toMatch(/^Saving did not work/);
    expect(p.shows("now")).toBe(true);
  });

  // Why this test matters: between two splats there is none to end, and where
  // going on killed the page twice, saving comes first.
  it("comes back between two splats with what can be done there", () => {
    const back = (over: object) => {
      const p = mounted();
      p.store.dispatch(A.earlierRun("opening"));
      p.store.dispatch(
        A.cameBack({
          ...{ step: 8000, until: 8000, over: "itself", result, stopped: 1 },
          ...{ goal: 3, piece: 1, finished: [1], leftOut: [], ...over },
        }),
      );
      return p;
    };
    const p = back({});
    expect(p.words()).toMatch(
      /still here \/ Go on with splat 2 of 3\. Save now gives you splat 1/,
    );
    expect(p.control()).toEqual({ main: "Go on", second: null, wait: null });
    expect(p.shows("now")).toBe(true);
    expect(p.shows("other")).toBe(true);
    // A save under way would keep a chosen file from opening.
    p.store.dispatch(A.sortingStarted());
    expect(p.shows("now")).toBe(false);
    const q = back({ stopped: 2 });
    expect(q.words()).toMatch(/stopped twice at splat 2 of 3/);
    expect(q.control()).toEqual({
      ...{ main: "Save now", second: "Go ontries again", wait: null },
    });
    expect(q.shows("now")).toBe(false);
  });

  // Why this test matters: a zip where one file was expected looks like the
  // wrong button.
  it("says when the export is a file for each splat", () => {
    const p = asked();
    p.store.dispatch(A.chosen("all"));
    for (let i = 0; i < 4; i++) p.store.dispatch(A.ended(result));
    p.store.dispatch(A.exportOpened());
    p.store.dispatch(A.exportOffered({ spz: 2e6, ply: 9e8, zipped: true }));
    expect(p.words()).toMatch(/One file for each splat, together in a zip/);
  });
});

describe("the card of words", () => {
  // Why this test matters: it covers the picture, so it has to go; and it is
  // the only place that says the page must stay open, so it has to come back.
  it("fades while it trains, and comes back when it is needed", async () => {
    const p = mounted();
    p.train();
    const read = () => vi.advanceTimersByTimeAsync(9500);
    expect(p.away()).toBe(false);
    await read();
    expect(p.away()).toBe(true);
    // Each batch of steps draws the page; that alone is no news.
    p.store.dispatch(A.stepped({ step: 1300, from: 0, until: 8000 }));
    expect(p.away()).toBe(true);

    document.dispatchEvent(new Event("visibilitychange"));
    expect(p.away()).toBe(false);
    await read();
    expect(p.away()).toBe(true);

    const touch = (type: string, clientX: number) =>
      p.page.view.dispatchEvent(new MouseEvent(type, { clientX }));
    touch("pointerdown", 100);
    touch("pointerup", 180);
    expect(p.away()).toBe(true);
    touch("pointerdown", 100);
    touch("pointerup", 103);
    expect(p.away()).toBe(false);
    await read();
    expect(p.away()).toBe(true);

    p.store.dispatch(A.paused());
    expect(p.away()).toBe(false);
    await read();
    expect(p.away()).toBe(false);
  });

  // Why this test matters: a timer or a listener left behind would touch a
  // page that is gone.
  it("leaves nothing behind", () => {
    const p = mounted();
    p.train();
    p.page.dispose();
    expect(vi.getTimerCount()).toBe(0);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("saving", () => {
  const ended = async () => {
    const p = mounted();
    p.train();
    p.store.dispatch(A.ended(result));
    await p.settle();
    return p;
  };

  // Why this test matters: packing takes seconds. Without a word the button
  // looks dead, and a second tap would save the file twice.
  it("says that it saves, takes no second tap, and says when it is done", async () => {
    const p = await ended();
    p.el("main").click();
    expect(p.control().main).toBe("Saving");
    expect(p.el("main").disabled).toBe(true);
    p.el("main").click();
    expect(p.onSave).toHaveBeenCalledOnce();
    await p.saveEnds(true);
    expect(p.control().main).toBe("Save again");
    expect(p.el("main").disabled).toBe(false);
    expect(p.words()).toMatch(/^Saved/);
  });

  // Why this test matters: the splat is on no other place of the device; a
  // failure nobody is told of is a lost splat.
  it("says that it failed and can be tried again", async () => {
    const p = await ended();
    p.el("main").click();
    await p.saveEnds(new Error("no room"));
    expect(p.words()).toMatch(/did not work/);
    expect(p.control().main).toBe("Save");
    p.el("main").click();
    await p.saveEnds(true);
    expect(p.words()).toMatch(/^Saved/);
  });

  // Why this test matters: nobody knows what became of the download, so the page
  // must not say "Saved", and another try stays what it waits for.
  it("says that the chosen file was not written, and offers to save again", async () => {
    const p = await ended();
    p.el("main").click();
    await p.saveEnds("unproven");
    expect(p.words()).toMatch(
      /^The chosen file could not be written .*download was started instead/,
    );
    expect(p.control().main).toBe("Save again");
    expect(p.el("main").classList.contains("strong")).toBe(true);
    p.el("main").click();
    await p.saveEnds(true);
    expect(p.words()).toMatch(/^Saved/);
  });

  // Why this test matters: closing the browser's dialog saves nothing, so the
  // page must claim neither a file nor a fault.
  it("says nothing when the person closed the dialog", async () => {
    const p = await ended();
    p.el("main").click();
    await p.saveEnds(false);
    expect(p.words()).toMatch(/^Your splat is ready/);
    expect(p.el("main").disabled).toBe(false);
  });
});

describe("exporting the splat alone", () => {
  const SIZES = { spz: 2.4 * 1024 ** 2, ply: 21.5 * 1024 ** 2 };
  /** The run is over and "Export splat" was tapped, long after it came. */
  async function opened() {
    const p = mounted();
    p.train();
    p.store.dispatch(A.ended(result));
    await p.settle();
    p.el("second").click();
    return p;
  }
  async function choosing(sizes: FileSizes = SIZES) {
    const p = await opened();
    await p.filesMade(sizes);
    await p.settle();
    return p;
  }

  // Why this test matters: making the small file takes a phone seconds. The
  // choice is between sizes, so they must be there, and be the real ones.
  it("says that it works, then offers both files with their sizes", async () => {
    const p = await opened();
    expect(p.control()).toMatchObject({ main: "One moment", second: null });
    expect(p.el("main").disabled).toBe(true);
    expect(p.words()).toMatch(/^Getting the files ready/);
    await p.filesMade(SIZES);
    expect(p.control()).toEqual({
      ...{ main: "SPZ, small, 2.4 MB", wait: null },
      second: "PLY, 21.5 MBfull, for editing",
    });
    expect(p.el("main").classList.contains("strong")).toBe(true);
    expect(p.onExport).not.toHaveBeenCalled();
  });

  // Why this test matters: an exported file is not the walk: without the zip
  // the line, the poses and the log are gone. Save must still be asked for.
  it("hands over the chosen file, and still offers Save after it", async () => {
    for (const [button, kind] of [
      ["main", "spz"],
      ["second", "ply"],
    ] as const) {
      const p = await choosing();
      p.el(button).click();
      expect(p.onExport.mock.calls).toEqual([[kind]]);
      expect(p.control()).toMatchObject({ main: "Exporting", second: null });
      expect(p.el("main").disabled).toBe(true);
      await p.saveEnds(true);
      expect(p.words()).toMatch(/^Exported .*Save keeps the whole walk/);
      expect(p.control()).toEqual(OVER);
      expect(p.el("main").classList.contains("strong")).toBe(true);
    }
  });

  // Why this test matters: nothing on the device holds the file yet; a failure
  // nobody is told of looks like a file in the downloads.
  it("says when it did not work, and can be tried again", async () => {
    const p = await choosing();
    p.el("main").click();
    await p.saveEnds(new Error("no room"));
    expect(p.words()).toMatch(/^Exporting did not work/);
    expect(p.control()).toEqual(OVER);
    const q = await opened();
    await q.filesMade(new Error("no memory"));
    expect(q.words()).toMatch(/^Exporting did not work/);
    await q.settle();
    q.el("second").click();
    await q.filesMade(SIZES);
    expect(q.control().main).toMatch(/^SPZ/);
  });

  // Why this test matters: closing the browser's dialog exports nothing, and
  // may only mean the other file.
  it("goes back to the choice when the person closed the dialog", async () => {
    const p = await choosing();
    p.el("main").click();
    await p.saveEnds(false);
    expect(p.words()).toMatch(/^Export splat/);
    expect(p.control().main).toMatch(/^SPZ/);
  });

  // Why this test matters: whoever opened the choice by mistake needs a way
  // back to Save, and the picture is all there is beside the control.
  it("closes at a tap on the picture, and not at a drag", async () => {
    const p = await choosing();
    const touch = (type: string, clientX: number) =>
      p.page.view.dispatchEvent(new MouseEvent(type, { clientX }));
    touch("pointerdown", 100);
    touch("pointerup", 180);
    expect(p.control().main).toMatch(/^SPZ/);
    touch("pointerdown", 100);
    touch("pointerup", 102);
    expect(p.control()).toEqual(OVER);
    expect(p.words()).toMatch(/^Your splat is ready/);
  });

  // Why this test matters: who works with a keyboard cannot tap the picture,
  // and would have to export a file to get back to Save.
  it("closes at Escape, and at no other key", async () => {
    const p = await choosing();
    const press = (key: string) =>
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true }),
      );
    // The view goes home at Escape: not while it closes something.
    const beyond = vi.fn();
    window.addEventListener("keydown", beyond);
    press("a");
    expect(p.control().main).toMatch(/^SPZ/);
    expect(beyond).toHaveBeenCalledTimes(1);
    press("Escape");
    expect(p.control()).toEqual(OVER);
    expect(beyond).toHaveBeenCalledTimes(1);
    press("Escape");
    expect(beyond).toHaveBeenCalledTimes(2);
    window.removeEventListener("keydown", beyond);
  });

  // Why this test matters: the choice opens under the finger that asked for
  // it, and Save comes back under the one that chose. The second half of a
  // double tap would send off a file nobody chose.
  it("takes no second half of a double tap for a choice, or for Save", async () => {
    const p = await opened();
    await p.filesMade(SIZES);
    p.el("second").click();
    p.el("main").click();
    expect(p.onExport).not.toHaveBeenCalled();
    await p.settle();
    p.el("main").click();
    await p.saveEnds(true);
    p.el("main").click();
    expect(p.onSave).not.toHaveBeenCalled();
    await p.settle();
    p.el("main").click();
    expect(p.onSave).toHaveBeenCalledOnce();
    expect(p.control()).toMatchObject({ main: "Saving", second: null });
  });

  // Why this test matters: the full file is always there, and then it is the
  // one thing to do; a small one of no size would be an offer that fails.
  it("offers the full file alone where the small one could not be made", async () => {
    const p = await choosing({ ...SIZES, spz: null });
    expect(p.control()).toMatchObject({
      ...{ main: "PLY, full, 21.5 MB", second: null },
    });
    expect(p.words()).toMatch(/could not be made/);
    p.el("main").click();
    expect(p.onExport.mock.calls).toEqual([["ply"]]);
  });
});

describe("a run that came back", () => {
  function came(over: Partial<Parameters<typeof A.cameBack>[0]> = {}) {
    const p = mounted();
    p.store.dispatch(A.earlierRun("opening"));
    p.store.dispatch(
      A.cameBack({
        ...{ step: 3000, until: 8000, over: null, result: null, stopped: 1 },
        ...over,
      }),
    );
    return p;
  }
  const strong = (p: ReturnType<typeof mounted>) =>
    p.el("main").classList.contains("strong");

  // Why this test matters: three ways out of one state, and exactly one of
  // them may stand out: going on, until it has failed twice.
  it("offers to go on, to keep it, and quietly another recording", () => {
    const p = came();
    expect(p.control()).toEqual({
      ...{ main: "Go on", second: "Good enoughends it here", wait: null },
    });
    expect(strong(p)).toBe(true);
    expect(p.shows("other")).toBe(true);
    const twice = came({ stopped: 2 });
    expect(twice.control()).toEqual({
      ...{ main: "Good enough", second: "Go ontries again", wait: null },
    });
    expect(strong(twice)).toBe(true);
    const over = came({ step: 8000, over: "itself", result });
    expect(over.control()).toEqual(OVER);
    expect(over.shows("other")).toBe(true);
  });

  // Why this test matters: the recording is not there any more to be asked, and
  // a file that is only the first part must not pass for the whole walk.
  it("still says that it is only the first part of a long walk", () => {
    const over = { step: 8000, over: "itself", result, pieces: 3 } as const;
    const p = came(over);
    expect(p.words()).toMatch(/first part of your walk/);
    p.store.dispatch(A.saveChanged("saving"));
    p.store.dispatch(A.saveChanged("saved"));
    expect(p.words()).toMatch(/first part of your walk/);
    expect(came({ ...over, pieces: 1 }).words()).not.toMatch(/first part/);
  });

  // Why this test matters: a button for a card that is not there leads into an
  // error; the splat can be kept all the same.
  it("offers only to keep it where the card is refused", () => {
    const p = came();
    p.store.dispatch(A.probed("no-adapter"));
    expect(p.control()).toMatchObject({ main: "Good enough", second: null });
    // A saved splat needs no such card.
    expect(p.shows("other")).toBe(true);
    p.store.dispatch(A.sortingStarted());
    p.store.dispatch(A.turnedAway({ head: "No card", body: ["Update it."] }));
    expect(p.words()).toBe("No card / Update it.");
    p.el("main").click();
  });

  // Why this test matters: the way to another recording is only for a splat
  // from before; beside a run it would throw the run away.
  it("takes the way to another recording back once it went on", async () => {
    const p = came();
    await p.settle();
    p.el("main").click();
    expect(p.onGoOn).toHaveBeenCalledOnce();
    expect(p.shows("other")).toBe(false);
    expect(p.control()).toEqual({ main: null, second: null, wait: "" });
  });

  // Why this test matters: the photos may be ready at once. The second half of
  // the tap on "Go on" would hold what it just started.
  it("does not take the second half of a double tap for Pause", async () => {
    const p = came();
    await p.settle();
    p.el("main").click();
    p.store.dispatch(A.stepped({ step: 3008, from: 0, until: 8000 }));
    await vi.advanceTimersByTimeAsync(300);
    p.el("main").click();
    expect(p.onPause).not.toHaveBeenCalled();
    await p.settle();
    p.el("main").click();
    expect(p.onPause).toHaveBeenCalledOnce();
  });

  // Why this test matters: "Save" comes where "Good enough" was, or beside it.
  // Hit by the same double tap it would open the browser's dialog.
  it.each([
    [1, "second"],
    [2, "main"],
  ])("does not take it for Save, stopped %i times", async (stopped, at) => {
    const p = came({ stopped });
    await p.settle();
    p.el(at).click();
    expect(p.onEnough).toHaveBeenCalledOnce();
    expect(p.control()).toEqual(OVER);
    await vi.advanceTimersByTimeAsync(300);
    p.el("main").click();
    p.el("second").click();
    expect(p.onSave).not.toHaveBeenCalled();
    expect(p.onExportFiles).not.toHaveBeenCalled();
    await p.settle();
    p.el("main").click();
    expect(p.onSave).toHaveBeenCalledOnce();
  });

  // Why this test matters: the view comes up under a finger that wanted to
  // open a recording.
  it("does not take a tap meant for the start page", () => {
    const p = came();
    p.el("main").click();
    p.el("second").click();
    expect(p.onGoOn).not.toHaveBeenCalled();
    expect(p.onEnough).not.toHaveBeenCalled();
  });

  // Why this test matters: until the splat is in the picture there is nothing
  // to see of it; the start page alone would look as if it was gone.
  it("is announced on the start page, which takes no recording meanwhile", () => {
    const p = mounted();
    const choose = p.el("choose");
    p.store.dispatch(A.earlierRun("looking"));
    p.store.dispatch(A.scanAsked(true));
    expect(choose.disabled).toBe(true);
    // A main button that a found splat takes away again invites a wrong tap.
    expect(p.shows("scan")).toBe(false);
    p.store.dispatch(A.earlierRun("none"));
    expect(choose.disabled).toBe(false);
    expect(p.shows("scan")).toBe(true);
    p.store.dispatch(A.earlierRun("opening"));
    expect(p.el("reading").textContent).toMatch(/earlier visit/);
    expect(p.shows("choose")).toBe(false);
    p.store.dispatch(A.earlierRun("damaged"));
    expect(p.shows("choose")).toBe(true);
    expect(p.el("reading").textContent).toMatch(/damaged/);
  });
});
