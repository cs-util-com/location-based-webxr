/**
 * Why these tests matter: the object list is the creator's only way to
 * edit, move or delete what a tour carries. What
 * it offers must match what the actions can do - a Move offered on a card
 * or on a desktop page would be a button that can only fail - and in AR
 * the selection must come first without any object disappearing from the
 * list. The DOM half is covered by the Playwright suite.
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { TOUR_PICTURE_VIEWPOINT_VIEWS } from "gps-plus-slam-app-framework/ar/tour-kinds";
import type {
  TourObject,
  TourPicture,
  TourPin,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { createSlamAppStore } from "gps-plus-slam-app-framework/state";
import { NullStorageBackend } from "gps-plus-slam-app-framework/storage";

import {
  objectListModel,
  SELECT_HINT,
  type ObjectListEntry,
  type ObjectListState,
} from "./object-list.js";
import { BLOCK_PLACEMENT } from "./placement/placement-rows.js";

// The geodesy behind the distance is licence-gated; the store's
// construction activates it (the same activation main.ts performs at boot).
createSlamAppStore({ storageBackend: new NullStorageBackend() });

function pin(id: string, lat = 47.5): TourPin {
  return {
    id,
    kind: "shortText",
    view: "pin",
    caption: `pin ${id}`,
    createdAtIso: "2026-09-30T00:00:00.000Z",
    geo: { lat, lon: 8.7, alt: 400, headingDeg: 0 },
  };
}

function photo(id: string): TourPicture {
  return {
    id,
    kind: "picture",
    view: "plane",
    image: id,
    widthM: 1,
    imageAsset: {
      id: id,
      path: `content/${id}.jpg`,
      kind: "image",
      width: 4,
      height: 3,
    },
    createdAtIso: "2026-09-30T00:00:00.000Z",
    geo: { lat: 47.5, lon: 8.7, alt: 400, rotation: [0, 0, 0, 1] },
  };
}

function entry(object: TourObject, hosted = true, changed = false) {
  return { object, hosted, changed };
}

function state(overrides: Partial<ObjectListState>): ObjectListState {
  return {
    entries: [],
    codes: [],
    inAr: false,
    selectedId: null,
    busy: new Map(),
    locked: false,
    note: "",
    undo: false,
    ...overrides,
  };
}

describe("objectListModel on the page", () => {
  // Why: every item must be findable here, so no kind or view drops a
  // row; a free video stands in the world (no free item is a card any
  // more), so its row says its distance, and in AR it can be moved.
  it("gives a free character and a free video a row, each with its distance", () => {
    const ann: TourObject = {
      id: "ann",
      kind: "character",
      view: "speak",
      geo: pin("a").geo,
      name: "Ann",
      image: "ann",
      caption: "Hello",
    };
    const card: TourObject = {
      id: "c",
      kind: "video",
      view: "screen",
      video: "clip",
      widthM: 1.6,
      geo: pin("c").geo,
    };
    const codes = [pin("code").geo];
    const model = objectListModel(
      state({ codes, entries: [entry(pin("a")), entry(ann), entry(card)] }),
    );
    expect(model.rows.map((r) => r.id)).toEqual(["a", "ann", "c"]);
    expect(model.heading).toBe("Objects in this tour (3)");
    expect(model.rows[2]?.detail).toMatch(/from the code/);
    expect(model.rows[0]?.detail).toMatch(/from the code/);
    const inAr = objectListModel(
      state({ inAr: true, selectedId: "c", entries: [entry(card)] }),
    );
    expect(inAr.rows[0]?.canMove).toBe(true);
  });

  it("lists every object with edit and delete, and no Move - that needs AR", () => {
    const model = objectListModel(
      state({ entries: [entry(pin("a")), entry(photo("p"), false, true)] }),
    );
    expect(model.hidden).toBe(false);
    expect(model.heading).toBe("Objects in this tour (2)");
    expect(model.rows.map((r) => r.id)).toEqual(["a", "p"]);
    expect(model.rows.map((r) => r.canMove)).toEqual([false, false]);
    // A photo's caption is shown nowhere, so it gets no Edit text.
    expect(model.rows.map((r) => r.canEditText)).toEqual([true, false]);
    expect(model.hint).toMatch(/AR setup/);
  });

  it("says where each object stands and how far it is from the code", () => {
    const codes = [pin("code", 47.5).geo];
    const model = objectListModel(
      state({
        codes,
        entries: [
          // ~11.1 m north of the code.
          entry(pin("a", 47.5001)),
          entry(pin("b"), true, true),
          entry(pin("c"), false, true),
        ],
      }),
    );
    expect(model.rows.map((r) => r.detail)).toEqual([
      "Pin · in the zip · 11 m from the code",
      "Pin · changed, not yet in the zip · 0 m from the code",
      "Pin · new, not yet in the zip · 0 m from the code",
    ]);
    expect(model.rows[0]?.title).toBe("pin a");
  });

  it("names the NEAREST code when the tour has several, and none without a code", () => {
    const two = objectListModel(
      state({
        codes: [pin("far", 47.501).geo, pin("near", 47.5001).geo],
        entries: [entry(pin("a"))],
      }),
    );
    expect(two.rows[0]?.detail).toBe(
      "Pin · in the zip · 11 m from the nearest code",
    );
    const none = objectListModel(state({ entries: [entry(photo("p"))] }));
    expect(none.rows[0]?.detail).toBe("Photo · in the zip");
    expect(none.rows[0]?.title).toBe("Photo");
  });

  it("names a photo whose caption is only blanks 'Photo', as the summary map does (object-describe.ts)", () => {
    // Why: the list showed a blank title where the map named the photo
    // (M6 E1 plan review #3); one rule names an object on every page.
    const blank = objectListModel(
      state({ entries: [entry({ ...photo("p"), caption: "   " })] }),
    );
    expect(blank.rows[0]?.title).toBe("Photo");
  });

  it("is hidden with nothing to list and nothing to say", () => {
    expect(objectListModel(state({})).hidden).toBe(true);
    // ...but a last outcome ("Deleted ...") still shows with an empty list.
    expect(objectListModel(state({ note: "Deleted." })).hidden).toBe(false);
  });

  it("offers Undo beside the note while a delete can still be undone, on the page and in AR (M4 review #5)", () => {
    // Why: a delete had no confirm and no undo, so one mis-tap lost a
    // hosted note. The Undo lives with the outcome it undoes, and keeps the
    // list shown even when the delete emptied it.
    for (const inAr of [false, true]) {
      const model = objectListModel(
        state({ inAr, note: 'Deleted "Gate".', undo: true }),
      );
      expect(model.undo).toBe(true);
      expect(model.hidden).toBe(false);
    }
    expect(objectListModel(state({ note: "Saved." })).undo).toBe(false);
    // A move waiting for its answer stands on both the page and in AR.
    const question = { text: "Change?", declined: "Or not." };
    for (const inAr of [false, true]) {
      expect(objectListModel(state({ inAr, question })).question).toEqual(
        question,
      );
    }
    expect(objectListModel(state({})).question).toBeNull();
  });

  it("locks a busy row, and every row while a Finish runs", () => {
    const busy = objectListModel(
      state({
        entries: [entry(pin("a")), entry(pin("b"))],
        busy: new Map([["a", "Saving…"]]),
      }),
    );
    expect(busy.rows.map((r) => [r.enabled, r.busy])).toEqual([
      [false, "Saving…"],
      [true, null],
    ]);
    const locked = objectListModel(
      state({ entries: [entry(pin("a"))], locked: true }),
    );
    expect(locked.rows[0]?.enabled).toBe(false);
  });
});

describe("objectListModel in AR", () => {
  // Why (pinning): a model is listed in AR as what it is, never with the
  // photo's look or word over the camera; the rows of pins and photos were
  // tested, the model's row was not.
  it("never calls a selected model a photo", () => {
    const statue: TourObject = {
      id: "m",
      kind: "model",
      view: "placed",
      asset: "statue",
      sizeM: 2,
      createdAtIso: "2026-09-30T00:00:00.000Z",
      geo: { lat: 47.5, lon: 8.7, alt: 400, rotation: [0, 0, 0, 1] },
    };
    const model = objectListModel(
      state({ inAr: true, selectedId: "m", entries: [entry(statue)] }),
    );
    expect(model.rows.map((r) => r.kind)).toEqual(["model"]);
    expect(model.rows[0]?.title).not.toMatch(/photo/i);
    expect(model.rows[0]?.detail).not.toMatch(/photo/i);
    expect(model.rows[0]?.canMove).toBe(true);
  });

  // Why: the creator sees every drawn item through the camera and can put
  // it right only there, so what the world shows can be moved whatever its
  // kind; a card stands nowhere, and a Move of it would write a pose no
  // visitor ever sees. The placement rows say which is which.
  it("offers Move for every kind and view the world shows, and for no other", () => {
    for (const [kind, views] of Object.entries(BLOCK_PLACEMENT)) {
      for (const [view, row] of Object.entries(views)) {
        const object = { ...pin("x"), kind, view } as unknown as TourObject;
        const model = objectListModel(
          state({ inAr: true, selectedId: "x", entries: [entry(object)] }),
        );
        expect([kind, view, model.rows[0]?.canMove]).toEqual([
          kind,
          view,
          row.posed,
        ]);
      }
    }
  });

  // Why: a picture seen from its viewpoint is drawn where the viewpoint
  // says. A Move of it would write a new pose, say "Moved", and change
  // nothing the creator or a visitor sees. Without a viewpoint the same view
  // draws as a plane at its pose, and a stand-here video hangs at its pose
  // whatever its viewpoint: both can be moved.
  it("offers no Move for a picture lined up from its viewpoint", () => {
    const viewpoint = {
      position: [0, 1.6, 8],
      rotation: [0, 0, 0, 1],
      hfovDeg: 56,
      distanceM: 6,
    };
    const offered = (fields: object, inAr = true) =>
      objectListModel(
        state({
          inAr,
          selectedId: "x",
          entries: [entry({ ...photo("x"), ...fields })],
        }),
      );
    for (const view of TOUR_PICTURE_VIEWPOINT_VIEWS) {
      const aligned = offered({ view, viewpoint });
      expect([view, aligned.rows[0]?.canMove]).toEqual([view, false]);
      // It is still found by its distance, and still edited and deleted.
      expect(aligned.rows[0]?.enabled).toBe(true);
      expect(offered({ view, viewpoint }, false).hint).toBe("");
      expect([view, offered({ view }).rows[0]?.canMove]).toEqual([view, true]);
    }
    expect(offered({ view: "plane", viewpoint }).rows[0]?.canMove).toBe(true);
    const video = { kind: "video", view: "standHere", viewpoint };
    expect(offered(video).rows[0]?.canMove).toBe(true);
  });

  it("says on the page how an item is moved, whatever its kind", () => {
    const model = objectListModel(state({ entries: [entry(photo("p"))] }));
    expect(model.hint).toMatch(/^To move an item, /);
  });

  it("shows ONLY the selected object, with Move - nothing else over the camera", () => {
    // Why: the DOM overlay IS the screen and cannot be scrolled; a closed
    // disclosure of every object still laid its buttons out below the
    // first screen on a small phone (ar-layout.spec.js, 360x640). The page
    // lists everything; in AR a tap picks the one to edit.
    const model = objectListModel(
      state({
        inAr: true,
        selectedId: "b",
        entries: [entry(pin("a")), entry(pin("b")), entry(photo("p"))],
      }),
    );
    expect(model.rows.map((r) => [r.id, r.selected, r.canMove])).toEqual([
      ["b", true, true],
    ]);
    expect(model).not.toHaveProperty("moreRows");
    expect(model.hint).toBe("");
  });

  it("has no Previous / Next: an object is selected by a tap on it (polish round M3, Q-HUD)", () => {
    // Why: the owner found cycling through the objects with left/right
    // and then acting made little sense (B2) and chose tap-to-select only
    // (Q-HUD). The model carries no chooser any more, in AR or on the page.
    const entries = [entry(pin("a")), entry(pin("b")), entry(photo("p"))];
    for (const model of [
      objectListModel(state({ inAr: true, selectedId: "b", entries })),
      objectListModel(state({ inAr: true, entries })),
      objectListModel(state({ entries })),
    ]) {
      expect(model).not.toHaveProperty("chooser");
    }
  });

  it("puts the selected object's controls on ONE line in AR, with Close to let it go (360x640, ar-layout.spec.js)", () => {
    // Why: the selected state is one line of buttons under one line of
    // text so every control fits the first screen of a 360x640 phone (the
    // layout e2e, 2026-10-01). With Previous and Next gone, Close is
    // on that line (H1's object bar): object mode is left by a tap on it
    // or on empty scene.
    const codes = [pin("code", 47.5001).geo];
    const entries = [entry(pin("a")), entry(pin("b")), entry(photo("p"))];
    const model = objectListModel(
      state({ inAr: true, selectedId: "b", entries, codes }),
    );
    expect(model.rows).toHaveLength(1);
    expect(model.rows[0]).toMatchObject({
      compact: true,
      canDeselect: true,
      // Kind and standing are the page's; in AR only how far it is.
      detail: "11 m from the code",
    });
    // The page keeps full rows, and nothing to let go of.
    const page = objectListModel(state({ selectedId: "b", entries, codes }));
    expect(page.rows.every((r) => !r.compact && !r.canDeselect)).toBe(true);
    expect(page.rows[1]?.detail).toBe("Pin · in the zip · 11 m from the code");
  });

  it("says how to select while nothing is selected", () => {
    const model = objectListModel(
      state({ inAr: true, entries: [entry(pin("a"))] }),
    );
    expect(model.rows).toEqual([]);
    expect(model.hint).toBe(SELECT_HINT);
  });

  it("lists every object exactly once on the page, and in AR at most the selected one (property)", () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.constantFrom("a", "b", "c", "d", "e"), {
          maxLength: 5,
        }),
        fc.option(fc.constantFrom("a", "b", "c", "x")),
        fc.boolean(),
        (ids, selectedId, inAr) => {
          const entries: ObjectListEntry[] = ids.map((id) => entry(pin(id)));
          const model = objectListModel(state({ entries, selectedId, inAr }));
          const shown = model.rows.map((r) => r.id);
          const selectedShown =
            selectedId !== null && (ids as string[]).includes(selectedId)
              ? [selectedId]
              : [];
          expect([...shown].sort()).toEqual(
            inAr ? selectedShown : [...ids].sort(),
          );
          // The count is in the heading on the page; AR has no heading.
          expect(model.heading).toBe(
            inAr ? "" : `Objects in this tour (${String(ids.length)})`,
          );
        },
      ),
    );
  });
});
