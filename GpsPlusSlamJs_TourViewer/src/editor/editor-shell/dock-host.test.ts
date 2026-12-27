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
import { DOCK_PANELS, dockWidths, writerWidthPx } from "./dock-layout.js";
import { dockSaveKey, readSavedDock, type SavedDock } from "./dock-save.js";

/** Which of the docking library's calls throws, by its name; `once`: only
 *  the first time; `loaded`: only once it has loaded a stored layout. */
const broken = vi.hoisted(() => ({
  call: null as string | null,
  once: false,
  loaded: false,
}));
vi.mock("dockview", async (original) => {
  const real = await original<typeof Dockview>();
  return {
    ...real,
    createDockview: (...args: Parameters<typeof real.createDockview>) => {
      if (broken.call === "createDockview") {
        if (broken.once) broken.call = null;
        throw new Error("no layout");
      }
      const dock = real.createDockview(...args);
      return new Proxy(dock, {
        get(target, name) {
          if (name === "fromJSON") {
            return (...load: Parameters<typeof dock.fromJSON>) => {
              target.fromJSON(...load);
              broken.loaded = false;
            };
          }
          if (name === broken.call && !broken.loaded) {
            if (broken.once) broken.call = null;
            throw new Error("no layout");
          }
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
  broken.once = false;
  broken.loaded = false;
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
 * Why these tests matter: a stored layout is loaded again on every open. One
 * that breaks the page after it was loaded would break every reload, with a
 * notice whose only advice is to reload. A failure that is not the stored
 * layout's must leave it alone: it is the creator's own arrangement.
 */
describe("a stored layout and a mount that fails", () => {
  beforeEach(() => {
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(1024);
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(700);
  });
  const stored = () => localStorage.getItem(dockSaveKey("desk"));
  const mount = (onChange: () => void = vi.fn()) =>
    mountDockHost({ box: box(), onChange, storage: localStorage });
  /** A layout with the list folded, kept as a creator's is. */
  const keepOne = async () => {
    const host = mount();
    host.fold("list", true);
    await new Promise((then) => setTimeout(then, 50));
    host.dispose();
    expect(readSavedDock(stored())?.folds).toHaveLength(1);
  };
  /** What the next mount docks with: the default has no fold. */
  const nextMount = () => {
    const host = mount();
    const next = { restored: host.restored(), folded: host.folded("list") };
    host.dispose();
    return next;
  };
  const DEFAULT = { restored: false, folded: false };

  // Swept over the places after the load: the layout sized, the page's
  // listeners set, its changes followed.
  it.each(["layout", "onDidMaximizedGroupChange", "onDidLayoutChange"])(
    "forgets the layout when a later step of its mount throws (%s)",
    async (call) => {
      await keepOne();
      broken.call = call;
      broken.once = true;
      expect(() => mount()).toThrow("no layout");
      expect(stored()).toBeNull();
      expect(nextMount()).toEqual(DEFAULT);
    },
  );

  it("forgets the layout when giving back its folds throws", async () => {
    await keepOne();
    // A mount tells of no change before the kept folds are given back.
    expect(() =>
      mount(() => {
        throw new Error("no fold");
      }),
    ).toThrow("no fold");
    expect(stored()).toBeNull();
    expect(nextMount()).toEqual(DEFAULT);
  });

  // Why: loaded, but its panels cannot be made today's: as good as not
  // loaded, so the default stands at once and no reload is needed.
  it("docks with the default when a loaded panel cannot be set up", async () => {
    await keepOne();
    broken.call = "getPanel";
    broken.once = true;
    broken.loaded = true;
    expect(nextMount()).toEqual(DEFAULT);
  });

  // Why: the docking library failing before it saw the stored layout says
  // nothing about that layout.
  it("keeps the layout when the mount throws before it is loaded", async () => {
    await keepOne();
    const before = stored();
    broken.call = "createDockview";
    broken.once = true;
    expect(() => mount()).toThrow("no layout");
    expect(stored()).toBe(before);
    const host = mount();
    expect(host.restored()).toBe(true);
    host.dispose();
  });

  // Why: the shell finds out only after the mount that a layout does not
  // work. A change still waiting to be kept (the folds given back) must
  // not write it again as the layout goes.
  it("forgets the layout on request, a waiting change with it", async () => {
    await keepOne();
    const host = mount();
    host.reveal("files");
    await new Promise((then) => setTimeout(then, 50));
    host.forget();
    host.reveal("details");
    await new Promise((then) => setTimeout(then, 50));
    host.dispose();
    expect(stored()).toBeNull();
    expect(nextMount()).toEqual(DEFAULT);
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
  /** The kept size of the group whose first panel is `id`. */
  const sizeOf = (kept: SavedDock | null, id: string) =>
    Number(
      JSON.stringify(kept?.layout).match(
        new RegExp(`"views":\\["${id}"[^]*?"size":([\\d.]+)`),
      )?.[1],
    );
  const windowOf = (px: number) => {
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(px);
    vi.stubGlobal("innerWidth", px);
  };

  // Why: a column at rest is the usual state, so a window made wider meets
  // it on its rail. It opens at that window's width, as a shown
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
  // later; the column rests in between. Sizes noted before the fit must
  // not be set after it: the list would be half again too wide.
  it("leaves the list its width when a kept layout opens in a wider window", async () => {
    const first = mount();
    first.fold("details", true);
    first.fold("details", false);
    await keptOf(first);
    windowOf(1920);
    const second = mount();
    second.rest("details", true);
    const kept = await keptOf(second);
    expect(sizeOf(kept, "list")).toBeCloseTo(dockWidths(1920).list, 0);
    expect(kept?.folds[0]?.prevPx).toBe(dockWidths(1920).column);
  });

  // Why: a long text picked in the 3D view opens the column and its writer
  // at once, while the column is still held at the width it opens at.
  it("opens at the writer's width for a long text, and at its own after it", async () => {
    const host = mount();
    host.rest("details", true);
    const id = DOCK_PANELS.find((p) => p.id === "details")?.element ?? "";
    document.getElementById(id)?.classList.add("lw");
    host.reveal("details");
    await new Promise((then) => setTimeout(then, 80));
    document.getElementById(id)?.classList.remove("lw");
    host.rest("details", true);
    const kept = await keptOf(host);
    expect(kept?.folds[0]?.prevPx).toBe(dockWidths(1024).column);

    const again = mount();
    document.getElementById(id)?.classList.add("lw");
    again.rest("details", false);
    expect(sizeOf(await keptOf(again), "details")).toBe(
      writerWidthPx(1024, false),
    );
  });

  // Why: the writer can come and go while the column is folded; the rail's
  // width is not the one to give back.
  it("keeps its width over a long text opened and left while folded", async () => {
    const host = mount();
    host.fold("details", true);
    const id = DOCK_PANELS.find((p) => p.id === "details")?.element ?? "";
    for (const on of [true, false]) {
      document.getElementById(id)?.classList.toggle("lw", on);
      await new Promise((then) => setTimeout(then, 0));
    }
    const kept = await keptOf(host);
    expect(kept?.folds[0]?.prevPx).toBe(dockWidths(1024).column);
  });

  /** The group of panel `id` given the whole layout by a keyboard over a
   *  short window. */
  const typeIn = async (
    host: ReturnType<typeof mount>,
    id: "list" | "details",
  ) => {
    const laidOut = () => new Promise((then) => setTimeout(then, 80));
    await laidOut();
    vi.stubGlobal("innerHeight", 600);
    host.content(id).querySelector("input")?.focus();
    host.keyboard(300);
    await laidOut();
  };

  // Why: while a keyboard is up the group in use has the whole layout. A
  // selection let go from there is measured once the layout is back, or
  // the column would keep its width over an empty rail across it.
  it("rests once the keyboard gives the layout back", async () => {
    selected(true);
    const host = mount();
    await typeIn(host, "details");
    // The browser takes the focus from a field that hides.
    (document.activeElement as HTMLElement).blur();
    selected(false);
    host.rest("details", true);
    host.keyboard(0);
    expect(host.groupShown("details")).toBe(false);
    const kept = await keptOf(host);
    expect(kept?.folds).toEqual([
      { panel: "details", prevPx: dockWidths(1024).column, resting: true },
    ]);
  });

  // Why: the selection can go while the list has the layout: the details
  // are out of sight then, and must not come back empty.
  it("rests as well when another group had the layout", async () => {
    selected(true);
    const host = mount();
    await typeIn(host, "list");
    selected(false);
    host.rest("details", true);
    host.keyboard(0);
    expect(host.groupShown("details")).toBe(false);
    expect(host.groupShown("list")).toBe(true);
    host.dispose();
  });

  // Why: the details' own fold button stands in the maximized group: the
  // fold is the column's to its side, not the whole window's height.
  it("folds the column to its side by hand while the keyboard is up", async () => {
    const host = mount();
    await typeIn(host, "details");
    (document.activeElement as HTMLElement).blur();
    host.fold("details", true);
    host.keyboard(0);
    const kept = await keptOf(host);
    expect(kept?.folds).toEqual([
      { panel: "details", prevPx: dockWidths(1024).column },
    ]);
  });

  // Why: a station found by typing in the list's search is picked with
  // the keyboard still up.
  it("opens at its width while the keyboard is over the list", async () => {
    const host = mount();
    host.rest("details", true);
    await typeIn(host, "list");
    host.reveal("details");
    await new Promise((then) => setTimeout(then, 80));
    host.keyboard(0);
    const kept = await keptOf(host);
    expect(kept?.folds).toEqual([]);
    expect(sizeOf(kept, "details")).toBe(dockWidths(1024).column);
  });

  /** A layout kept with the files docked below tall details; the
   *  column's width. */
  const keepStacked = async () => {
    const plain = await keptOf(mount());
    const text = JSON.stringify(plain?.layout);
    const leaf =
      /\{"type":"leaf","data":\{"views":\["details","files"\][^]*?\},"size":(\d+)[^}]*\}/;
    const width = text.match(leaf)?.[1];
    expect(width).toBeDefined();
    const one = (id: string, group: string, size: number) =>
      `{"type":"leaf","data":{"views":["${id}"],"activeView":"${id}","id":"${group}"},"size":${String(size)}}`;
    const stacked = text.replace(
      leaf,
      `{"type":"branch","data":[${one("details", "71", 500)},${one("files", "72", 200)}],"size":${String(width)}}`,
    );
    localStorage.setItem(
      dockSaveKey("desk"),
      JSON.stringify({
        v: 1,
        layout: JSON.parse(stacked) as unknown,
        folds: [],
      }),
    );
    return Number(width);
  };

  // Why: files docked below the details stay in use with nothing selected.
  // A tall group of details folded to its side would take their width.
  it("leaves the width to the files docked below it, however tall it is", async () => {
    const width = await keepStacked();
    const host = mount();
    host.rest("details", true);
    expect(host.groupShown("details")).toBe(false);
    const kept = await keptOf(host);
    expect(JSON.stringify(kept?.layout)).toMatch(
      new RegExp(`"views":\\["files"\\][^]*?\\],"size":${String(width)}\\b`),
    );
    expect(kept?.folds[0]?.prevPx).toBeGreaterThan(400);
  });

  // Why: the long text's writer holds the column at a width for a moment.
  // Let go together with the selection it must release it, although the
  // details rest: the files below are still sized by the splitter and by
  // the window.
  it("lets the column be sized after a long text let go above the files", async () => {
    await keepStacked();
    const id = DOCK_PANELS.find((p) => p.id === "details")?.element ?? "";
    const host = mount();
    document.getElementById(id)?.classList.add("lw");
    await new Promise((then) => setTimeout(then, 80));
    document.getElementById(id)?.classList.remove("lw");
    host.rest("details", true);
    await new Promise((then) => setTimeout(then, 80));
    windowOf(880);
    for (const run of resized) run();
    const kept = await keptOf(host);
    expect(JSON.stringify(kept?.layout)).toMatch(
      new RegExp(
        `"views":\\["files"\\][^]*?\\],"size":${String(dockWidths(880).column)}\\b`,
      ),
    );
  });

  // Why: a phone's one group holds the list: folded by hand over empty
  // details it is the creator's fold, kept as theirs.
  it("takes a phone's group folded by hand as the creator's", () => {
    turnTo(390, 844);
    selected(false);
    const host = mount();
    host.reveal("details");
    foldButton("details")?.click();
    expect(host.groupShown("list")).toBe(false);
    expect(host.folded("list")).toBe(true);
    host.dispose();
  });

  // Why: a look into the empty column and out again is no wish to keep it
  // shut over the next selection.
  it("still opens with a selection after a look inside by hand", () => {
    selected(false);
    const host = mount();
    host.rest("details", true);
    foldButton("details")?.click();
    foldButton("details")?.click();
    expect(host.groupShown("details")).toBe(false);
    expect(host.folded("details")).toBe(false);
    host.rest("details", false);
    expect(host.groupShown("details")).toBe(true);
    host.dispose();
  });
});
