// @vitest-environment jsdom
/**
 * Why these tests matter: until the docking library has loaded, the 3D
 * view must already stand where it will stand docked, or its canvas jumps
 * (and reallocates its buffers) the moment the panels appear. The place is
 * worked out from the default layout, the folds and the layout a creator
 * kept; a sum that is off by one group shows as exactly that jump. And
 * when the library never comes, this is the only thing that tells the
 * creator why there are no panels.
 */
import type { SerializedDockview } from "dockview";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DOCK_PANELS, dockWidths, phoneGroupPx } from "./dock-layout.js";
import {
  createDockPlace,
  dockPlace,
  PANELS_FAILED,
  type DockPlaceInput,
} from "./dock-place.js";
import { dockSaveKey, writeSavedDock } from "./dock-save.js";

const DESK: DockPlaceInput = {
  form: "desk",
  widthPx: 1440,
  heightPx: 800,
  kept: null,
  folded: { list: false, details: false },
  railPx: 34,
};

interface Leaf {
  readonly type: "leaf";
  readonly size: number;
  readonly data: unknown;
  readonly visible?: boolean;
}
const leaf = (size: number, views: string[], visible = true): Leaf => ({
  type: "leaf",
  size,
  data: { id: views.join(), views, activeView: views[0] },
  ...(visible ? {} : { visible: false }),
});

/** A kept desk layout: the list at 300 px, the details and the files at
 *  400 px, `bottom` under the 3D view. */
function kept(bottom: Leaf, width = 1440): SerializedDockview {
  return {
    grid: {
      width,
      height: 800,
      orientation: "HORIZONTAL",
      root: {
        type: "branch",
        size: 800,
        data: [
          leaf(300, ["list"]),
          {
            type: "branch",
            size: width - 700,
            // A hidden group's neighbour takes its room.
            data: [
              leaf(bottom.visible === false ? 800 : 600, ["view"]),
              bottom,
            ],
          },
          leaf(400, ["details", "files"]),
        ],
      },
    },
    panels: Object.fromEntries(DOCK_PANELS.map((p) => [p.id, { id: p.id }])),
  } as unknown as SerializedDockview;
}
const BOTTOM = ["problems", "history", "tiles", "perf"];

describe("dockPlace", () => {
  // Why: the first visit has the default layout, its bottom group hidden.
  it("leaves a desk's side columns, a folded one its rail", () => {
    const w = dockWidths(1440);
    expect(dockPlace(DESK)).toEqual({
      top: 0,
      right: w.column,
      bottom: 0,
      left: w.list,
    });
    expect(
      dockPlace({ ...DESK, folded: { list: true, details: true } }),
    ).toEqual({ top: 0, right: 34, bottom: 0, left: 34 });
  });

  // Why: a phone's panels are one group: below the view held upright,
  // beside it held sideways, and one fold is the whole group's.
  it("leaves a phone's one group, its rail when either side is folded", () => {
    const upright = { ...DESK, form: "upright", widthPx: 390, heightPx: 777 };
    const input = upright as DockPlaceInput;
    const none = { top: 0, right: 0, bottom: 0, left: 0 };
    expect(dockPlace(input)).toEqual({
      ...none,
      bottom: phoneGroupPx("upright", 390, 777),
    });
    expect(
      dockPlace({ ...input, folded: { list: true, details: false } }),
    ).toEqual({ ...none, bottom: 34 });
    expect(
      dockPlace({ ...DESK, form: "sideways", widthPx: 844, heightPx: 323 }),
    ).toEqual({ ...none, right: phoneGroupPx("sideways", 844, 323) });
  });

  // Why: a returning creator's layout is the kept one; its hidden bottom
  // group takes no room although its size is kept with it.
  it("follows a kept layout, a hidden group taking no room", () => {
    const at = (bottom: Leaf) =>
      dockPlace({ ...DESK, kept: { layout: kept(bottom), folds: [] } });
    expect(at(leaf(200, BOTTOM))).toEqual({
      top: 0,
      right: 400,
      bottom: 200,
      left: 300,
    });
    expect(at(leaf(200, BOTTOM, false)).bottom).toBe(0);
  });

  // Why: a layout kept at another window size is fitted to this one, its
  // side columns back at their first widths; its sizes say nothing here.
  it("takes the default's place for a layout kept at another size", () => {
    const layout = kept(leaf(200, BOTTOM), 1000);
    expect(dockPlace({ ...DESK, kept: { layout, folds: [] } })).toEqual(
      dockPlace(DESK),
    );
  });
});

describe("the place on the page", () => {
  const box = () => document.getElementById("view3d") as HTMLElement;
  const px = (side: string) =>
    box().style.getPropertyValue(`--s-place-${side}`);
  const open = { list: false, details: false };
  const make = (storage: Storage | null = null) => {
    const reload = vi.fn();
    return { reload, place: createDockPlace({ box: box(), storage, reload }) };
  };
  beforeEach(() => {
    document.body.innerHTML = '<div id="view3d"></div>';
    localStorage.clear();
  });

  it("is given to the styles while it waits, and taken back", () => {
    const { place } = make();
    place.wait(open);
    expect(px("left")).toBe(`${String(dockWidths(1024).list)}px`);
    expect(document.querySelector("[role=alert]")).toBeNull();
    place.clear();
    expect(px("left")).toBe("");
  });

  // Why: storage that throws (a private window) or holds nonsense must
  // not stop the view from opening.
  it("stands at the default's for storage that throws or holds nonsense", () => {
    localStorage.setItem(dockSaveKey("desk"), "{");
    const { place } = make(localStorage);
    place.wait(open);
    expect(px("left")).toBe(`${String(dockWidths(1024).list)}px`);
    const throws = {
      getItem: () => {
        throw new Error("blocked");
      },
    } as unknown as Storage;
    const second = make(throws).place;
    second.wait(open);
    expect(px("left")).toBe(`${String(dockWidths(1024).list)}px`);
  });

  it("reads the layout kept for this form factor", () => {
    // jsdom lays nothing out: the place is the window's width by 0.
    const layout = kept(leaf(200, BOTTOM, false), window.innerWidth);
    localStorage.setItem(
      dockSaveKey("desk"),
      writeSavedDock({ ...layout, grid: { ...layout.grid, height: 0 } }, []),
    );
    const { place } = make(localStorage);
    place.wait(open);
    expect([px("left"), px("right")]).toEqual(["300px", "400px"]);
  });

  // Why: with no other layout to fall back on, a library that did not load
  // is an editor without panels; the creator must be told, where the
  // panels would be, and given the one thing that helps.
  it("says that the panels could not be loaded, with a reload button", () => {
    const { place, reload } = make();
    place.wait(open);
    place.fail();
    place.fail();
    const notices = document.querySelectorAll("[role=alert]");
    expect(notices).toHaveLength(1);
    const notice = notices[0] as HTMLElement;
    expect(notice.querySelector("p")?.textContent).toBe(PANELS_FAILED);
    expect(PANELS_FAILED).toBe(
      "The panels could not be loaded. Please reload the page.",
    );
    expect(notice.dataset["at"]).toBe("left");
    // Only the notice's own column is kept free: no panel comes any more.
    expect(px("right")).toBe("0px");
    notice.querySelector("button")?.click();
    expect(reload).toHaveBeenCalledTimes(1);
    place.clear();
    expect(document.querySelector("[role=alert]")).toBeNull();
  });
});
