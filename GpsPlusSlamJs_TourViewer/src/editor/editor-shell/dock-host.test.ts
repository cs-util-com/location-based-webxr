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
import { DOCK_PANELS } from "./dock-layout.js";
import { dockSaveKey } from "./dock-save.js";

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

beforeEach(() => {
  class Observer {
    observe = vi.fn();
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
