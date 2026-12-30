/**
 * Why these tests matter: "Edit" is pressed outdoors, where the code of the
 * sheet can take seconds to come or not come at all. The creator has to see
 * that it is on its way, that it failed, and be able to press again; and a
 * sheet they gave up must not cover the scene later.
 */
import { describe, expect, it, vi } from "vitest";

import { HostOutOfReach } from "./ar-edit-loader.js";
import {
  SHEET_BROKEN,
  SHEET_NOT_LOADED,
  wireCreatorArEdit,
} from "./creator-ar-edit.js";
import type {
  ArEditPart,
  ArGestureLayerHost,
  ArSheetHost,
} from "./ar-gesture-host.js";
import {
  creatorSelectionActions,
  selectCreatorSheet,
} from "./creator-selection-slice.js";
import { inspectorTour } from "./test-support/inspector-tour.js";
import {
  createTourViewerSession,
  createTourViewerStore,
} from "./tour-viewer-session.js";

function setUp() {
  const store = createTourViewerStore();
  const ctx = createTourViewerSession(store);
  ctx.tourDocument.open(inspectorTour());
  const say = vi.fn<(text: string) => void>();
  const ahead = vi.fn();
  const sheet = { follow: vi.fn(), holdsText: vi.fn(() => false) };
  const createArSheet = vi.fn<ArEditPart["createArSheet"]>(() => sheet);
  const layer = {
    ...{ follow: vi.fn(), frame: vi.fn(), end: vi.fn() },
    heightAtRing: vi.fn(() => 2),
  };
  const createArGestureLayer = vi.fn<ArEditPart["createArGestureLayer"]>(
    () => layer,
  );
  /** The loads asked for, landed by hand. */
  const loads: { land: () => void; fail: (why?: Error) => void }[] = [];
  const host = { ctx, say } as unknown as ArSheetHost;
  const fingers = { ctx } as unknown as ArGestureLayerHost;
  const edit = wireCreatorArEdit({
    ...{ host, fingers },
    loader: {
      load: () =>
        new Promise((resolve, reject) => {
          loads.push({
            land: () => {
              resolve({
                createArSheet,
                createArGestureLayer,
                createArAddList: () => ({ follow: () => undefined }),
              });
            },
            fail: (why = new HostOutOfReach()) => {
              reject(why);
            },
          });
        }),
      ahead,
    },
  });
  return {
    edit,
    say,
    ahead,
    sheet,
    createArSheet,
    ...{ layer, createArGestureLayer, fingers },
    host,
    loads,
    select: (id: string | null) => {
      store.dispatch(creatorSelectionActions.selected({ id }));
    },
    now: () => selectCreatorSheet(store.getState()),
  };
}
const settled = () => new Promise((done) => setTimeout(done));

describe("editing the selected item in AR", () => {
  it("opens the sheet once its code came, and makes it once", async () => {
    const page = setUp();
    page.select("free-model");
    for (let i = 0; i < 2; i++) {
      page.edit.open();
      expect(page.now()).toBe("opening");
      page.loads[i]?.land();
      await settled();
      expect(page.now()).toBe("open");
      page.edit.close();
      expect(page.now()).toBe("closed");
    }
    expect(page.createArSheet.mock.calls).toEqual([[page.host]]);
    expect(page.say).not.toHaveBeenCalled();
  });

  it("says that the code did not come, and Edit works again", async () => {
    const page = setUp();
    page.select("free-model");
    page.edit.open();
    page.loads[0]?.fail();
    await settled();
    expect(page.now()).toBe("closed");
    expect(page.say.mock.calls).toEqual([[SHEET_NOT_LOADED]]);
    page.edit.open();
    page.loads[1]?.land();
    await settled();
    expect(page.now()).toBe("open");
  });

  it("asks for a reload when the code broke off on its way", async () => {
    // Why this test matters: the browser does not fetch it again for this
    // page, so "tap Edit again" would send the creator round in circles.
    const page = setUp();
    page.select("free-model");
    page.edit.open();
    page.loads[0]?.fail(new TypeError("Failed to fetch dynamically imported"));
    await settled();
    expect(page.now()).toBe("closed");
    expect(page.say.mock.calls).toEqual([[SHEET_BROKEN]]);
  });

  it("says a sheet that could not be made the same way", async () => {
    // Why this test matters: an error thrown while it is built would
    // otherwise leave the card at "Opening…" with its button off.
    const page = setUp();
    page.createArSheet.mockImplementationOnce(() => {
      throw new Error("no scope");
    });
    page.select("free-model");
    page.edit.open();
    page.loads[0]?.land();
    await settled();
    expect(page.now()).toBe("closed");
    expect(page.say.mock.calls).toEqual([[SHEET_BROKEN]]);
  });

  it.each(["land", "fail"] as const)(
    "stays closed and says nothing when it was given up (%s)",
    async (end) => {
      const page = setUp();
      page.select("free-model");
      page.edit.open();
      page.select(null);
      page.loads[0]?.[end]();
      await settled();
      page.select("free-picture");
      expect(page.now()).toBe("closed");
      expect(page.say).not.toHaveBeenCalled();
    },
  );

  it("asks for nothing without a selection, nor twice", () => {
    const page = setUp();
    page.edit.open();
    expect(page.loads).toHaveLength(0);
    page.select("free-model");
    page.edit.open();
    page.edit.open();
    expect(page.loads).toHaveLength(1);
  });

  it("loads ahead of the first Edit without opening anything", () => {
    const page = setUp();
    page.edit.ahead();
    expect(page.ahead).toHaveBeenCalledTimes(1);
    expect(page.now()).toBe("closed");
  });

  it("lets the sheet write what is typed before its close returns", async () => {
    // Why this test matters: a Done reads the tour right after it.
    const page = setUp();
    page.edit.follow();
    page.edit.close();
    page.select("free-model");
    page.edit.open();
    page.loads[0]?.land();
    await settled();
    page.edit.follow();
    expect(page.sheet.follow).toHaveBeenCalledTimes(1);
    page.edit.close();
    expect(page.sheet.follow).toHaveBeenCalledTimes(2);
    page.edit.close();
    expect(page.sheet.follow).toHaveBeenCalledTimes(2);
  });

  it("tells of a refused text, the sheet open or closed", async () => {
    // Why this test matters: a Done, the end of AR and leaving the page ask
    // this. After its X the sheet still has the text, and nothing shows it.
    const page = setUp();
    expect(page.edit.holdsText()).toBe(false);
    page.select("free-model");
    page.edit.open();
    page.loads[0]?.land();
    await settled();
    expect(page.edit.holdsText()).toBe(false);
    page.sheet.holdsText.mockReturnValue(true);
    expect(page.edit.holdsText()).toBe(true);
    page.edit.close();
    expect(page.edit.holdsText()).toBe(true);
  });
});

describe("the fingers on the selected item", () => {
  it("come once an item is selected in a running session, and are made once", async () => {
    const page = setUp();
    page.edit.frame(0.016);
    page.select("station:gate");
    page.edit.frame(0.016);
    // Nothing they could take: no code is fetched for it.
    expect(page.loads).toHaveLength(0);
    page.select("free-model");
    page.edit.frame(0.016);
    page.edit.frame(0.016);
    expect(page.loads).toHaveLength(1);
    page.loads[0]?.land();
    await settled();
    page.select("free-picture");
    page.edit.follow();
    page.edit.frame(0.02);
    expect(page.createArGestureLayer.mock.calls).toEqual([[page.fingers]]);
    expect(page.layer.follow).toHaveBeenCalled();
    expect(page.layer.frame).toHaveBeenLastCalledWith(0.02);
    expect(page.loads).toHaveLength(1);
  });

  // Why this test matters: nobody asked for anything by selecting an item,
  // so a dead spot is no news; asking again with every frame would keep the
  // phone's radio busy for nothing.
  it("are asked for again with the next selection when they did not come", async () => {
    const page = setUp();
    page.select("free-model");
    page.edit.frame(0.016);
    page.loads[0]?.fail();
    await settled();
    page.edit.frame(0.016);
    expect(page.loads).toHaveLength(1);
    page.select(null);
    page.edit.frame(0.016);
    page.select("free-model");
    page.edit.frame(0.016);
    expect(page.loads).toHaveLength(2);
    expect(page.say).not.toHaveBeenCalled();
  });

  it("let go when the visit ends, the sheet open or not", async () => {
    const page = setUp();
    page.edit.endVisit();
    page.select("free-model");
    page.edit.frame(0.016);
    page.loads[0]?.land();
    await settled();
    page.edit.endVisit();
    expect(page.layer.end).toHaveBeenCalledTimes(1);
    page.edit.open();
    page.loads[1]?.land();
    await settled();
    page.edit.endVisit();
    expect(page.now()).toBe("closed");
    expect(page.layer.end).toHaveBeenCalledTimes(2);
  });
});
