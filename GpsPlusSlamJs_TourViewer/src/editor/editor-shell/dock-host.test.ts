// @vitest-environment jsdom
/**
 * Why these tests matter: there is no second layout to fall back on, so a
 * docking that throws half-way ends in a notice that stands where the
 * panels would be. A half-built layout left behind it covers the 3D view,
 * holds the page's own panels, and its listeners outlive it.
 */
import type * as Dockview from "dockview";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mountDockHost } from "./dock-host.js";
import { DOCK_PANELS, dockWidths } from "./dock-layout.js";
import { dockSaveKey, readSavedDock } from "./dock-save.js";

/** Which of the docking library's calls throws, by its name. */
const broken = vi.hoisted(() => ({ call: null as string | null }));
vi.mock("dockview", async (original) => {
  const real = await original<typeof Dockview>();
  return {
    ...real,
    createDockview: (...args: Parameters<typeof real.createDockview>) => {
      if (broken.call === "createDockview") throw new Error("no layout");
      const dock = real.createDockview(...args);
      return new Proxy(dock, {
        get(target, name) {
          if (name === broken.call) throw new Error("no layout");
          const value: unknown = Reflect.get(target, name, target);
          return typeof value === "function"
            ? (value.bind(target) as unknown)
            : value;
        },
      });
    },
  };
});

/** The page's own panels and the view's parts, in the 3D view's box. */
const PAGE = `<div id="view3d"><canvas class="view3d-canvas"></canvas>${DOCK_PANELS.flatMap(
  (p) =>
    p.element === null ? [] : [`<aside id="${p.element}"><input></aside>`],
).join("<hr>")}<div id="map-controls"></div></div><p id="after"></p>`;

const box = () => document.getElementById("view3d") as HTMLElement;

/** What the host runs when the layout's box changes size. */
let resized: (() => void)[] = [];

beforeEach(() => {
  resized = [];
  class Observer {
    constructor(private readonly run: () => void) {}
    observe = vi.fn((at: Element) => {
      if (at.classList.contains("dock-host")) resized.push(this.run);
    });
    unobserve = vi.fn();
    disconnect = vi.fn();
  }
  vi.stubGlobal("ResizeObserver", Observer);
  document.body.innerHTML = PAGE;
  localStorage.clear();
  broken.call = null;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a docking that throws half-way", () => {
  // Swept over where it throws: before a panel moved, with the panels
  // moved, and with every listener set.
  it.each([
    "createDockview",
    "layout",
    "onDidMaximizedGroupChange",
    "onDidLayoutChange",
  ])("puts the page back as it was and rethrows (%s)", (call) => {
    const before = document.body.innerHTML;
    broken.call = call;
    expect(() => mountDockHost({ box: box(), onChange: vi.fn() })).toThrow(
      "no layout",
    );
    expect(document.querySelector(".dock-host")).toBeNull();
    expect(box().classList.contains("docked")).toBe(false);
    expect(document.body.innerHTML.replace(' class=""', "")).toBe(before);
  });

  // Why: the page lives on under the notice. A listener of the dead layout
  // would answer every press on it, and its half-made arrangement would be
  // kept over the creator's own, to come back after the reload.
  it("leaves no listener on the page and keeps no half-built layout", () => {
    vi.useFakeTimers();
    const live: string[] = [];
    const wasLive: string[] = [];
    for (const target of [document, window]) {
      const { addEventListener: add, removeEventListener: remove } = target;
      vi.spyOn(target, "addEventListener").mockImplementation(
        (...args: Parameters<typeof add>) => {
          if (args[0].startsWith("pointer")) {
            live.push(args[0]);
            wasLive.push(args[0]);
          }
          add.apply(target, args);
        },
      );
      vi.spyOn(target, "removeEventListener").mockImplementation(
        (...args: Parameters<typeof remove>) => {
          const at = live.indexOf(args[0]);
          if (at !== -1) live.splice(at, 1);
          remove.apply(target, args);
        },
      );
    }
    const storage = { getItem: () => null, setItem: vi.fn() };
    broken.call = "onDidLayoutChange";
    expect(() =>
      mountDockHost({
        box: box(),
        onChange: vi.fn(),
        storage: storage as unknown as Storage,
      }),
    ).toThrow("no layout");
    vi.runAllTimers();
    expect(wasLive).toContain("pointercancel");
    expect(live).toEqual([]);
    expect(storage.setItem).not.toHaveBeenCalled();
  });
});

describe("a docked layout", () => {
  it("holds the page's panels, and puts them back when it goes", () => {
    const before = document.body.innerHTML;
    const host = mountDockHost({ box: box(), onChange: vi.fn() });
    expect(box().classList.contains("docked")).toBe(true);
    expect(host.content("list").childElementCount).toBe(1);
    host.dispose();
    host.dispose();
    expect(document.body.innerHTML.replace(' class=""', "")).toBe(before);
  });

  // Why: a change made just before the view closes is the creator's, and
  // is kept although the wait for more changes has not run out.
  it("keeps a change made just before it goes", () => {
    const host = mountDockHost({
      box: box(),
      onChange: vi.fn(),
      storage: localStorage,
    });
    host.reveal("files");
    expect(localStorage.getItem(dockSaveKey("desk"))).toBeNull();
    host.dispose();
    expect(localStorage.getItem(dockSaveKey("desk"))).not.toBeNull();
  });
});

/**
 * Why these tests matter: with nothing selected the details' column says
 * only that something can be selected, and takes a large part of a narrow
 * desk-sized window for it. It rests on its rail until there is something
 * to show. That fold is the page's: taken for the creator's own, the column
 * would stay shut over the first selection, after a reload too.
 */
describe("a column that rests while it has nothing to show", () => {
  // A layout with a size: a fold of no width is not kept.
  beforeEach(() => {
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(1024);
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(700);
  });
  /** Whether the inspector in the details' panel shows a selection. */
  const selected = (shown: boolean) => {
    const id = DOCK_PANELS.find((p) => p.id === "details")?.element ?? "";
    (document.getElementById(id) as HTMLElement).hidden = !shown;
  };
  const mount = () =>
    mountDockHost({ box: box(), onChange: vi.fn(), storage: localStorage });
  const foldButton = (id: string) =>
    [...document.querySelectorAll(".dv-groupview")]
      .find((g) => g.querySelector(`.dock-tab[data-panel="${id}"]`) !== null)
      ?.querySelector<HTMLElement>(".dock-fold");
  const turnTo = (width: number, height: number) => {
    vi.stubGlobal("innerWidth", width);
    vi.stubGlobal("innerHeight", height);
    for (const run of resized) run();
  };

  it("stands on its rail and opens again, no fold of the creator's", () => {
    const host = mount();
    host.rest("details", true);
    expect(host.groupShown("details")).toBe(false);
    expect(host.folded("details")).toBe(false);
    host.rest("details", false);
    expect(host.groupShown("details")).toBe(true);
    host.dispose();
  });

  it("leaves a column the creator folded shut", () => {
    const host = mount();
    host.fold("details", true);
    host.rest("details", true);
    host.rest("details", false);
    expect(host.groupShown("details")).toBe(false);
    expect(host.folded("details")).toBe(true);
    host.dispose();
  });

  // Why: the button on the rail opens the column as any other; folded by
  // hand after that, it is the creator's fold.
  it("is the creator's once they open it from its rail", () => {
    const host = mount();
    host.rest("details", true);
    foldButton("details")?.click();
    expect(host.groupShown("details")).toBe(true);
    foldButton("details")?.click();
    host.rest("details", false);
    expect(host.folded("details")).toBe(true);
    host.dispose();
  });

  it("stays open while it shows the files", () => {
    const host = mount();
    host.reveal("files");
    host.rest("details", true);
    expect(host.groupShown("files")).toBe(true);
    host.dispose();
  });

  // Why: a phone's one group holds the list too, the way to a selection.
  it("never takes the list with it", () => {
    turnTo(390, 844);
    const host = mount();
    host.reveal("details");
    host.rest("details", true);
    expect(host.groupShown("list")).toBe(true);
    host.dispose();
  });

  it("comes back resting in a kept layout, and the creator's fold as theirs", async () => {
    // The library tells of a change of its layout a moment later.
    const told = () => new Promise((then) => setTimeout(then, 50));
    const first = mount();
    first.rest("details", true);
    await told();
    first.dispose();
    const second = mount();
    expect(second.groupShown("details")).toBe(false);
    expect(second.folded("details")).toBe(false);
    second.rest("details", false);
    expect(second.groupShown("details")).toBe(true);
    second.fold("details", true);
    await told();
    second.dispose();
    const third = mount();
    third.rest("details", false);
    expect(third.folded("details")).toBe(true);
    third.dispose();
  });

  // Why: a foldable phone goes from a desk's width to a phone's and back
  // while it is used. The rest is no fold to carry into the phone's one
  // group, and back at the desk's width the empty column rests again.
  it("does not fold a phone's group when the window turns, and rests again", () => {
    selected(false);
    const host = mount();
    host.rest("details", true);
    turnTo(390, 844);
    expect(host.groupShown("list")).toBe(true);
    turnTo(1024, 768);
    expect(host.groupShown("list")).toBe(true);
    expect(host.groupShown("details")).toBe(false);
    expect(host.folded("details")).toBe(false);
    host.dispose();
  });

  it("does not rest after a turn while the details show a selection", () => {
    selected(true);
    turnTo(390, 844);
    const host = mount();
    turnTo(1024, 768);
    expect(host.groupShown("details")).toBe(true);
    host.dispose();
  });

  /** The layout kept when `host` goes, a moment after its last change. */
  const keptOf = async (host: ReturnType<typeof mount>) => {
    await new Promise((then) => setTimeout(then, 80));
    host.dispose();
    return readSavedDock(localStorage.getItem(dockSaveKey("desk")));
  };
  const windowOf = (px: number) => {
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(px);
    vi.stubGlobal("innerWidth", px);
  };

  // Why: a column at rest is the usual state now, so a window made wider
  // meets it on its rail. It opens at that window's width, as a shown
  // column would have taken it.
  it("opens at the width of a window resized meanwhile", async () => {
    windowOf(880);
    const host = mount();
    host.rest("details", true);
    windowOf(1920);
    for (const run of resized) run();
    const kept = await keptOf(host);
    expect(kept?.folds).toEqual([
      { panel: "details", prevPx: dockWidths(1920).column, resting: true },
    ]);
  });

  // Why: a kept layout is scaled to a wider window and fitted a moment
  // later; the column rests in between. Sizes noted before the fit and set
  // after it left the list half again too wide.
  it("leaves the list its width when a kept layout opens in a wider window", async () => {
    const first = mount();
    first.fold("details", true);
    first.fold("details", false);
    await keptOf(first);
    windowOf(1920);
    const second = mount();
    second.rest("details", true);
    const kept = await keptOf(second);
    const list = JSON.stringify(kept?.layout).match(
      /"views":\["list"\][^]*?"size":([\d.]+)/,
    )?.[1];
    expect(Number(list)).toBeCloseTo(dockWidths(1920).list, 0);
    expect(kept?.folds[0]?.prevPx).toBe(dockWidths(1920).column);
  });
});
