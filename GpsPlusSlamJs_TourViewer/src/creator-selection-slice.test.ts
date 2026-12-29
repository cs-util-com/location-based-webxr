/**
 * Why these tests matter: the creator's AR selection is read by more than
 * the object list - the previews, the ring on the selected object, the
 * place buttons and the sheet about it all follow it. It lives in the
 * page's store so every reader sees the newest value; these pin its
 * transitions, that a cleared selection closes the sheet (a sheet about
 * nothing would stay open), and that its actions never enter a
 * troubleshooting recording's action log, which is about the tour, not
 * about which object a tap picked.
 */
import { NullStorageBackend } from "gps-plus-slam-app-framework/storage";
import { describe, expect, it } from "vitest";

import { createCreatorDocument } from "./creator-document.js";
import {
  creatorSelectionActions,
  selectCreatorBusy,
  selectCreatorFingers,
  selectCreatorSelected,
  selectCreatorSheet,
  selectCreatorStationSheet,
} from "./creator-selection-slice.js";
import { createTourViewerStore } from "./tour-viewer-session.js";
import { tourOf } from "./test-support/tour-of.js";
import type { TourPin } from "gps-plus-slam-app-framework/ar/tour-manifest";

function pin(id: string): TourPin {
  return {
    id,
    kind: "shortText",
    view: "pin",
    caption: `pin ${id}`,
    createdAtIso: "2026-10-19T00:00:00.000Z",
    geo: { lat: 48.52, lon: 9.05, alt: 340, headingDeg: 0 },
  };
}

function storeWith(ids: readonly string[]) {
  const store = createTourViewerStore();
  const doc = createCreatorDocument(store);
  doc.open(tourOf(ids.map(pin)));
  return { store, doc };
}

describe("the creator's selection in the store", () => {
  it("starts with nothing selected and the sheet closed", () => {
    const { store } = storeWith(["a"]);
    expect(selectCreatorSelected(store.getState())).toBeNull();
    expect(selectCreatorSheet(store.getState())).toBe("closed");
  });

  it("selects an item, another, and clears", () => {
    const { store } = storeWith(["a", "b"]);
    store.dispatch(creatorSelectionActions.selected({ id: "a" }));
    expect(selectCreatorSelected(store.getState())).toBe("a");
    store.dispatch(creatorSelectionActions.selected({ id: "b" }));
    expect(selectCreatorSelected(store.getState())).toBe("b");
    store.dispatch(creatorSelectionActions.selected({ id: null }));
    expect(selectCreatorSelected(store.getState())).toBeNull();
  });

  it("names a station in the editor's form", () => {
    const { store, doc } = storeWith(["a"]);
    const station = doc.state().stations[0]!.id;
    store.dispatch(
      creatorSelectionActions.selected({ id: `station:${station}` }),
    );
    expect(selectCreatorSelected(store.getState())).toBe(`station:${station}`);
  });

  it("opens the sheet once its code is there, and closes it, keeping the selection", () => {
    const { store } = storeWith(["a"]);
    store.dispatch(creatorSelectionActions.selected({ id: "a" }));
    store.dispatch(creatorSelectionActions.sheetOpening());
    expect(selectCreatorSheet(store.getState())).toBe("opening");
    store.dispatch(creatorSelectionActions.sheetOpened());
    expect(selectCreatorSheet(store.getState())).toBe("open");
    store.dispatch(creatorSelectionActions.sheetClosed());
    expect(selectCreatorSheet(store.getState())).toBe("closed");
    expect(selectCreatorSelected(store.getState())).toBe("a");
  });

  // Why: the code of the sheet can arrive seconds after the press. A sheet
  // that came up over an item the creator had let go of by then, or had
  // closed, would cover the scene unasked.
  it("does not open a sheet that was given up while its code loaded", () => {
    const { store } = storeWith(["a", "b"]);
    const sheet = () => selectCreatorSheet(store.getState());
    store.dispatch(creatorSelectionActions.selected({ id: "a" }));
    store.dispatch(creatorSelectionActions.sheetOpening());
    store.dispatch(creatorSelectionActions.selected({ id: null }));
    store.dispatch(creatorSelectionActions.selected({ id: "b" }));
    store.dispatch(creatorSelectionActions.sheetOpened());
    expect(sheet()).toBe("closed");
    store.dispatch(creatorSelectionActions.sheetOpening());
    store.dispatch(creatorSelectionActions.sheetClosed());
    store.dispatch(creatorSelectionActions.sheetOpened());
    expect(sheet()).toBe("closed");
  });

  // Why: "Edit" was pressed for one item. Its code can come seconds later,
  // when the creator has tapped another one: the sheet would come up over an
  // item nobody asked to edit.
  it("gives up a sheet on its way when another item is tapped, not the same", () => {
    const { store } = storeWith(["a", "b"]);
    const sheet = () => selectCreatorSheet(store.getState());
    store.dispatch(creatorSelectionActions.selected({ id: "a" }));
    store.dispatch(creatorSelectionActions.sheetOpening());
    store.dispatch(creatorSelectionActions.selected({ id: "a" }));
    expect(sheet()).toBe("opening");
    store.dispatch(creatorSelectionActions.selected({ id: "b" }));
    expect(sheet()).toBe("closed");
    store.dispatch(creatorSelectionActions.sheetOpened());
    expect(sheet()).toBe("closed");
  });

  // Why: "Edit" pressed twice, or a tap on another item, must not make an
  // open sheet say that it is opening again.
  it("stays open for another item and for a second Edit", () => {
    const { store } = storeWith(["a", "b"]);
    store.dispatch(creatorSelectionActions.selected({ id: "a" }));
    store.dispatch(creatorSelectionActions.sheetOpening());
    store.dispatch(creatorSelectionActions.sheetOpened());
    store.dispatch(creatorSelectionActions.selected({ id: "b" }));
    store.dispatch(creatorSelectionActions.sheetOpening());
    expect(selectCreatorSheet(store.getState())).toBe("open");
  });

  it("keeps the sheet closed when nothing is selected", () => {
    const { store } = storeWith(["a"]);
    store.dispatch(creatorSelectionActions.sheetOpening());
    expect(store.getState().creatorSelection.sheet).toBe("closed");
  });

  it("closes the sheet when the selection is cleared", () => {
    const { store } = storeWith(["a"]);
    store.dispatch(creatorSelectionActions.selected({ id: "a" }));
    store.dispatch(creatorSelectionActions.sheetOpening());
    store.dispatch(creatorSelectionActions.sheetOpened());
    store.dispatch(creatorSelectionActions.selected({ id: null }));
    expect(selectCreatorSheet(store.getState())).toBe("closed");
  });

  it("names nothing the document lacks: a deleted item and an unknown id", () => {
    const { store, doc } = storeWith(["a", "b"]);
    store.dispatch(creatorSelectionActions.selected({ id: "a" }));
    doc.remove("a", "the delete");
    expect(selectCreatorSelected(store.getState())).toBeNull();
    store.dispatch(creatorSelectionActions.selected({ id: "nobody" }));
    expect(selectCreatorSelected(store.getState())).toBeNull();
    store.dispatch(creatorSelectionActions.selected({ id: "station:nobody" }));
    expect(selectCreatorSelected(store.getState())).toBeNull();
  });
});

describe("the sheet about a station", () => {
  const { selected, sheetOpening, sheetOpened, sheetClosed, radiusPreviewed } =
    creatorSelectionActions;
  function opened() {
    const { store, doc } = storeWith(["a"]);
    const id = doc.state().stations[0]!.id;
    store.dispatch(selected({ id: `station:${id}` }));
    store.dispatch(sheetOpening());
    store.dispatch(sheetOpened());
    return {
      store,
      id,
      sheet: () => selectCreatorStationSheet(store.getState()),
    };
  }

  it("is told apart from an item's, on its way and open", () => {
    // Why this test matters: the station's line and its ring follow it, and
    // must not follow the sheet about an item.
    const { store, id, sheet } = opened();
    expect(sheet()).toEqual({ id, sheet: "open", radiusM: null });
    store.dispatch(sheetClosed());
    store.dispatch(selected({ id: `station:${id}` }));
    expect(sheet()).toBeNull();
    store.dispatch(sheetOpening());
    expect(sheet()?.sheet).toBe("opening");
    store.dispatch(selected({ id: "a" }));
    store.dispatch(sheetOpening());
    store.dispatch(sheetOpened());
    expect(sheet()).toBeNull();
  });

  it("lets the station go when it closes or its code did not come", () => {
    // Why this test matters: a station has no card with an X. Left selected
    // it would keep the place buttons away, with nothing on the screen to
    // bring them back.
    const { store, id } = opened();
    store.dispatch(sheetClosed());
    expect(selectCreatorSelected(store.getState())).toBeNull();
    store.dispatch(selected({ id: `station:${id}` }));
    store.dispatch(sheetOpening());
    store.dispatch(sheetClosed());
    expect(selectCreatorSelected(store.getState())).toBeNull();
  });

  it("holds the radius being tried for its own station, until it is given up", () => {
    // Why this test matters: a tried radius that outlived its drag would
    // show the creator a ring the tour does not have.
    const { store, id, sheet } = opened();
    const tried = (stationId: string, radiusM: number | null) =>
      store.dispatch(radiusPreviewed({ stationId, radiusM }));
    tried("another", 60);
    expect(sheet()?.radiusM).toBeNull();
    tried(id, 40);
    expect(sheet()?.radiusM).toBe(40);
    tried(id, null);
    expect(sheet()?.radiusM).toBeNull();
    for (const leave of [
      () => store.dispatch(sheetClosed()),
      () => store.dispatch(selected({ id: "a" })),
      () => store.dispatch(selected({ id: null })),
    ]) {
      store.dispatch(selected({ id: `station:${id}` }));
      store.dispatch(sheetOpening());
      store.dispatch(sheetOpened());
      tried(id, 40);
      leave();
      expect(store.getState().creatorSelection.triedRadiusM).toBeNull();
    }
    tried(id, 40);
    expect(store.getState().creatorSelection.triedRadiusM).toBeNull();
  });
});

describe("what is busy", () => {
  // Why: two actions of one item can overlap (an edit made while the one
  // before is still being backed up). Its card shows the newest, and is
  // free only when both ended, whichever ended first.
  it("shows an item's newest action until all of its actions ended", () => {
    const { busyStarted, busyEnded } = creatorSelectionActions;
    for (const order of [
      [1, 2],
      [2, 1],
    ]) {
      const { store } = storeWith(["a", "b"]);
      const busy = () => [...selectCreatorBusy(store.getState())];
      store.dispatch(busyStarted({ key: 1, id: "a", label: "Saving…" }));
      store.dispatch(busyStarted({ key: 2, id: "a", label: "Moving…" }));
      store.dispatch(busyStarted({ key: 3, id: "b", label: "Deleting…" }));
      expect(busy()).toEqual([
        ["a", "Moving…"],
        ["b", "Deleting…"],
      ]);
      store.dispatch(busyEnded({ key: order[0]! }));
      expect(busy()).toEqual([
        ["a", order[0] === 1 ? "Moving…" : "Saving…"],
        ["b", "Deleting…"],
      ]);
      store.dispatch(busyEnded({ key: order[1]! }));
      expect(busy()).toEqual([["b", "Deleting…"]]);
    }
  });

  it("keeps what is busy over a tap that selects, and drops all at a reset", () => {
    const { store } = storeWith(["a", "b"]);
    const { busyStarted, busyCleared, selected } = creatorSelectionActions;
    store.dispatch(busyStarted({ key: 1, id: "a", label: "Saving…" }));
    store.dispatch(selected({ id: "b" }));
    store.dispatch(selected({ id: null }));
    expect(selectCreatorBusy(store.getState()).get("a")).toBe("Saving…");
    store.dispatch(busyCleared());
    expect(selectCreatorBusy(store.getState()).size).toBe(0);
  });
});

describe("the fingers on the selected item", () => {
  const fingers = (store: ReturnType<typeof storeWith>["store"]) =>
    selectCreatorFingers(store.getState());
  const ready = () => {
    const { store } = storeWith(["a", "b"]);
    store.dispatch(creatorSelectionActions.selected({ id: "a" }));
    store.dispatch(creatorSelectionActions.fingersReady({ ready: true }));
    return store;
  };

  // Why: the card fades and the ring on the item goes by these two. One that
  // stayed on after the item was let go would leave a faded card nobody can
  // press.
  it.each([
    ["the item is let go", creatorSelectionActions.selected({ id: null })],
    ["another item is taken", creatorSelectionActions.selected({ id: "b" })],
    ["the sheet is asked for", creatorSelectionActions.sheetOpening()],
    ["the layer goes", creatorSelectionActions.fingersReady({ ready: false })],
  ])("hold nothing any more once %s", (_, action) => {
    const store = ready();
    store.dispatch(creatorSelectionActions.itemHeld({ held: true }));
    expect(fingers(store)).toMatchObject({ ready: true, held: true });
    store.dispatch(action);
    expect(fingers(store)).toMatchObject({ ready: false, held: false });
  });

  it("hold no item while they have none", () => {
    const { store } = storeWith(["a"]);
    store.dispatch(creatorSelectionActions.fingersReady({ ready: true }));
    store.dispatch(creatorSelectionActions.itemHeld({ held: true }));
    expect(fingers(store)).toMatchObject({ ready: false, held: false });
  });

  // Why: a hint that comes back with every item is a line of text over the
  // camera for the whole visit.
  it("keep which gestures were used, once each, over the selection", () => {
    const store = ready();
    for (const kind of ["move", "size", "move"] as const) {
      store.dispatch(creatorSelectionActions.gestureUsed({ kind }));
    }
    store.dispatch(creatorSelectionActions.selected({ id: "b" }));
    expect(fingers(store).used).toEqual(["move", "size"]);
  });
});

/** A storage backend that keeps the action types it was asked to write. */
class CapturingBackend extends NullStorageBackend {
  readonly written: string[] = [];
  override writeAction(action: unknown, index: number): Promise<void> {
    this.written.push((action as { type: string }).type);
    return super.writeAction(action, index);
  }
}

describe("the selection and the recording", () => {
  it("never writes a selection action into the recording's action log", async () => {
    const backend = new CapturingBackend();
    const store = createTourViewerStore({
      storageBackend: backend,
      persistWhile: () => true,
    });
    store.dispatch(creatorSelectionActions.selected({ id: "a" }));
    store.dispatch(creatorSelectionActions.sheetOpening());
    store.dispatch(creatorSelectionActions.sheetOpened());
    store.dispatch(creatorSelectionActions.sheetClosed());
    store.dispatch(
      creatorSelectionActions.busyStarted({ key: 1, id: "a", label: "…" }),
    );
    // A persisted action as the control: the recording does write.
    store.dispatch({ type: "tourAuthoring/probe" });
    await store.flushPendingActionWrites();
    expect(backend.written).toContain("tourAuthoring/probe");
    expect(
      backend.written.filter((t) => t.startsWith("creatorSelection/")),
    ).toEqual([]);
  });
});
