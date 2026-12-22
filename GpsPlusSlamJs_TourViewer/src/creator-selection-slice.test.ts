/**
 * Why these tests matter: the creator's AR selection is read by more than
 * the object list - the previews, the ring on the selected object and the
 * place buttons all follow it, and the sheet a later step opens on it
 * will too. It lives in the page's store so every reader sees the newest
 * value; these pin its transitions, that a cleared selection closes the
 * sheet (a sheet about nothing would stay open), and that its actions
 * never enter a troubleshooting recording's action log, which is about
 * the tour, not about which object a tap picked.
 */
import { NullStorageBackend } from "gps-plus-slam-app-framework/storage";
import { describe, expect, it } from "vitest";

import { createCreatorDocument } from "./creator-document.js";
import {
  creatorSelectionActions,
  selectCreatorSelected,
  selectCreatorSheet,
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

  it("opens and closes the sheet on a selection", () => {
    const { store } = storeWith(["a"]);
    store.dispatch(creatorSelectionActions.selected({ id: "a" }));
    store.dispatch(creatorSelectionActions.sheetOpened());
    expect(selectCreatorSheet(store.getState())).toBe("open");
    store.dispatch(creatorSelectionActions.sheetClosed());
    expect(selectCreatorSheet(store.getState())).toBe("closed");
    expect(selectCreatorSelected(store.getState())).toBe("a");
  });

  it("keeps the sheet closed when nothing is selected", () => {
    const { store } = storeWith(["a"]);
    store.dispatch(creatorSelectionActions.sheetOpened());
    expect(selectCreatorSheet(store.getState())).toBe("closed");
  });

  it("closes the sheet when the selection is cleared", () => {
    const { store } = storeWith(["a"]);
    store.dispatch(creatorSelectionActions.selected({ id: "a" }));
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
    store.dispatch(creatorSelectionActions.sheetOpened());
    store.dispatch(creatorSelectionActions.sheetClosed());
    // A persisted action as the control: the recording does write.
    store.dispatch({ type: "tourAuthoring/probe" });
    await store.flushPendingActionWrites();
    expect(backend.written).toContain("tourAuthoring/probe");
    expect(
      backend.written.filter((t) => t.startsWith("creatorSelection/")),
    ).toEqual([]);
  });
});
