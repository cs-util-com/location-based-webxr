// @vitest-environment jsdom
/**
 * Why these tests matter: this is where the visitor gives minutes of their
 * device away and then keeps one of two results. The page must say what it
 * takes, start only what was ticked, keep the first version usable all along,
 * and store the choice that was tapped and no other.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  finishCurrent,
  finishSharper,
  judged,
  sharperStoreAt,
  storeAt,
} from "../test-support/splat-trainer-fixtures.js";
import { keptVersion } from "./sharper-version.js";
import { trainerPageActions as A } from "./trainer-page-slice.js";
import {
  mountSplatTrainerPage,
  type MountedTrainerPage,
  type PageController,
} from "./trainer-page.js";

let mounted: MountedTrainerPage | null = null;
afterEach(() => {
  mounted?.dispose();
  mounted = null;
  document.body.textContent = "";
  vi.restoreAllMocks();
});

function mount(store = sharperStoreAt(2)) {
  const root = document.createElement("div");
  document.body.append(root);
  const tables = () => ({
    previews: new Map<string, CanvasImageSource>(),
    sharpLooks: new Map<string, Blob>(),
    splats: new Map<string, Blob>(),
  });
  const controller: PageController = {
    store,
    sides: { ...tables(), sharper: tables() },
    chooseRecording: vi.fn(),
    save: vi.fn(() => Promise.resolve()),
  };
  const decode = vi.fn((blob: Blob) =>
    Promise.resolve({
      blob,
      width: 60,
      height: 80,
      close: vi.fn(),
    } as unknown as CanvasImageSource),
  );
  mounted = mountSplatTrainerPage(root, controller, {
    win: window,
    handheld: true,
    decode,
    viewer: (n, version) => `view/?n=${String(n)}&v=${String(version)}`,
  });
  const q = <T extends HTMLElement = HTMLElement>(sel: string): T => {
    const el = root.querySelector<T>(sel);
    if (el === null) throw new Error(`no ${sel}`);
    return el;
  };
  const ref = (name: string) => q<HTMLButtonElement>(`[data-ref="${name}"]`);
  const act = (name: string) =>
    q<HTMLButtonElement>(`.modal [data-act="${name}"]`);
  return { root, store, controller, q, ref, act, decode };
}

const prints = (root: HTMLElement) => [
  ...root.querySelectorAll<HTMLElement>(".print"),
];

describe("the offer", () => {
  // Why: nothing may train before it is asked for, and the minutes come from
  // what the first version took here: 60 s times 2.5, twice.
  it("is made once the run is done, with this device's minutes, and Save stays first", () => {
    const store = storeAt(2);
    const { ref, q } = mount(store);
    store.dispatch(A.trainingStarted());
    finishCurrent(store);
    expect(ref("next").hidden).toBe(true);
    finishCurrent(store);
    expect(ref("next").hidden).toBe(false);
    expect(ref("sharperBtn").hidden).toBe(false);
    expect(ref("nextTime").textContent).toBe("about 5 min for both stretches");
    expect(store.getState().sharpen.current).toBeNull();
    expect(ref("saveBtn").classList).toContain("btn--accent");
    expect(q('[data-ref="sharperBtn"]').classList).not.toContain("btn--accent");
  });

  it("starts what is ticked and says what that takes", () => {
    const { store, ref, act, root } = mount();
    ref("sharperBtn").click();
    const boxes = [
      ...root.querySelectorAll<HTMLInputElement>(
        '.modal input[type="checkbox"]',
      ),
    ];
    expect(boxes.map((b) => b.checked)).toEqual([true, true]);
    expect(act("sharpen").textContent).toBe("Make both sharper, about 5 min");
    boxes[0]?.click();
    expect(act("sharpen").textContent).toMatch(
      /^Make stretch 2 sharper, about [23] min$/,
    );
    boxes[1]?.click();
    expect(act("sharpen").disabled).toBe(true);
    boxes[1]?.click();
    act("sharpen").click();
    expect(store.getState().sharpen).toMatchObject({
      current: "w1",
      queue: [],
    });
    expect(ref("veil").hidden).toBe(true);
  });

  it("asks nothing more for a walk of one stretch, and promises no number", () => {
    const { ref, root, q } = mount(sharperStoreAt(1));
    ref("sharperBtn").click();
    expect(root.querySelectorAll(".modal input")).toHaveLength(0);
    const text = q(".modal").textContent ?? "";
    expect(text).toContain("much the same");
    expect(text).not.toMatch(/dB|%|percent/);
  });

  // Why: one way per case, also in the closer look.
  it("stands in the closer look of a weak stretch, for that stretch alone", () => {
    const store = storeAt(2);
    const { root, act } = mount(store);
    store.dispatch(A.trainingStarted());
    finishCurrent(store, "weak");
    finishCurrent(store, "poor");
    const acts = (n: number) =>
      [
        ...(prints(root)[n]?.querySelectorAll<HTMLElement>("[data-act]") ?? []),
      ].map((b) => b.dataset.act);
    expect(acts(0)).toEqual([]);
    expect(acts(1)).toEqual(["again", "keep", "discard"]);
    prints(root)[0]?.querySelector<HTMLElement>(".print-frame")?.click();
    act("offer").click();
    act("sharpen").click();
    expect(store.getState().sharpen.current).toBe("w0");
    // No second training is offered beside it.
    expect(acts(1)).toEqual(["keep", "discard"]);
  });
});

describe("while a sharper version trains", () => {
  it("the first one can be looked at and saved, and Stop leaves it", () => {
    const { store, controller, ref, root, act } = mount();
    controller.sides.splats.set("w0", new Blob(["first"]));
    store.dispatch(A.sharperAsked({ ids: ["w0"] }));
    const [print] = prints(root);
    const look = print?.querySelector<HTMLAnchorElement>(".print-look");
    expect(look?.hidden).toBe(false);
    expect(print?.dataset.verdict).toBe("good");
    expect(ref("saveBtn").hidden).toBe(false);
    expect(ref("barLine").textContent).toBe("Making stretch 1 sharper");
    store.dispatch(A.saveStarted());
    store.dispatch(A.saveSucceeded({ count: 2 }));
    expect(ref("barSub").textContent).toContain("Saved. ");
    ref("stopBtn").focus();
    ref("stopBtn").click();
    // Why: one slip of a finger would throw away most of an hour.
    expect(store.getState().sharpen.current).toBe("w0");
    act("close").click();
    expect(store.getState().sharpen.current).toBe("w0");
    ref("stopBtn").click();
    act("stopSharper").click();
    expect(store.getState().sharpen.current).toBeNull();
    expect(ref("veil").hidden).toBe(true);
    expect(store.getState().windows[0]?.status).toBe("done");
    expect(ref("nextText").textContent).toContain("unchanged");
    expect(document.activeElement).not.toBe(document.body);
  });

  it("the question to stop goes away when there is nothing left to stop", () => {
    const { store, ref } = mount(sharperStoreAt(1));
    store.dispatch(A.sharperAsked({ ids: ["w0"] }));
    ref("stopBtn").click();
    expect(ref("veil").hidden).toBe(false);
    finishSharper(store);
    expect(ref("veil").hidden).toBe(true);
  });

  // Why: after most of an hour the only news would stand under a print that
  // may be off the screen.
  it("the card names a failed one", () => {
    const { store, ref } = mount(sharperStoreAt(1));
    store.dispatch(A.sharperAsked({ ids: ["w0"] }));
    finishSharper(store, { outcome: "deadline", judgement: judged("weak") });
    expect(ref("next").hidden).toBe(false);
    expect(ref("nextText").textContent).toBe(
      "There is no sharper version of stretch 1. Your first version is unchanged.",
    );
  });

  // Why: "Your first version is unchanged" beside a sharper one that was just
  // kept is wrong.
  it("the word about a stop goes when a version is chosen", () => {
    const { store, ref } = mount();
    store.dispatch(A.sharperAsked({ ids: ["w0", "w1"] }));
    finishSharper(store);
    store.dispatch(A.sharperStopped());
    store.dispatch(A.versionChosen({ id: "w0", version: "sharper" }));
    expect(ref("nextText").textContent).not.toContain("Stopped");
  });

  it("a failed one says why and that the first is unchanged", () => {
    const { store, root } = mount();
    store.dispatch(A.sharperAsked({ ids: ["w0"] }));
    finishSharper(store, { outcome: "deadline", judgement: judged("weak") });
    const say = prints(root)[0]?.querySelector(".print-say")?.textContent;
    expect(say).toContain("Your first version is unchanged.");
    expect(say).toContain("ran out of time");
  });
});

// Why: every version lives in the open page alone until it is saved. A visitor
// who believes otherwise closes the tab and loses the whole walk.
describe("what is not saved", () => {
  const leave = () => {
    const e = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  };

  it("is named before the long run and never called saved", () => {
    const { store, ref, q } = mount();
    ref("sharperBtn").click();
    expect(q(".modal").textContent).toContain(
      "Your first version is not saved yet.",
    );
    store.dispatch(A.sharperAsked({ ids: ["w0"] }));
    expect(ref("nextText").textContent).toContain("not saved");
    finishSharper(store);
    expect(ref("barSub").textContent).toBe(
      "Nothing is replaced until you choose. Until then the file gets the first version.",
    );
  });

  it("is no worry once it is saved", () => {
    const { store, ref, q } = mount();
    store.dispatch(A.saveStarted());
    store.dispatch(A.saveSucceeded({ count: 2 }));
    ref("sharperBtn").click();
    expect(q(".modal").textContent).not.toContain("not saved yet");
  });

  it("makes the browser ask before the page closes, and only then", () => {
    const store = storeAt(1);
    mount(store);
    expect(leave()).toBe(false);
    store.dispatch(A.trainingStarted());
    expect(leave()).toBe(true);
    finishCurrent(store);
    expect(leave()).toBe(true);
    store.dispatch(A.saveStarted());
    store.dispatch(A.saveSucceeded({ count: 1 }));
    expect(leave()).toBe(false);
    store.dispatch(A.sharperAsked({ ids: ["w0"] }));
    expect(leave()).toBe(true);
    // A sharper version nobody chose about is in no save either.
    finishSharper(store);
    expect(leave()).toBe(true);
    store.dispatch(A.versionChosen({ id: "w0", version: "first" }));
    expect(leave()).toBe(false);
    mounted?.dispose();
    mounted = null;
    expect(leave()).toBe(false);
  });
});

describe("the comparison", () => {
  function ready() {
    const page = mount();
    const { store, controller } = page;
    for (const id of ["w0", "w1"]) {
      controller.sides.splats.set(id, new Blob(["first"]));
      controller.sides.sharpLooks.set(id, new Blob(["first look"]));
      controller.sides.sharper.splats.set(id, new Blob(["sharper"]));
      controller.sides.sharper.sharpLooks.set(id, new Blob(["sharper look"]));
    }
    store.dispatch(A.sharperAsked({ ids: ["w0", "w1"] }));
    finishSharper(store);
    finishSharper(store);
    return page;
  }
  const kept = (page: ReturnType<typeof mount>) =>
    page.store
      .getState()
      .windows.map((w) => [keptVersion(w), w.sharper?.choice]);

  it("keeps what is tapped, stretch after stretch", () => {
    const page = ready();
    expect(page.ref("compareBtn").classList).toContain("btn--accent");
    page.ref("compareBtn").click();
    expect(page.q("#splat-modal-head").textContent).toContain("Stretch 1");
    page.act("keepSharper").click();
    expect(page.q("#splat-modal-head").textContent).toContain("Stretch 2");
    page.act("keepFirst").click();
    expect(page.ref("veil").hidden).toBe(true);
    expect(kept(page)).toEqual([
      ["sharper", "sharper"],
      ["first", "first"],
    ]);
    // Both are still there: the choice can be changed.
    expect(
      prints(page.root)[0]?.querySelector('[data-act="compare"]')?.textContent,
    ).toBe("Compare again");
    prints(page.root)[0]
      ?.querySelector<HTMLElement>('[data-act="compare"]')
      ?.click();
    page.act("keepFirst").click();
    expect(kept(page)[0]).toEqual(["first", "first"]);
  });

  // Why: "a little blurry" of the first version beside the verdict of the
  // sharper one would contradict it, and the saved file.
  it("shows the reasons of the version that is kept", () => {
    const store = storeAt(1);
    store.dispatch(A.trainingStarted());
    finishCurrent(store, "weak");
    store.dispatch(A.sharperAsked({ ids: ["w0"] }));
    finishSharper(store, {
      judgement: { ...judged("good"), reasons: ["of the sharper one"] },
    });
    const { root } = mount(store);
    const reasons = () =>
      [...root.querySelectorAll(".print .reason")].map((r) => r.textContent);
    const ofFirst = store.getState().windows[0]?.judgement?.reasons;
    expect(ofFirst?.length).toBeGreaterThan(0);
    expect(reasons()).toEqual(ofFirst);
    store.dispatch(A.versionChosen({ id: "w0", version: "sharper" }));
    expect(reasons()).toEqual(["of the sharper one"]);
  });

  it("decides nothing when it is put off, and the save dialog says what counts", () => {
    const page = ready();
    page.ref("compareBtn").click();
    page.act("close").click();
    expect(kept(page)).toEqual([
      ["first", null],
      ["first", null],
    ]);
    page.ref("saveBtn").click();
    expect(page.ref("saveContents").textContent).toContain(
      "Of stretches 1 and 2 it holds the first version",
    );
  });

  it("links to each version in the viewer", () => {
    const page = ready();
    page.ref("compareBtn").click();
    const links = [
      ...page.root.querySelectorAll<HTMLAnchorElement>(".modal a"),
    ].map((a) => a.getAttribute("href"));
    expect(links).toEqual(["view/?n=1&v=first", "view/?n=1&v=sharper"]);
  });

  // Why: each decoded picture holds megabytes until it is closed; a phone
  // that trains the next stretch needs them.
  it("shows both sharp pictures and lets go of them", async () => {
    const page = ready();
    page.ref("compareBtn").click();
    expect(page.decode.mock.calls.map(([b]) => b)).toEqual([
      page.controller.sides.sharpLooks.get("w0"),
      page.controller.sides.sharper.sharpLooks.get("w0"),
    ]);
    const pictures = await Promise.all(
      page.decode.mock.results.map(
        (r) => r.value as Promise<{ close: unknown }>,
      ),
    );
    page.act("close").click();
    for (const p of pictures) expect(p.close).toHaveBeenCalledTimes(1);
  });

  it("moves its line with the keys", () => {
    const page = ready();
    page.ref("compareBtn").click();
    const slider = page.q(".compare");
    const press = (key: string) =>
      slider.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true }),
      );
    expect(slider.getAttribute("aria-valuenow")).toBe("50");
    press("ArrowRight");
    expect(slider.getAttribute("aria-valuenow")).toBe("55");
    press("End");
    press("ArrowRight");
    expect(slider.getAttribute("aria-valuenow")).toBe("100");
    press("Home");
    expect(slider.style.getPropertyValue("--at")).toBe("0%");
  });
});
