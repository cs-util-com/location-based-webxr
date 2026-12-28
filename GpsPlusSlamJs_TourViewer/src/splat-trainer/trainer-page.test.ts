// @vitest-environment jsdom
/**
 * Why these tests matter: the view renders from the store on every change,
 * and a naive re-render loses what the person was doing. These pin that one
 * recording shows one result however many pieces it is trained in, what is
 * said of a missing and of a softer part, the keyboard focus, the stop
 * dialog's live text and its target (Stop must stop the piece the dialog was
 * opened for, never the next one), and what the page shows while a slow step
 * runs: the read of a large recording, the trainer loading and the graphics
 * card being prepared.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { configureStore } from "@reduxjs/toolkit";

import {
  CENSUS,
  failCurrent,
  finishCurrent,
  plan,
  storeAt,
} from "../test-support/splat-trainer-fixtures.js";
import { viewerLinks } from "../splat-viewer/hand-over.js";
import type { TrainProgress } from "./trainer-adapter.js";
import {
  initialTrainerPageState,
  trainerPageActions as A,
  trainerPageReducer,
} from "./trainer-page-slice.js";
import {
  mountSplatTrainerPage,
  type MountedTrainerPage,
  type PageController,
  type PageEnvironment,
} from "./trainer-page.js";
import { minutesText } from "./trainer-words.js";
import { barTexts } from "./walk-texts.js";

let mounted: MountedTrainerPage | null = null;

afterEach(() => {
  mounted?.dispose();
  mounted = null;
  document.body.textContent = "";
  // A canvas spy restored here, not at the end of its test, cannot leak
  // into the next test when an assertion fails first.
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mount(
  store = storeAt(4),
  handheld = false,
  decode?: (blob: Blob) => Promise<CanvasImageSource>,
  log?: PageEnvironment["log"],
  viewer?: PageEnvironment["viewer"],
) {
  const root = document.createElement("div");
  document.body.append(root);
  const controller: PageController = {
    store,
    sides: {
      previews: new Map(),
      sharpLooks: new Map(),
      splats: new Map(),
      sharper: {
        previews: new Map(),
        sharpLooks: new Map(),
        splats: new Map(),
      },
    },
    chooseRecording: vi.fn(),
    save: vi.fn(() => Promise.resolve()),
  };
  mounted = mountSplatTrainerPage(root, controller, {
    win: window,
    handheld,
    ...(decode === undefined ? {} : { decode }),
    ...(log === undefined ? {} : { log }),
    ...(viewer === undefined ? {} : { viewer }),
  });
  const q = <T extends HTMLElement = HTMLElement>(sel: string): T => {
    const el = root.querySelector<T>(sel);
    if (el === null) throw new Error(`no ${sel}`);
    return el;
  };
  return { root, store, controller, q };
}

const ref = (name: string) => `[data-ref="${name}"]`;
/** Everything the page shows now: no text of a hidden part. */
function shownText(root: HTMLElement): string {
  const copy = root.cloneNode(true) as HTMLElement;
  for (const el of copy.querySelectorAll("[hidden]")) el.remove();
  return (copy.textContent ?? "").replace(/\s+/g, " ");
}
const LINE = [
  Array.from({ length: 121 }, (_, i) => ({
    atM: i,
    position: [i, 1.5, 0] as const,
    look: [0, 0, -1] as const,
  })),
];
/** A walk of `n` pieces of 30 m, with its line. */
function walkOf(n: number, trainer: "gpu" | "practice" = "gpu") {
  const store = storeAt(n, trainer);
  store.dispatch(A.readingStarted({ id: "r2", name: "walk.zip" }));
  store.dispatch(
    A.readFinished({ id: "r2", census: CENSUS, line: LINE, windows: plan(n) }),
  );
  return store;
}

describe("one recording, one splat", () => {
  // Why: a visitor recorded one walk; three pictures with three verdicts and
  // the word "stretch" told them about the trainer's memory instead.
  it("shows one picture, one verdict and one of each button, and never says stretch", () => {
    const store = walkOf(3);
    const { root, q, controller } = mount(
      store,
      false,
      undefined,
      undefined,
      (n) => `view/?n=${String(n)}`,
    );
    const said: string[] = [shownText(root)];
    store.subscribe(() => said.push(shownText(root)));
    store.dispatch(A.trainingStarted());
    for (const id of ["w0", "w1", "w2"]) {
      controller.sides.splats.set(id, new Blob([id]));
      finishCurrent(store);
    }
    expect(root.querySelectorAll(".print canvas")).toHaveLength(1);
    expect(q(ref("mark")).textContent).toBe("Good");
    expect(q(ref("head")).textContent).toBe("Your splat is ready");
    expect(q(ref("wayText")).textContent).toBe("Your whole walk, 90 m");
    expect(q(ref("lookLink")).getAttribute("href")).toBe("view/?n=null");
    for (const open of ["saveBtn", "frame"]) {
      q(ref(open)).click();
      said.push(shownText(root));
      q('.modal [data-act="close"]').click();
    }
    q(ref("sharperBtn")).click();
    q(ref("stopBtn")).click();
    said.push(shownText(root));
    expect(said.join(" ")).not.toMatch(/stretch/i);
    const labels = [...root.querySelectorAll("[aria-label]")].map((e) =>
      e.getAttribute("aria-label"),
    );
    expect(labels.join(" ")).not.toMatch(/stretch/i);
  });

  it("says where the walk is softer, and stops for no poor piece", () => {
    const store = walkOf(3);
    const { q } = mount(store);
    store.dispatch(A.trainingStarted());
    finishCurrent(store);
    finishCurrent(store, "poor");
    finishCurrent(store);
    // 23, 12 and 23 dB: weak together, and the middle is a class below.
    expect(q(ref("mark")).textContent).toBe("Weak");
    expect(q(ref("weaker")).textContent).toBe(
      "It is softer between 30 and 60 m.",
    );
    expect(q(ref("againBtn")).hidden).toBe(true);
    expect(q(ref("saveBtn")).hidden).toBe(false);
  });

  it("says nothing of the sort where it is the same all along", () => {
    const store = walkOf(2);
    const { q } = mount(store);
    store.dispatch(A.trainingStarted());
    finishCurrent(store);
    finishCurrent(store);
    expect(q(ref("weaker")).hidden).toBe(true);
    expect(q(ref("missing")).hidden).toBe(true);
    // A good splat needs no word about decibels.
    expect(q(ref("say")).hidden).toBe(true);
  });
});

describe("the walked line", () => {
  const drawn = (root: HTMLElement) =>
    [...root.querySelectorAll(`${ref("result")} [data-way] path[class]`)].map(
      (p) => p.getAttribute("class"),
    );
  // Why: it is the one sign of how far a long run is on the ground, and of
  // where the splat has a hole.
  it("fills as the walk is computed, and is dotted where a part is missing", () => {
    const store = walkOf(3);
    const { root } = mount(store);
    store.dispatch(A.trainingStarted());
    const progress = (fraction: number) =>
      store.dispatch(
        A.progressed({
          id: store.getState().current ?? "",
          attempt: 1,
          fraction,
          secondsLeft: null,
          previewEveryS: null,
          stage: "training",
        }),
      );
    expect(drawn(root)).toEqual([]);
    progress(0.2);
    const end = () =>
      Number(
        root
          .querySelector(`${ref("result")} .way-now`)
          ?.getAttribute("d")
          ?.split("L")
          .at(-1)
          ?.split(" ")[0],
      );
    const early = end();
    progress(0.8);
    expect(end()).toBeGreaterThan(early);
    finishCurrent(store);
    progress(0.5);
    expect(drawn(root)).toEqual(["way-ok", "way-now"]);
    failCurrent(store);
    failCurrent(store);
    finishCurrent(store);
    expect(drawn(root)).toEqual(["way-ok", "way-lost", "way-ok"]);
  });
});

describe("a part that is missing", () => {
  function gone(at: 0 | 1 | 2, over?: Parameters<typeof failCurrent>[1]) {
    const store = walkOf(3);
    const h = mount(store);
    store.dispatch(A.trainingStarted());
    for (const i of [0, 1, 2]) {
      if (i !== at) finishCurrent(store);
      else {
        failCurrent(store, over);
        if (store.getState().windows[i]?.status !== "done")
          failCurrent(store, over);
      }
    }
    return { ...h, text: h.q(ref("missingText")).textContent };
  }
  const POOR = {
    verdict: "poor",
    reasons: ["the trainer stopped"],
    say: "Training stopped: gone",
  } as const;

  it("is named by its metres, with a button beside it, and the rest is the splat", () => {
    const { q, store, text } = gone(2);
    expect(text).toBe(
      "The last 30 m are missing. This device ran out of memory there, two times.",
    );
    expect(q(ref("wayText")).textContent).toBe("60 m of your 90 m walk");
    expect(q(ref("head")).textContent).toBe("Your splat is ready");
    const button = q(ref("missingBtn"));
    expect(button.textContent).toBe("Try the missing 30 m again");
    button.click();
    expect(store.getState().current).toBe("w2");
  });

  it("is told apart by where it is", () => {
    expect(gone(0).text).toMatch(/^The first 30 m are missing\./);
    mounted?.dispose();
    expect(gone(1).text).toMatch(/^30 m are missing, between 30 and 60 m\./);
  });

  // Why: "ran out of memory" sends somebody closing apps; said without the
  // trainer's word it is a guess that costs them another hour.
  it("ran out of memory only when the trainer said so", () => {
    expect(gone(2, { judgement: POOR }).text).toBe(
      "The last 30 m are missing. The computing stopped unexpectedly there, two times.",
    );
    mounted?.dispose();
    // Tried once: a second try could not have helped.
    expect(gone(2, { judgement: { ...POOR, retryHelps: false } }).text).toMatch(
      /unexpectedly there\.$/,
    );
  });

  it("says on the picture that a place is tried again, and aloud why", () => {
    const store = walkOf(2);
    const { q } = mount(store);
    store.dispatch(A.trainingStarted());
    failCurrent(store);
    expect(q(ref("live")).textContent).toBe(
      "Trying this place again with less memory",
    );
    expect(q(ref("heard")).textContent).toBe(
      "That part ran out of memory. Trying it again with less.",
    );
    finishCurrent(store);
    failCurrent(store, { judgement: POOR });
    expect(q(ref("heard")).textContent).toContain("stopped unexpectedly");
  });

  it("is the whole walk when its only piece fails: why in words, and another try", () => {
    const store = walkOf(1);
    const { q } = mount(store);
    store.dispatch(A.trainingStarted());
    failCurrent(store, { judgement: POOR });
    failCurrent(store, { judgement: POOR });
    expect(q(ref("result")).hidden).toBe(true);
    expect(q(ref("bar")).hidden).toBe(true);
    expect(q(ref("haltHead")).textContent).toBe("There is no splat");
    expect(q(ref("haltText")).textContent).toBe(
      "The computing stopped unexpectedly, two times. Training stopped: gone The recording is still loaded.",
    );
    q(ref("retryBtn")).click();
    expect(store.getState().current).toBe("w0");
    failCurrent(store);
    expect(q(ref("haltText")).textContent).toContain(
      "This device ran out of memory, two times. Closing other apps",
    );
    q(ref("haltOther")).click();
    expect(store.getState().phase).toBe("start");
  });
});

describe("what comes next", () => {
  const accents = (root: HTMLElement) =>
    [...root.querySelectorAll<HTMLElement>(".app .btn--accent")]
      .filter((b) => b.closest("[hidden]") === null)
      .map((b) => b.dataset.ref);
  function done(...verdicts: ("good" | "weak" | "poor")[]) {
    const store = walkOf(verdicts.length);
    const h = mount(store, false, undefined, undefined, () => "view/");
    store.dispatch(A.trainingStarted());
    for (const [i, v] of verdicts.entries()) {
      h.controller.sides.splats.set(`w${String(i)}`, new Blob(["x"]));
      finishCurrent(store, v);
    }
    return h;
  }

  // Why: somebody who saves before they looked saves a surprise; both stay in
  // reach all the same.
  it("is to look, then to save, and both stay visible", () => {
    const { root, store, q } = done("good");
    expect(accents(root)).toEqual(["lookLink"]);
    expect(q(ref("saveBtn")).hidden).toBe(false);
    q(ref("lookLink")).addEventListener("click", (e) => e.preventDefault());
    q(ref("lookLink")).click();
    expect(store.getState().looked).toBe(true);
    expect(accents(root)).toEqual(["saveBtn"]);
    expect(q(ref("lookLink")).hidden).toBe(false);
    store.dispatch(A.saveSucceeded({}));
    expect(accents(root)).toEqual([]);
    expect(q(ref("head")).textContent).toBe("Saved");
  });

  it("is another try for a walk that is not good enough, after a question", () => {
    const { root, store, q } = done("poor", "poor");
    expect(accents(root)).toEqual(["againBtn"]);
    expect(q(ref("mark")).textContent).toBe("Not good enough");
    expect(q(ref("reasons")).textContent).toBe("photos far apart");
    expect(q(ref("say")).textContent).toContain("12.0 dB");
    expect(q(ref("next")).hidden).toBe(true);
    q(ref("againBtn")).click();
    expect(q(".modal").textContent).toContain("is lost");
    q('.modal [data-act="close"]').click();
    expect(store.getState().phase).toBe("done");
    q(ref("againBtn")).click();
    q('.modal [data-act="again"]').click();
    expect(store.getState()).toMatchObject({
      phase: "training",
      queue: ["w1"],
    });
  });

  it("can be to save it anyway", () => {
    const { store, q } = done("poor");
    expect(q(ref("saveBtn")).textContent).toBe("Save anyway");
    q(ref("saveBtn")).click();
    expect(q(ref("saveContents")).textContent).toBe(
      "The file holds your whole walk, 30 m. It is marked as not good enough.",
    );
    // Why: a dialog that was closed saved nothing, so nothing is decided.
    const head = q(ref("head")).textContent;
    q('.modal [data-act="close"]').click();
    expect(q(ref("head")).textContent).toBe(head);
    expect(store.getState().windows[0]?.decision).toBeNull();
  });

  it.each([true, false])(
    "links to the viewer only where a walk can be handed over: %s",
    (channel) => {
      // Why: without a channel between tabs the viewer would wait for a walk
      // that never comes.
      vi.stubGlobal("BroadcastChannel", channel ? class {} : undefined);
      const store = walkOf(1);
      const { q, controller } = mount(
        store,
        ...([false, undefined, undefined] as const),
        viewerLinks("ab"),
      );
      store.dispatch(A.trainingStarted());
      controller.sides.splats.set("w0", new Blob(["a"]));
      finishCurrent(store);
      expect(q(ref("lookLink")).hidden).toBe(!channel);
      expect(q(ref("lookLink")).getAttribute("href")).toBe(
        channel ? "view/?from=ab" : null,
      );
      // The closer look stands in for it.
      expect(q(ref("lookBtn")).hidden).toBe(channel);
      q(ref(channel ? "frame" : "lookBtn")).click();
      expect(q("#splat-modal-head").textContent).toBe("Your splat");
    },
  );
});

describe("census and the trainer", () => {
  it("offers the practice run only with the practice trainer", () => {
    const { q } = mount(storeAt(4, "practice"));
    expect(q('[data-ref="startBtn"]').hidden).toBe(false);
    expect(q('[data-ref="modeChip"]').hidden).toBe(false);
  });

  // Why: the GPU trainer trains for real, so the page offers the start
  // and shows no practice chip.
  it("offers a real run, not a practice one, with the GPU trainer", () => {
    const { q } = mount(storeAt(4, "gpu"));
    expect(q('[data-ref="startBtn"]').hidden).toBe(false);
    expect(q('[data-ref="modeChip"]').hidden).toBe(true);
    expect(q('[data-ref="censusLead"]').textContent).toContain("40 photos");
  });

  // Why: a photo left out for its size is in the file, so "missing from the
  // file" would send its creator looking for a damaged recording; each
  // reason needs its own count and words.
  it("says apart how many photos are missing and how many have another size", () => {
    const leadFor = (skippedFrames: number, otherSizeFrames: number) => {
      const store = storeAt(1);
      store.dispatch(A.readingStarted({ id: "r2", name: "walk.zip" }));
      store.dispatch(
        A.readFinished({
          id: "r2",
          census: { ...CENSUS, skippedFrames, otherSizeFrames },
          line: [],
          windows: plan(1),
        }),
      );
      const { q } = mount(store);
      const text = q('[data-ref="censusLead"]').textContent;
      mounted?.dispose();
      return text;
    };
    expect(leadFor(0, 0)).not.toMatch(/left out/);
    const sizes = leadFor(0, 3);
    expect(sizes).toContain(
      "3 photos have another size than the rest, or none recorded, and are left out.",
    );
    expect(sizes).not.toContain("missing from the file");
    const both = leadFor(2, 1);
    expect(both).toContain("2 photos are missing from the file and left out.");
    expect(both).toContain(
      "1 photo has another size than the rest, or none recorded, and is left out.",
    );
  });
});

describe("a device that cannot make a splat", () => {
  const refusedBy = (
    kind: "no-webgpu" | "no-adapter",
    detail: string,
    handheld: boolean,
  ) => {
    const store = configureStore({
      reducer: trainerPageReducer,
      preloadedState: initialTrainerPageState("gpu"),
    });
    store.dispatch(A.probeFinished(kind, detail));
    const { q } = mount(store, handheld);
    return {
      head: q('[data-ref="refusalHead"]').textContent,
      body: q('[data-ref="refusalBody"]').textContent,
    };
  };

  // Why: a phone does this, so a refusal names what is missing here and never
  // the kind of device, nor a desktop computer as the only way.
  it.each([true, false])(
    "is told what is missing, not to use a desktop computer (handheld: %s)",
    (handheld) => {
      const none = refusedBy("no-webgpu", "", handheld);
      expect(none.head).toBe("This browser cannot make splats");
      expect(none.body).toContain("WebGPU");
      mounted?.dispose();
      const card = refusedBy(
        "no-adapter",
        "The browser offers none.",
        handheld,
      );
      expect(card.head).toBe("This page gets no graphics card");
      expect(card.body).toContain("The browser offers none.");
      expect(`${none.body}${card.body}`).not.toMatch(/desktop|computer|phone/i);
    },
  );
});

describe("the start screen", () => {
  // Why: a visitor without a recording has nothing to drop here and must
  // learn where one comes from.
  it("says where the file comes from, with a link to the Recorder", () => {
    const { q } = mount();
    const link = q<HTMLAnchorElement>(".drop-card a");
    expect(link.href).toBe("https://gps.csutil.com/recorder/");
    expect(link.closest("p")?.textContent).toContain(
      "a recording made with the Recorder app on an Android phone",
    );
  });

  it("asks a phone only to choose, since nothing can be dropped there", () => {
    expect(mount(storeAt(2), true).q(ref("dropHint")).hidden).toBe(true);
    mounted?.dispose();
    expect(mount(storeAt(2)).q(ref("dropHint")).hidden).toBe(false);
  });
});

describe("words that hold on a phone and on a computer", () => {
  // Why: the page also runs on a phone, where "on this computer" is false
  // and a recording was not saved "on your phone" but on this one.
  it("name neither device", () => {
    const { root, store } = mount(storeAt(2, "gpu"));
    const said = () => root.textContent ?? "";
    expect(said()).toContain("Everything happens on this device.");
    expect(said()).not.toMatch(/on this computer|your phone/);
    store.dispatch(A.trainingStarted());
    store.dispatch(
      A.progressed({
        id: "w0",
        attempt: 1,
        stage: "training",
        fraction: 0,
        secondsLeft: null,
        previewEveryS: null,
      }),
    );
    expect(said()).toContain("Measuring how fast this device is...");
    root.querySelector<HTMLElement>('[data-ref="stopBtn"]')?.click();
    expect(said()).toContain("Nothing is finished yet.");
    expect(said()).not.toMatch(/on this computer|this computer is/);
  });

  // Why: Windows and some file managers call a zip by its older type name;
  // the picker then greys the recording out.
  it("offers a zip under both of its type names", () => {
    const { q } = mount();
    expect(q<HTMLInputElement>('[data-ref="fileInput"]').accept).toBe(
      ".zip,application/zip,application/x-zip-compressed",
    );
  });
});

describe("the stop dialog", () => {
  it("shows live progress and stops the stretch it was opened for", () => {
    const { root, store, q } = mount();
    store.dispatch(A.trainingStarted());
    store.dispatch(
      A.progressed({
        id: "w0",
        attempt: 1,
        fraction: 0.2,
        secondsLeft: 30,
        previewEveryS: 3,
        stage: "training",
      }),
    );
    q<HTMLButtonElement>('[data-ref="stopBtn"]').click();
    const text = () =>
      root.ownerDocument.querySelector('[data-ref="stopText"]')?.textContent;
    expect(text()).toContain("works on now is 20 % done");
    store.dispatch(
      A.progressed({
        id: "w0",
        attempt: 1,
        fraction: 0.6,
        secondsLeft: 10,
        previewEveryS: 1,
        stage: "training",
      }),
    );
    expect(text()).toContain("works on now is 60 % done");
    // The piece finishes while the dialog is open: the next one must not start,
    // and Stop must not stop it.
    finishCurrent(store, "good");
    expect(text()).toBe(
      "30 m are finished and stay on this device. The rest waits until you choose.",
    );
    expect(store.getState().windows[1]?.status).toBe("waiting");
    q<HTMLButtonElement>('[data-act="stop"]').click();
    const s = store.getState();
    expect(s.phase).toBe("stopped");
    expect(s.windows[0]?.status).toBe("done");
    expect(s.windows[1]?.status).toBe("waiting");
    expect(q('[data-ref="veil"]').hidden).toBe(true);
  });

  // Why: whoever stopped must see what is kept and be able to take it along.
  it("leaves a card with what is kept, and Continue goes on", () => {
    const { store, q } = mount(walkOf(3));
    store.dispatch(A.trainingStarted());
    finishCurrent(store);
    store.dispatch(A.stopAsked());
    store.dispatch(A.stopConfirmed({ id: "w1" }));
    expect(q(ref("haltHead")).textContent).toBe("Stopped");
    expect(q(ref("haltText")).textContent).toBe(
      "The first 30 m are computed and kept. The recording is still loaded.",
    );
    q(ref("haltSave")).click();
    expect(q(ref("saveContents")).textContent).toBe(
      "The file holds 30 m of your 90 m walk.",
    );
    store.dispatch(A.saveSucceeded({ download: true }));
    expect(q(ref("haltText")).textContent).toContain(
      "Download started: they are in the file.",
    );
    q(ref("continueBtn")).click();
    expect(store.getState().current).toBe("w1");
  });

  it("Keep going starts the held piece", () => {
    const { store, q } = mount();
    store.dispatch(A.trainingStarted());
    q<HTMLButtonElement>('[data-ref="stopBtn"]').click();
    finishCurrent(store, "good");
    q<HTMLButtonElement>('[data-act="close"]').click();
    expect(store.getState().windows[1]?.status).toBe("training");
  });
});

describe("the closer look", () => {
  /** A finished walk with a small look and a sharp copy kept,
   *  canvases that record what they draw, and a decode the test answers. */
  function finishedWithSharpCopy() {
    const painted: unknown[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      fillRect() {},
      drawImage: (p: unknown) => painted.push(p),
    } as unknown as CanvasRenderingContext2D);
    let answer: (p: CanvasImageSource) => void = () => {};
    const decode = vi.fn(
      () =>
        new Promise<CanvasImageSource>((resolve) => {
          answer = resolve;
        }),
    );
    const h = mount(storeAt(1), false, decode);
    h.store.dispatch(A.trainingStarted());
    finishCurrent(h.store, "good");
    const small = { width: 480, height: 360 } as unknown as CanvasImageSource;
    const blob = new Blob(["jpeg"]);
    h.controller.sides.previews.set("w0", small);
    h.controller.sides.sharpLooks.set("w0", blob);
    h.q(ref("frame")).click();
    const sharp = { close: vi.fn() };
    const land = async () => {
      answer(sharp as unknown as CanvasImageSource);
      await Promise.resolve();
      await Promise.resolve();
    };
    return { ...h, painted, decode, small, blob, sharp, land };
  }

  // Why: the loupe draws at 1200 px, and the tile's 480 px picture looked
  // soft there. It decodes the sharp copy while it is open, shows the
  // small picture until then, and lets the copy go when it closes.
  it("shows the sharp copy in the loupe and lets it go on close", async () => {
    const h = finishedWithSharpCopy();
    expect(h.decode).toHaveBeenCalledWith(h.blob);
    expect(h.painted.at(-1)).toBe(h.small);
    await h.land();
    expect(h.painted.at(-1)).toBe(h.sharp);
    expect(h.sharp.close).not.toHaveBeenCalled();
    h.q<HTMLButtonElement>('[data-act="close"]').click();
    expect(h.sharp.close).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });

  // Why: a decode that lands after the loupe closed belongs to no one;
  // kept, its pixels would stay held for the rest of the session.
  it("closes a sharp copy that arrives after the loupe closed", async () => {
    const h = finishedWithSharpCopy();
    h.q<HTMLButtonElement>('[data-act="close"]').click();
    await h.land();
    expect(h.sharp.close).toHaveBeenCalledTimes(1);
    expect(h.painted).not.toContain(h.sharp);
    vi.restoreAllMocks();
  });

  it("tells the walk's numbers, and the newest look while it is made", () => {
    const store = walkOf(2);
    const { q } = mount(store);
    store.dispatch(A.trainingStarted());
    q(ref("frame")).click();
    expect(q(".loupe-word").textContent).toBe("Still being made");
    finishCurrent(store, "weak");
    finishCurrent(store, "weak");
    expect(q(".loupe-word").textContent).toBe("Weak");
    expect(q(".numbers").textContent).toContain(
      "Sharpness between them18.0 dB",
    );
    expect(q(".numbers").textContent).toContain("Photos used10");
  });
});

describe("bar texts", () => {
  const at = (store: ReturnType<typeof storeAt>, bytes = 0) =>
    barTexts(store.getState(), bytes);

  it("measures before it estimates, and estimates in minutes or hours", () => {
    const store = storeAt(2, "gpu");
    store.dispatch(A.trainingStarted());
    expect(at(store)).toEqual(["Making your splat", "Loading the trainer..."]);
    const progress = (secondsLeft: number | null) =>
      store.dispatch(
        A.progressed({
          id: "w0",
          attempt: 1,
          fraction: 0.5,
          secondsLeft,
          previewEveryS: null,
          stage: "training",
        }),
      );
    progress(null);
    expect(at(store)?.[1]).toBe("Measuring how fast this device is...");
    // 120 s of this piece and 240 s of the next.
    progress(120);
    expect(at(store)?.[1]).toBe("About 6 min left");
    expect(minutesText(10 * 60)).toBe("about 10 min");
    expect(minutesText(3 * 3600)).toBe("about 3 hours");
    expect(minutesText(5)).toBe("about 1 min");
  });

  it("says nothing for a time that is not a number", () => {
    // Why: "about NaN min" or "about Infinity hours" is worse than no
    // estimate at all.
    expect(minutesText(Number.NaN)).toBe("");
    expect(minutesText(Number.POSITIVE_INFINITY)).toBe("");
    expect(minutesText(-5)).toBe("");
  });

  // Why: a browser without a save dialog only takes the download; whether it
  // was kept no page hears, so "Saved" would claim what nobody knows.
  it("names the file and its size, and a download where nothing says it was saved", () => {
    const store = storeAt(1, "gpu");
    store.dispatch(A.trainingStarted());
    finishCurrent(store);
    expect(at(store, 41.6e6)).toEqual([
      "One file, about 42 MB",
      "Not saved yet. It is lost when the page closes.",
    ]);
    expect(at(store, 5000)?.[0]).toBe("One file, under 1 MB");
    store.dispatch(A.saveSucceeded({ download: true }));
    expect(at(store)?.[0]).toBe("Download started");
    store.dispatch(A.saveSucceeded({}));
    expect(at(store)?.[0]).toBe("Saved");
  });

  it("fills over the whole walk", () => {
    const store = walkOf(4);
    const { q } = mount(store);
    store.dispatch(A.trainingStarted());
    finishCurrent(store);
    expect(q(`${ref("track")} span`).style.width).toBe("25%");
    finishCurrent(store);
    finishCurrent(store);
    finishCurrent(store);
    expect(q(ref("track")).hidden).toBe(true);
  });
});

describe("refusals by code", () => {
  function refusedWith(reason: string, code?: "no-depth") {
    const { store, q } = mount(storeAt(2));
    store.dispatch(A.anotherRecordingChosen());
    store.dispatch(A.readingStarted({ id: "r2", name: "b.zip" }));
    store.dispatch(
      A.readRefused(
        code === undefined ? { id: "r2", reason } : { id: "r2", reason, code },
      ),
    );
    return q('[data-ref="refusalHead"]').textContent;
  }

  it("says the recording has no depth only for the reader's no-depth refusal", () => {
    // Why: matching the word "depth" in the sentence called a recording
    // whose depth data was damaged a recording without depth.
    expect(refusedWith("No depth was recorded.", "no-depth")).toBe(
      "This recording has no depth",
    );
    expect(
      refusedWith("This recording's depth data does not include the lens."),
    ).toBe("This recording cannot be used");
  });
});

describe("saving", () => {
  function atSave() {
    const h = mount(storeAt(2));
    h.store.dispatch(A.trainingStarted());
    finishCurrent(h.store);
    finishCurrent(h.store);
    h.q<HTMLButtonElement>('[data-ref="saveBtn"]').click();
    return h;
  }

  it("says that the file holds the place and the way walked", () => {
    // Why: the walked line shows where somebody went. Who gives the file on
    // must know that before saving, not find it out from the receiver.
    const { q } = atSave();
    const said = q(".modal .modal-privacy").textContent;
    expect(said).toContain(
      "The file contains where it was recorded and the way that was walked.",
    );
    expect(said).toContain("Anyone you give it to can see both.");
  });

  it("cannot be cancelled while it saves", () => {
    // Why: closing the dialog mid-save left the page with no sign of the
    // save still running, and a second Save could start beside it.
    const { root, store, q } = atSave();
    store.dispatch(A.saveStarted());
    const cancel = q<HTMLButtonElement>('.modal [data-act="close"]');
    expect(cancel.disabled).toBe(true);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(q('[data-ref="veil"]').hidden).toBe(false);
    q('[data-ref="veil"]').dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );
    expect(q('[data-ref="veil"]').hidden).toBe(false);
    root.querySelector<HTMLButtonElement>('[data-ref="saveBtn"]')?.click();
    expect(store.getState().save.status).toBe("saving");
  });

  it("says what became of the picked file when saving fails", () => {
    const { store, q } = atSave();
    store.dispatch(A.saveStarted());
    store.dispatch(
      A.saveFailed({
        message: "disk full",
        left: 'The file "a.zip" you picked was not written, and may now be empty.',
      }),
    );
    const text = q(".save-error").textContent ?? "";
    expect(text).not.toContain("Nothing was lost");
    expect(text).toContain('The file "a.zip" you picked was not written');
  });
});

describe("focus and the rest of the page behind a dialog", () => {
  it("makes the page inert behind a dialog and gives the focus back on close", () => {
    // Why: with the page still reachable behind the veil, Tab walked out
    // of the dialog; on close the focus fell to the body, so a keyboard
    // user started again from the top of the page.
    const { root, store, q } = mount();
    store.dispatch(A.trainingStarted());
    const stop = q<HTMLButtonElement>('[data-ref="stopBtn"]');
    stop.focus();
    stop.click();
    const app = root.querySelector(".app");
    expect(app?.hasAttribute("inert")).toBe(true);
    q<HTMLButtonElement>('[data-act="close"]').click();
    expect(app?.hasAttribute("inert")).toBe(false);
    expect(document.activeElement).toBe(stop);
  });

  it("moves the focus to the new phase's action when its button goes away", () => {
    const { q } = mount();
    const start = q<HTMLButtonElement>('[data-ref="startBtn"]');
    start.focus();
    start.click();
    expect(document.activeElement).toBe(q('[data-ref="stopBtn"]'));
  });
});

describe("checking the graphics again", () => {
  it("shows the check running on its button, keeps the card, and says when nothing changed", () => {
    const { store, q } = mount(storeAt(2));
    store.dispatch(A.probeFinished("integrated"));
    const recheck = q<HTMLButtonElement>('[data-ref="gpuRecheck"]');
    recheck.click();
    expect(q('[data-ref="gpuWarn"]').hidden).toBe(false);
    expect(recheck.textContent).toBe("Checking...");
    expect(recheck.disabled).toBe(true);
    expect(recheck.getAttribute("aria-busy")).toBe("true");
    store.dispatch(A.probeFinished("integrated"));
    expect(recheck.textContent).toBe("Check again");
    expect(recheck.disabled).toBe(false);
    expect(q('[data-ref="gpuRecheckLine"]').textContent).toBe(
      "Still the built-in graphics.",
    );
    recheck.click();
    store.dispatch(A.probeFinished("ready"));
    expect(q('[data-ref="gpuWarn"]').hidden).toBe(true);
  });
});

describe("the page root", () => {
  it("carries the class its stylesheet is scoped under only while mounted", () => {
    // Why: every rule of the page's stylesheet is scoped under this class;
    // a root without it shows an unstyled page, and one that keeps it
    // after dispose keeps the page's colours on whatever comes next.
    const { root } = mount();
    expect(root.classList.contains("splat-page")).toBe(true);
    mounted?.dispose();
    mounted = null;
    expect(root.classList.contains("splat-page")).toBe(false);
  });
});

describe("reading a recording, as the page shows it", () => {
  function reading() {
    const store = configureStore({
      reducer: trainerPageReducer,
      preloadedState: initialTrainerPageState("gpu"),
    });
    store.dispatch(A.probeFinished("ready"));
    return store;
  }

  // Why: on a phone or a slow disk a large zip takes long to read, and a
  // page that shows nothing looks broken. From the first frame after the
  // pick the button is busy and a bar with a value shows how much is read.
  it("shows a busy button and a determinate bar from the first frame of the read", () => {
    const store = reading();
    const { q } = mount(store);
    const bar = q<HTMLProgressElement>('[data-ref="readBar"]');
    const choose = q<HTMLButtonElement>('[data-ref="chooseBtn"]');
    const line = q('[data-ref="readLine"]');
    expect(bar.hidden).toBe(true);
    store.dispatch(A.readingStarted({ id: "r1", name: "walk.zip" }));
    expect(bar.hidden).toBe(false);
    expect(bar.hasAttribute("value")).toBe(true);
    expect(bar.value).toBe(0);
    expect(choose.disabled).toBe(true);
    expect(choose.dataset.busy).toBe("true");
    expect(line.textContent).toBe("Reading the recording on this device...");
    store.dispatch(A.readProgressed({ id: "r1", done: 30, total: 120 }));
    expect(bar.value).toBeCloseTo(0.25);
    expect(line.textContent).toBe("Reading the recording on this device: 25 %");
    store.dispatch(
      A.readFinished({ id: "r1", census: CENSUS, line: [], windows: plan(2) }),
    );
    expect(bar.hidden).toBe(true);
    expect(q('[data-ref="census"]').hidden).toBe(false);
  });

  // Why: a refused read must not leave a bar standing or the button busy.
  it("takes the bar down and frees the button when the read is refused", () => {
    const store = reading();
    const { q } = mount(store);
    store.dispatch(A.readingStarted({ id: "r1", name: "walk.zip" }));
    store.dispatch(A.readProgressed({ id: "r1", done: 3, total: 4 }));
    store.dispatch(A.readRefused({ id: "r1", reason: "Not a recording." }));
    expect(q('[data-ref="readBar"]').hidden).toBe(true);
    expect(q('[data-ref="refusal"]').hidden).toBe(false);
    store.dispatch(A.anotherRecordingChosen());
    const choose = q<HTMLButtonElement>('[data-ref="chooseBtn"]');
    expect(choose.disabled).toBe(false);
    expect(choose.dataset.busy).toBeUndefined();
  });
});

describe("the picture while the walk is computed", () => {
  // Why: after "Make the splat" the trainer loads and the graphics card is
  // prepared before the first step; the picture says so at once.
  it("names what is done, and shows the newest look of the piece in training", () => {
    const painted: unknown[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      fillRect() {},
      drawImage: (p: unknown) => painted.push(p),
    } as unknown as CanvasRenderingContext2D);
    const store = walkOf(2);
    const { q, controller } = mount(store);
    const live = () => q(ref("live")).textContent;
    const stage = (stage: TrainProgress["stage"]) =>
      store.dispatch(
        A.progressed({
          id: store.getState().current ?? "",
          attempt: 1,
          fraction: 0.4,
          secondsLeft: null,
          previewEveryS: null,
          stage,
        }),
      );
    const look = (id: string) => {
      const p = { id } as unknown as CanvasImageSource;
      controller.sides.previews.set(id, p);
      store.dispatch(A.previewed({ id, attempt: 1 }));
      return p;
    };
    store.dispatch(A.trainingStarted());
    expect(live()).toBe("Loading the trainer");
    expect(q(ref("empty")).hidden).toBe(false);
    stage("preparing");
    expect(live()).toBe("Preparing the graphics card");
    stage("training");
    expect(live()).toBe("Computing the picture");
    const first = look("w0");
    expect(painted.at(-1)).toBe(first);
    expect(q(ref("empty")).hidden).toBe(true);
    stage("checking");
    expect(live()).toBe("Checking the result");
    finishCurrent(store, "weak");
    // Until the next piece has a look, the last one stays.
    expect(painted.at(-1)).toBe(first);
    const second = look("w1");
    expect(painted.at(-1)).toBe(second);
    finishCurrent(store, "good");
    // Then the best one: 23 dB against 18.
    expect(painted.at(-1)).toBe(second);
    expect(painted).toHaveLength(2);
  });

  // Why: the practice trainer draws pictures; a practice run must never be
  // taken for a splat.
  it("says in a practice run that it is a drawing", () => {
    expect(mount(walkOf(1, "practice")).q(ref("practice")).hidden).toBe(false);
    mounted?.dispose();
    const store = walkOf(1);
    const real = mount(store);
    store.dispatch(A.trainingStarted());
    expect(real.q(ref("practice")).hidden).toBe(true);
  });
});

/**
 * Why these tests matter: the log is what the person sends back after a
 * trial. It must be reachable while it trains and after a failure, and the
 * log of a run whose tab died must be offered before a new run replaces it.
 */
describe("the run's log", () => {
  const LOG = '[data-ref="logBtn"]';
  const clipboard = () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    return writeText;
  };
  afterEach(() => vi.unstubAllGlobals());

  const RAN = { hasRun: () => true };

  it("is not offered without a log, nor before there is a run", () => {
    const { q } = mount(storeAt(2, "gpu"));
    expect(q(LOG).hidden).toBe(true);
    // A second log button makes it unclear which runs will be copied.
    expect(
      document.querySelectorAll('button[data-ref$="LogBtn"]'),
    ).toHaveLength(0);
    mounted?.dispose();
    const fresh = configureStore({
      reducer: trainerPageReducer,
      preloadedState: initialTrainerPageState("gpu"),
    });
    const start = mount(fresh, false, undefined, {
      text: () => "0:00 a fact",
      kept: [],
      hasRun: () => false,
    });
    expect(start.q(LOG).hidden).toBe(true);
    fresh.dispatch(A.readingStarted({ id: "r1", name: "walk.zip" }));
    expect(start.q(LOG).hidden).toBe(false);
  });

  it("is copied as it is at the tap, and says so", async () => {
    const writeText = clipboard();
    let text = "0:00 reading";
    const { q } = mount(storeAt(2, "gpu"), false, undefined, {
      ...RAN,
      text: () => text,
      kept: [],
    });
    text = "0:00 reading\n1:00 stretch 1";
    q(LOG).click();
    expect(q(LOG).textContent).toBe("Copying...");
    await vi.waitFor(() => expect(q(LOG).textContent).toBe("Log copied"));
    expect(writeText).toHaveBeenCalledWith(text);
  });

  // Why: a run is over when the next recording is chosen, and its log was
  // out of reach from then on until that recording was read, which empties
  // the log.
  it("stays offered while another recording is chosen", () => {
    const { q, store } = mount(storeAt(2, "gpu"), false, undefined, {
      ...RAN,
      text: () => "0:00 stretch 1 failed",
      kept: [],
    });
    store.dispatch(A.anotherRecordingChosen());
    expect(store.getState().phase).toBe("start");
    expect(q(LOG).hidden).toBe(false);
  });

  // A crash can leave several tabs' logs and no live run to copy.
  it.each([false, true])(
    "copies all earlier logs with a live run %s",
    async (begun) => {
      const writeText = clipboard();
      const store = configureStore({
        reducer: trainerPageReducer,
        preloadedState: initialTrainerPageState("gpu"),
      });
      const { q } = mount(store, false, undefined, {
        hasRun: () => begun,
        text: () => (begun ? "now" : "device facts"),
        kept: ["newer", "older"],
      });
      expect(q(LOG).hidden).toBe(false);
      q(LOG).click();
      await vi.waitFor(() => expect(q(LOG).textContent).toBe("Log copied"));
      expect(writeText).toHaveBeenCalledWith(
        (begun ? "now\n\n" : "") +
          "--- an earlier log, 1 of 2 ---\nnewer\n\n--- an earlier log, 2 of 2 ---\nolder",
      );
    },
  );

  // A blocked browser has device facts but may have no run to share.
  it("hides the button without any run on a browser without WebGPU", () => {
    const store = configureStore({
      reducer: trainerPageReducer,
      preloadedState: initialTrainerPageState("gpu"),
    });
    store.dispatch(A.probeFinished("no-webgpu"));
    expect(
      mount(store, false, undefined, {
        text: () => "device",
        kept: [],
        hasRun: () => false,
      }).q(LOG).hidden,
    ).toBe(true);
  });

  it("is offered where the browser has no WebGPU", () => {
    const log = { text: () => "a fact", kept: ["old"], hasRun: () => false };
    const noGpu = configureStore({
      reducer: trainerPageReducer,
      preloadedState: initialTrainerPageState("gpu"),
    });
    noGpu.dispatch(A.probeFinished("no-webgpu"));
    expect(mount(noGpu, false, undefined, log).q(LOG).hidden).toBe(false);
  });
});
