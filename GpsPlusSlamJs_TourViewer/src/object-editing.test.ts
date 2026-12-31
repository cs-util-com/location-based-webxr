/**
 * Why these tests matter: `authoringObjects` is what the object list, the
 * AR previews and (through `applyObjectChanges`) the Finish all read as
 * "the tour's objects now" (authoring plan 2026-09-28-0953 §3.4, M4). If
 * it disagreed with the Finish, the creator would see one tour and publish
 * another; if `upsertPlaced` appended instead of replacing, an edited
 * hosted object would be written twice and every Finish would throw on the
 * duplicate id. The composed actions are tested through the real setup in
 * `authoring-settle.test.ts`.
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type {
  TourObject,
  TourPin,
} from "gps-plus-slam-app-framework/ar/tour-manifest";

import { applyObjectChanges } from "./authoring-draft.js";
import type { UndoOffer } from "./creator-undo.js";
import { wireObjectEditing } from "./object-editing.js";
import { authoringObjects, upsertPlaced } from "./object-edits.js";
import type { ObjectListHandlers } from "./object-list.js";
import { tourOf } from "./test-support/tour-of.js";
import {
  createTourViewerSession,
  createTourViewerStore,
} from "./tour-viewer-session.js";

function pin(id: string, label = `pin ${id}`): TourPin {
  return {
    id,
    kind: "shortText",
    view: "pin",
    caption: label,
    createdAtIso: "2026-09-30T00:00:00.000Z",
    geo: { lat: 47.5, lon: 8.7, alt: 400, headingDeg: 0 },
  };
}

describe("authoringObjects", () => {
  it("is the manifest with this device's records replacing theirs, new ones after, deleted ones gone", () => {
    const view = authoringObjects(
      [pin("a"), pin("b"), pin("c")],
      [{ object: pin("b", "edited") }, { object: pin("new") }],
      ["c"],
    );
    expect(
      view.map((o) => [o.object.id, o.hosted, o.changed, o.placed !== null]),
    ).toEqual([
      ["a", true, false, false],
      ["b", true, true, true],
      ["new", false, true, true],
    ]);
    expect(view[1]?.object).toEqual(pin("b", "edited"));
  });

  it("lists exactly what the Finish writes, whatever the edits and deletions (property)", () => {
    const ids = fc.constantFrom<string>("a", "b", "c", "d", "e");
    fc.assert(
      fc.property(
        fc.uniqueArray(ids, { maxLength: 5 }),
        fc.uniqueArray(ids, { maxLength: 5 }),
        fc.array(ids, { maxLength: 5 }),
        (hostedIds, placedIds, deleted) => {
          const hosted = hostedIds.map((id) => pin(id));
          const placed = placedIds.map((id) => ({ object: pin(id, "mine") }));
          const view = authoringObjects(hosted, placed, deleted);
          expect(view.map((o) => o.object)).toEqual(
            applyObjectChanges(
              hosted,
              placed.map((p) => p.object),
              deleted,
            ),
          );
        },
      ),
    );
  });
});

describe("upsertPlaced", () => {
  it("replaces the entry with the same id, keeping the others and their order", () => {
    const out = upsertPlaced([{ object: pin("a") }, { object: pin("b") }], {
      object: pin("a", "edited"),
    });
    expect(out.map((p) => p.object)).toEqual([pin("a", "edited"), pin("b")]);
  });

  it("appends an id it does not have", () => {
    const out = upsertPlaced([{ object: pin("a") }], { object: pin("b") });
    expect(out.map((p) => p.object.id)).toEqual(["a", "b"]);
  });
});

/**
 * Why this test matters: a delete names what it took in the list's note
 * and in the strip's Undo ("Undo: delete the long text"). The name comes
 * from the kind's word; a fixed "the photo" there would tell a creator
 * they deleted a picture when they deleted a text, and nothing else would
 * notice.
 */
describe("wireObjectEditing delete", () => {
  it("names a deleted long text by its kind in the note and the Undo", () => {
    const ctx = createTourViewerSession();
    const text: TourObject = {
      id: "door",
      kind: "longText",
      view: "lectern",
      title: "The door",
      body: "Painted red in spring.",
      createdAtIso: "2026-10-19T00:00:00.000Z",
      geo: { lat: 47.5, lon: 8.7, alt: 400, headingDeg: 0 },
    };
    ctx.tourDocument.open(tourOf([text]));
    let handlers: ObjectListHandlers | null = null;
    const notes: string[] = [];
    const offers: UndoOffer[] = [];
    wireObjectEditing({
      ctx,
      arStore: createTourViewerStore(),
      view: {
        bind: (h) => {
          handlers = h;
        },
        render: (model) => {
          notes.push(model.note);
        },
      },
      getArWorldGroup: () => null,
      sessionLive: () => false,
      placementAllowed: () => false,
      settleInputs: () => ({}) as never,
      codes: () => [],
      schedule: () => () => undefined,
      syncPreviews: () => undefined,
      renderAuthorReadout: () => undefined,
      offerUndo: (offer) => {
        offers.push(offer);
      },
    });
    handlers!.remove("door");
    expect(notes).toContain("Deleting the long text…");
    expect(offers.map((o) => o.target)).toEqual(["delete the long text"]);
  });

  // Why: the page takes an object's id for selected again as soon as the
  // document holds it. A delete that left the id in the store would put the
  // creator back into object mode, with the place buttons gone, by an Undo.
  it("does not select the object again when its delete is undone", async () => {
    const ctx = createTourViewerSession();
    const text: TourObject = {
      id: "door",
      kind: "longText",
      view: "lectern",
      title: "The door",
      body: "Painted red in spring.",
      createdAtIso: "2026-10-19T00:00:00.000Z",
      geo: { lat: 47.5, lon: 8.7, alt: 400, headingDeg: 0 },
    };
    ctx.tourDocument.open(tourOf([text]));
    let handlers: ObjectListHandlers | null = null;
    const offers: UndoOffer[] = [];
    const editing = wireObjectEditing({
      ctx,
      arStore: createTourViewerStore(),
      view: {
        bind: (h) => {
          handlers = h;
        },
        render: () => undefined,
      },
      getArWorldGroup: () => null,
      sessionLive: () => true,
      placementAllowed: () => false,
      settleInputs: () => ({}) as never,
      codes: () => [],
      schedule: () => () => undefined,
      syncPreviews: () => undefined,
      renderAuthorReadout: () => undefined,
      offerUndo: (offer) => {
        offers.push(offer);
      },
    });
    editing.select("door");
    expect(editing.selected()).toBe("door");
    handlers!.remove("door");
    await offers[0]!.run(false);
    expect(ctx.tourDocument.objects().map((o) => o.object.id)).toEqual([
      "door",
    ]);
    expect(editing.selected()).toBeNull();
  });
});

/**
 * Why this test matters: an item not shown in AR is reported in the
 * list's note at a moment the creator did not choose. Said at once, it
 * would take the Undo held beside a delete's outcome away; it waits until
 * that hold ends.
 */
describe("wireObjectEditing report", () => {
  const MISSING = '"Mill" is not shown in AR: it could not be drawn.';
  async function ticks(): Promise<void> {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  }

  /** A long text and a pin on the page, the list's renders, the holds
   *  armed, and (with `slow`) draft writes that wait for `land`. */
  function reportHarness(slow = false, draw: () => void = () => undefined) {
    const ctx = createTourViewerSession();
    const text: TourObject = {
      id: "door",
      kind: "longText",
      view: "lectern",
      title: "The door",
      body: "Painted red in spring.",
      createdAtIso: "2026-10-19T00:00:00.000Z",
      geo: { lat: 47.5, lon: 8.7, alt: 400, headingDeg: 0 },
    };
    ctx.tourDocument.open(tourOf([text, pin("gate", "Gate")]));
    const writes: ((ok?: boolean) => void)[] = [];
    if (slow) {
      const write = () =>
        new Promise<boolean>((resolve) => {
          writes.push((ok = true) => {
            resolve(ok);
          });
        });
      ctx.tourDocument.follow({
        saveObject: write,
        saveDeletion: write,
        forgetDeletion: write,
        forgetObject: () => write().then(() => undefined),
        saveSettings: write,
      });
    }
    let handlers: ObjectListHandlers | null = null;
    const models: { note: string; undo: string | null }[] = [];
    const holds: { fn: () => void; over: boolean }[] = [];
    const editing = wireObjectEditing({
      ctx,
      arStore: createTourViewerStore(),
      view: {
        bind: (h) => {
          handlers = h;
        },
        render: (model) => {
          models.push({ note: model.note, undo: model.undo });
        },
      },
      getArWorldGroup: () => null,
      sessionLive: () => false,
      placementAllowed: () => false,
      settleInputs: () => ({}) as never,
      codes: () => [],
      schedule: (fn) => {
        const hold = { fn, over: false };
        holds.push(hold);
        return () => {
          hold.over = true;
        };
      },
      syncPreviews: draw,
      renderAuthorReadout: () => undefined,
    });
    return {
      ctx,
      editing,
      models,
      note: () => models.at(-1)!.note,
      handlers: (): ObjectListHandlers => handlers!,
      /** Land the draft write issued as the `index`th, or refuse it. */
      landOne: async (index: number, ok: boolean): Promise<void> => {
        writes[index]!(ok);
        await ticks();
      },
      /** Land every draft write issued so far, and what follows it. */
      land: async (): Promise<void> => {
        for (let round = 0; round < 3; round += 1) {
          for (const write of writes.splice(0)) write();
          await ticks();
        }
      },
      /** Ends the one hold still running. */
      fireLive: (): void => {
        const live = holds.filter((h) => !h.over);
        expect(live).toHaveLength(1);
        live[0]!.over = true;
        live[0]!.fn();
      },
    };
  }

  // Why this test matters: the undo is in the tour before the scene is drawn.
  // An error of the drawing that ended it there would leave the creator
  // without a word, also about a backup that failed.
  it.each([
    [true, /^Restored the long text\.$/],
    [false, /^Restored the long text, but this device could not/],
  ])(
    "says how a delete's undo ended though drawing the scene threw (backed up: %s)",
    async (ok, said) => {
      let broken = false;
      const h = reportHarness(true, () => {
        if (broken) throw new Error("no scene");
      });
      h.handlers().remove("door");
      await h.landOne(0, true);
      broken = true;
      expect(h.models.at(-1)!.undo).toBe("the long text");
      h.handlers().undo();
      expect(h.note()).toBe("Restoring the long text…");
      await h.landOne(1, ok);
      await h.landOne(2, ok);
      expect(h.note()).toMatch(said);
    },
  );

  // Why: a creator opens another tour while a change of the first is still
  // being written, or waits for the question about unsaved work. Said then,
  // its outcome stands in a list that has no such item.
  describe("after another tour opened", () => {
    /** As the page switches tours: its list is reset, then the next opens. */
    function switchTour(h: ReturnType<typeof reportHarness>): void {
      h.editing.reset();
      h.ctx.tourDocument.open(tourOf([pin("oak", "Oak")]));
      h.editing.render();
    }

    it.each([
      ["editText", true],
      ["editText", false],
      ["remove", true],
      ["remove", false],
    ] as const)(
      "says nothing of the first one's %s (backed up: %s)",
      async (action, ok) => {
        const h = reportHarness(true);
        h.handlers()[action]("gate", "Mill");
        switchTour(h);
        await h.landOne(0, ok);
        expect(h.models.at(-1)).toEqual({ note: "", undo: null });
      },
    );

    it.each(["editText", "remove"] as const)(
      "says nothing of the first one's %s that waited and was dropped",
      async (action) => {
        const h = reportHarness();
        const { draftGate } = h.ctx.store;
        draftGate.hold(() => undefined);
        h.handlers()[action]("gate", "Mill");
        switchTour(h);
        draftGate.drop();
        await ticks();
        expect(h.models.at(-1)).toEqual({ note: "", undo: null });
      },
    );

    it("still says what a report of the new tour waited with", async () => {
      const h = reportHarness(true);
      h.handlers().editText("gate", "Mill");
      switchTour(h);
      h.editing.report(() => MISSING);
      await h.landOne(0, true);
      expect(h.note()).toBe(MISSING);
    });
  });

  it("keeps a held Undo, and says the report once the hold ends", async () => {
    const h = reportHarness();
    h.handlers().remove("door");
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
    const deleted = h.models.at(-1)!;
    expect(deleted.note).toMatch(/^Deleted the long text/);
    expect(deleted.undo).toBe("the long text");
    h.editing.report(() => '"Gate" is not shown in AR: it could not be drawn.');
    expect(h.models.at(-1)).toEqual(deleted);
    h.fireLive();
    expect(h.models.at(-1)).toEqual({
      note: '"Gate" is not shown in AR: it could not be drawn.',
      undo: null,
    });
  });

  // Why this test matters: on the page the note's Undo is the only way back
  // from a delete. An older action's failed backup is said over the delete's
  // note, but the delete is still the tour's last step.
  it("keeps a delete's Undo beside an older action's failed backup, for as long as the delete is the last step", async () => {
    const h = reportHarness(true);
    h.handlers().editText("gate", "Mill");
    h.handlers().remove("door");
    await h.landOne(1, true);
    expect(h.models.at(-1)).toMatchObject({ undo: "the long text" });
    await h.landOne(0, false);
    const failed = h.models.at(-1)!;
    expect(failed.note).toMatch(
      /^Changed to "Mill", but this device could not/,
    );
    expect(failed.undo).toBe("the long text");
    h.fireLive();
    expect(h.models.at(-1)).toEqual({ note: failed.note, undo: null });

    const late = reportHarness(true);
    late.handlers().editText("gate", "Mill");
    late.handlers().remove("door");
    await late.landOne(1, true);
    late.ctx.tourDocument.rename("Another name");
    await late.landOne(0, false);
    expect(late.models.at(-1)).toEqual({ note: failed.note, undo: null });
  });

  // Why this test matters: the note tells of "One", whose backup failed late,
  // while the button beside it restores "Two". Unnamed, it would read as
  // the way back for "One".
  it("names the item its Undo restores beside another delete's failed backup", async () => {
    const h = reportHarness(true);
    h.handlers().remove("gate");
    h.handlers().remove("door");
    await h.landOne(1, true);
    await h.landOne(0, false);
    expect(h.note()).toMatch(/^The delete of "Gate" could not be backed up/);
    expect(h.models.at(-1)!.undo).toBe("the long text");
    h.handlers().undo();
    expect(h.note()).toBe("Restoring the long text…");
  });

  // Why this test matters: a report waits through later outcomes too (an
  // Undo said within the hold); worded when it arrived, it would name an
  // item the Undo took away.
  it("words a waiting report when it is said, and says nothing once nothing is missing", async () => {
    const h = reportHarness();
    h.handlers().remove("door");
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
    let now = '"Gate" is not shown in AR: it could not be drawn.';
    h.editing.report(() => now);
    h.editing.announce("Undid placing the pin.");
    now = "";
    h.fireLive();
    expect(h.models.at(-1)!.note).toBe("Undid placing the pin.");
    expect(h.models.some((m) => m.note.includes("Gate"))).toBe(false);
  });

  // Why this test matters: saving a pin's text unchanged clears the note and
  // with it the hold the report waited for. With no other hold to end, the
  // creator would never hear that an item is missing in AR.
  it("says a waiting report when an action without words ends the hold", async () => {
    const h = reportHarness();
    h.handlers().remove("door");
    await ticks();
    h.editing.report(() => MISSING);
    expect(h.note()).toMatch(/^Deleted the long text/);
    h.handlers().editText("gate", "Gate");
    expect(h.models.at(-1)).toEqual({ note: MISSING, undo: null });
  });

  // Why these tests matter: a report said while an action is still being
  // written stands only until the action's outcome replaces it, a moment
  // later, so nobody reads it.
  describe("while an action is being written", () => {
    it.each([
      {
        what: "a delete",
        act: (h: ReturnType<typeof reportHarness>) => {
          h.handlers().remove("door");
        },
        during: "Deleting the long text…",
        outcome: /^Deleted the long text/,
      },
      {
        what: "an edit",
        act: (h: ReturnType<typeof reportHarness>) => {
          h.handlers().editText("gate", "Mill gate");
        },
        during: "",
        outcome: /^Saved "Mill gate"/,
      },
    ])("waits for the outcome of $what", async ({ act, during, outcome }) => {
      const h = reportHarness(true);
      act(h);
      h.editing.report(() => MISSING);
      expect(h.note()).toBe(during);
      await h.land();
      expect(h.note()).toMatch(outcome);
      h.fireLive();
      expect(h.note()).toBe(MISSING);
    });

    it("waits for the outcome of an Undo", async () => {
      const h = reportHarness(true);
      h.handlers().remove("door");
      await h.land();
      h.handlers().undo();
      h.editing.report(() => MISSING);
      expect(h.note()).toBe("Restoring the long text…");
      await h.land();
      expect(h.note()).toBe("Restored the long text.");
      h.fireLive();
      expect(h.note()).toBe(MISSING);
    });

    // The outcome is another change's then, and may have been said and gone.
    it("is said at the end of a slow write that has no outcome to say", async () => {
      const h = reportHarness(true);
      h.handlers().remove("door");
      h.editing.report(() => MISSING);
      h.ctx.tourDocument.edit(pin("gate", "Mill gate"), "the text");
      h.fireLive();
      expect(h.note()).toBe("Deleting the long text…");
      await h.land();
      expect(h.note()).toBe(MISSING);
    });
  });

  // Why this test matters: the newest report is the whole list of what is
  // missing. An older one said after it would name items that came back.
  it("does not say an older waiting report after a newer one", async () => {
    const h = reportHarness();
    h.handlers().remove("door");
    await ticks();
    h.editing.report(() => "the older report");
    h.handlers().editText("gate", "Mill gate");
    await ticks();
    h.editing.report(() => MISSING);
    expect(h.note()).toBe(MISSING);
    h.fireLive();
    expect(h.note()).toBe(MISSING);
    expect(h.models.some((m) => m.note === "the older report")).toBe(false);
  });

  // Why this test matters: a report said again after each later outcome
  // would take the creator's note for good, whatever they do next.
  it("says a report once: a later outcome is not followed by it again", async () => {
    const h = reportHarness();
    h.editing.report(() => MISSING);
    expect(h.note()).toBe(MISSING);
    h.fireLive();
    h.handlers().editText("gate", "Mill gate");
    await ticks();
    const outcome = h.note();
    expect(outcome).not.toBe(MISSING);
    h.fireLive();
    await ticks();
    expect(h.note()).toBe(outcome);
  });

  // Why this test matters: a report is about one visit's scene. Said after
  // the visit ended or another tour opened, it names items of a scene that
  // is gone.
  it("drops a waiting report at a reset", async () => {
    const h = reportHarness();
    h.handlers().remove("door");
    await ticks();
    h.editing.report(() => MISSING);
    h.editing.reset();
    h.handlers().editText("gate", "Mill gate");
    await ticks();
    h.fireLive();
    expect(h.models.some((m) => m.note === MISSING)).toBe(false);
  });
});

/**
 * Why these tests matter: a captured photo's draft record is read back only
 * with its picture beside it. An edit of such a photo said to be saved
 * while its picture is not kept would be gone after a reload, with the
 * creator told otherwise.
 */
describe("wireObjectEditing pictureKept", () => {
  const photo = (id: string, image: string): TourObject => ({
    id,
    kind: "picture",
    view: "plane",
    image,
    widthM: 1,
    imageAsset: { id: image, path: `content/${image}.jpg`, kind: "image" },
    createdAtIso: "2026-10-19T00:00:00.000Z",
    geo: { lat: 47.5, lon: 8.7, alt: 400, headingDeg: 0 },
  });

  function harness(
    loadPicture?: (path: string) => Promise<Blob>,
    lands: () => Promise<boolean> = () => Promise.resolve(true),
  ) {
    const ctx = createTourViewerSession();
    ctx.tourDocument.open(tourOf([photo("p", "p"), photo("made", "file")]));
    ctx.tourDocument.follow({
      saveObject: lands,
      saveDeletion: lands,
      forgetDeletion: lands,
      forgetObject: () => Promise.resolve(),
      saveSettings: lands,
    });
    const editing = wireObjectEditing({
      ctx,
      arStore: createTourViewerStore(),
      view: { bind: () => undefined, render: () => undefined },
      getArWorldGroup: () => null,
      sessionLive: () => true,
      placementAllowed: () => false,
      settleInputs: () => ({}) as never,
      codes: () => [],
      schedule: () => () => undefined,
      syncPreviews: () => undefined,
      renderAuthorReadout: () => undefined,
      ...(loadPicture === undefined ? {} : { loadPicture }),
    });
    /** An edit of the photo, as the AR page's commands make one. */
    const edit = (): void => {
      const now = ctx.tourDocument.objects().find((o) => o.object.id === "p")!;
      ctx.tourDocument.edit(
        { ...now.object, title: "The door" } as TourObject,
        "the title",
      );
    };
    return { ctx, editing, edit };
  }

  it("reads the photo's picture once, waits for it, and answers whether it is kept", async () => {
    const paths: string[] = [];
    let give: (blob: Blob) => void = () => undefined;
    const { ctx, editing, edit } = harness((path) => {
      paths.push(path);
      return new Promise((resolve) => {
        give = resolve;
      });
    });
    editing.select("p");
    edit();
    const kept = editing.pictureKept("p");
    expect(ctx.tourDocument.pictureOf("p")).toBeUndefined();
    give(new Blob(["jpg"]));
    await expect(kept).resolves.toBe(true);
    expect(ctx.tourDocument.pictureOf("p")).toBeDefined();
    await expect(editing.pictureKept("p")).resolves.toBe(true);
    expect(paths).toEqual(["content/p.jpg"]);
  });

  it("is true at once for an edit made after the picture was read", async () => {
    // The read found no record to save again; the edit's own write takes
    // the picture along.
    const { ctx, editing, edit } = harness(() =>
      Promise.resolve(new Blob(["jpg"])),
    );
    editing.select("p");
    while (ctx.tourDocument.pictureOf("p") === undefined)
      await Promise.resolve();
    edit();
    await expect(editing.pictureKept("p")).resolves.toBe(true);
  });

  it("is false when the record could not be saved again with its picture", async () => {
    const { editing, edit } = harness(
      () => Promise.resolve(new Blob(["jpg"])),
      () => Promise.resolve(false),
    );
    edit();
    await expect(editing.pictureKept("p")).resolves.toBe(false);
  });

  it("is false for a photo whose picture cannot be read", async () => {
    const { editing } = harness(() => Promise.reject(new Error("gone")));
    await expect(editing.pictureKept("p")).resolves.toBe(false);
    await expect(harness().editing.pictureKept("p")).resolves.toBe(false);
  });

  it("is true for a picture made from a file of the tour, and an unknown item", async () => {
    // Their records need no picture beside them.
    const { editing } = harness();
    await expect(editing.pictureKept("made")).resolves.toBe(true);
    await expect(editing.pictureKept("gone")).resolves.toBe(true);
  });
});
