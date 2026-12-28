// @vitest-environment jsdom
/**
 * Why these tests matter: this is where the visitor gives minutes of their
 * device away and then keeps one of two results. The page must say what it
 * takes, keep the first version usable all along, ask once for the whole walk,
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

describe("the offer", () => {
  // Why: nothing may train before it is asked for, and the minutes come from
  // what the first version took here: 60 s times 2.5, twice.
  it("is made once the run is done, for the whole walk, with this device's minutes", () => {
    const store = storeAt(2);
    const { ref } = mount(store);
    store.dispatch(A.trainingStarted());
    finishCurrent(store);
    expect(ref("result").hidden || ref("next").hidden).toBe(true);
    finishCurrent(store);
    expect(ref("next").hidden).toBe(false);
    expect(ref("nextTime").textContent).toBe("about 5 min");
    expect(ref("nextText").textContent).not.toMatch(/dB|%|percent/);
    expect(ref("sharperBtn").classList).not.toContain("btn--accent");
    expect(store.getState().sharpen.current).toBeNull();
    ref("sharperBtn").click();
    expect(store.getState().sharpen).toMatchObject({
      current: "w0",
      queue: ["w1"],
    });
    expect(ref("veil").hidden).toBe(true);
  });
});

describe("while a sharper version trains", () => {
  it("the first one can be looked at and saved, and Stop leaves it", () => {
    const { store, controller, ref, act } = mount();
    controller.sides.splats.set("w0", new Blob(["first"]));
    store.dispatch(A.sharperAsked());
    expect(ref("lookLink").hidden).toBe(false);
    expect(ref("saveFirstBtn").hidden).toBe(false);
    expect(ref("barLine").textContent).toBe("Making it sharper");
    expect(ref("live").textContent).toBe("Loading the trainer");
    ref("saveFirstBtn").click();
    expect(ref("saveContents").textContent).toBe(
      "The file holds your whole walk, 60 m. The sharper version is still being made and is not in it.",
    );
    act("close").click();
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
    expect(ref("nextText").textContent).toBe(
      "Stopped. Your first version is unchanged.",
    );
    expect(document.activeElement).not.toBe(document.body);
  });

  it("the question to stop goes away when there is nothing left to stop", () => {
    const { store, ref } = mount(sharperStoreAt(1));
    store.dispatch(A.sharperAsked());
    ref("stopBtn").click();
    expect(ref("veil").hidden).toBe(false);
    finishSharper(store);
    expect(ref("veil").hidden).toBe(true);
  });

  // Why: after most of an hour without a result, silence reads as a fault.
  it("one that came to nothing says why, and that the first is unchanged", () => {
    const { store, ref } = mount(sharperStoreAt(1));
    const late = { outcome: "deadline", judgement: judged("weak") } as const;
    store.dispatch(A.sharperAsked());
    // Once: the same time would end at the same limit.
    finishSharper(store, late);
    expect(ref("noSharper").textContent).toBe(
      "There is no sharper version. Your first version is unchanged. It ran out of time before it was done.",
    );
    expect(ref("head").textContent).toBe("Your splat is ready");
  });

  it("one that failed for a cause that can pass is offered again", () => {
    const { store, ref } = mount(sharperStoreAt(1));
    const lost = { outcome: "gpu-lost", judgement: judged("poor") } as const;
    store.dispatch(A.sharperAsked());
    finishSharper(store, lost);
    expect(ref("live").textContent).toBe(
      "Trying this place again with less memory",
    );
    finishSharper(store, lost);
    expect(ref("nextText").textContent).toContain(
      "There is no sharper version. Your first version is unchanged.",
    );
    expect(ref("noSharper").hidden).toBe(true);
    expect(ref("sharperBtn").closest("[hidden]")).toBeNull();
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
    const { store, ref } = mount(sharperStoreAt(1));
    expect(ref("barSub").textContent).toContain("Not saved yet.");
    store.dispatch(A.sharperAsked());
    expect(ref("keepOpen").hidden).toBe(false);
    expect(ref("keepOpen").textContent).toContain("or the run is lost");
    finishSharper(store);
    expect(ref("barSub").textContent).toBe(
      "Until you choose, the file gets the first version.",
    );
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
    store.dispatch(A.saveSucceeded({}));
    expect(leave()).toBe(false);
    store.dispatch(A.sharperAsked());
    expect(leave()).toBe(true);
    // A sharper version nobody chose about is in no save either.
    finishSharper(store);
    expect(leave()).toBe(true);
    store.dispatch(A.versionChosen({ version: "first" }));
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
    store.dispatch(A.sharperAsked());
    finishSharper(store);
    finishSharper(store);
    return page;
  }
  const kept = (page: ReturnType<typeof mount>) =>
    page.store
      .getState()
      .windows.map((w) => [keptVersion(w), w.sharper?.choice]);

  it("asks once for the whole walk and keeps what is tapped", () => {
    const page = ready();
    expect(page.ref("head").textContent).toBe("The sharper version is ready");
    expect(page.ref("compareBtn").classList).toContain("btn--accent");
    expect(page.ref("lookLink").hidden).toBe(true);
    page.ref("compareBtn").click();
    expect(page.q("#splat-modal-head").textContent).toBe(
      "Which one do you keep?",
    );
    page.act("keepSharper").click();
    expect(page.ref("veil").hidden).toBe(true);
    expect(kept(page)).toEqual([
      ["sharper", "sharper"],
      ["sharper", "sharper"],
    ]);
    expect(page.ref("mark").textContent).toBe("Sharper");
    // Who compared has looked: what is left is to save.
    expect(page.ref("saveBtn").classList).toContain("btn--accent");
    // Both are still there: the choice can be changed.
    page.ref("compareAgainBtn").click();
    expect(page.ref("compareText").textContent).toBe(
      "You kept the sharper one. You can still change it.",
    );
    page.act("keepFirst").click();
    expect(kept(page)[0]).toEqual(["first", "first"]);
    expect(page.ref("mark").textContent).toBe("Good");
  });

  // Why: whoever keeps the sharper version must know that a part of it is not.
  it("says where the sharper version has nothing", () => {
    const page = mount(sharperStoreAt(3));
    const { store } = page;
    store.dispatch(A.sharperAsked());
    finishSharper(store);
    for (const _ of [1, 2])
      finishSharper(store, { outcome: "failed", judgement: judged("poor") });
    finishSharper(store);
    const said =
      "Between 30 and 60 m there is no sharper version: the first one stays there.";
    expect(page.ref("instead").textContent).toBe(said);
    page.ref("compareBtn").click();
    expect(page.ref("compareText").textContent).toContain(said);
    page.act("keepSharper").click();
    page.ref("saveBtn").click();
    expect(page.ref("saveContents").textContent).toContain(said);
    page.act("close").click();
    store.dispatch(A.versionChosen({ version: "first" }));
    expect(page.ref("instead").hidden).toBe(true);
  });

  // Why: "a little blurry" of the first version beside the verdict of the
  // sharper one would contradict it, and the saved file.
  it("shows the verdict and the reasons of the version that is kept", () => {
    const store = storeAt(1);
    store.dispatch(A.trainingStarted());
    finishCurrent(store, "weak");
    store.dispatch(A.sharperAsked());
    finishSharper(store, {
      judgement: { ...judged("weak"), reasons: ["of the sharper one"] },
    });
    const { ref } = mount(store);
    expect(ref("reasons").textContent).toBe("photos far apart");
    store.dispatch(A.versionChosen({ version: "sharper" }));
    expect(ref("reasons").textContent).toBe("of the sharper one");
    expect(ref("mark").textContent).toBe("Sharper, Weak");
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
      "It holds the first version, because you have not chosen yet.",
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
