/**
 * The AR page's edit commands (`ar-edit-commands.ts`).
 *
 * Why these tests matter: in AR a creator edits away from the desk, with a
 * draft on the phone as the only copy. Each edit must end in words: saved,
 * not backed up, refused and why, or nothing changed. An outcome left out
 * leaves the creator walking off with work that is gone at the next reload.
 * That the edits themselves are the desktop editor's is checked against it,
 * in `../tour-document-parity.test.ts`.
 */
import type { TourObject } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { describe, expect, it } from "vitest";

import type { UndoOffer } from "../creator-undo.js";
import {
  DRAFT_BEING_READ,
  DRAFT_DECIDE_BEFORE_EDIT,
  DRAFT_DELETING,
} from "../draft-edit-gate.js";
import {
  NOT_IN_TOUR,
  STATION_REFUSALS,
} from "../editor/inspector-write-rules.js";
import { FINISH_RUNS_WAIT } from "../finish-status.js";
import { NOT_BACKED_UP } from "../object-editing.js";
import {
  inspectorTour,
  STORY_STATION,
} from "../test-support/inspector-tour.js";
import { stationIdOf } from "../test-support/tour-of.js";
import { tourDocumentActions } from "../tour-document.js";
import type { TourDocumentDraft } from "../tour-document-draft.js";
import { selectTourDraft, tourDraftActions } from "../tour-draft-slice.js";
import {
  createTourViewerSession,
  createTourViewerStore,
} from "../tour-viewer-session.js";
import {
  createArEditCommands,
  type ArEditCommands,
  type ArEditReport,
} from "./ar-edit-commands.js";

/** What was said, the late outcomes by whether they failed. */
interface Said {
  readonly kind: ArEditReport["kind"] | "saved" | "not-backed-up";
  readonly text: string;
}

/** A draft whose writes land or not, as told. */
function draftOf(lands: () => Promise<boolean>): TourDocumentDraft {
  return {
    saveObject: lands,
    saveDeletion: lands,
    forgetDeletion: lands,
    forgetObject: () => Promise.resolve(),
    saveSettings: lands,
  };
}

function harness({
  lands = () => Promise.resolve(true),
  pictureKept = () => Promise.resolve(true),
  offers = [],
}: {
  lands?: () => Promise<boolean>;
  pictureKept?: (id: string) => Promise<boolean>;
  offers?: UndoOffer[];
} = {}) {
  const store = createTourViewerStore();
  const ctx = createTourViewerSession(store);
  ctx.tourDocument.open(inspectorTour());
  ctx.tourDocument.follow(draftOf(lands));
  ctx.arSessionGeneration = 3;
  const reports: Said[] = [];
  const logged: { type: string; payload: unknown }[] = [];
  let changes = 0;
  const commands = createArEditCommands({
    ctx,
    log: (action) => {
      logged.push(action);
    },
    report: (report) => {
      reports.push(report);
    },
    written: async (writes, outcome) => {
      const ok = await writes.catch(() => false);
      const { text, failed } = outcome(ok);
      if (text !== "") {
        reports.push({ kind: failed ? "not-backed-up" : "saved", text });
      }
      return ok;
    },
    changed: () => {
      changes += 1;
    },
    pictureKept,
    offerUndo: (offer) => {
      offers.push(offer);
    },
  });
  return {
    store,
    tour: ctx.tourDocument,
    commands,
    reports,
    logged,
    changes: () => changes,
    object: (id: string): TourObject =>
      ctx.tourDocument.objects().find((o) => o.object.id === id)!.object,
  };
}

async function settled(): Promise<void> {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
}

/** One edit through each command, each one the tour takes. */
const WRITES: Readonly<
  Record<keyof ArEditCommands, (c: ArEditCommands) => unknown>
> = {
  station: (c) => c.station(STORY_STATION, { title: "The harbour" }),
  text: (c) => c.text("free-shortText", "North gate"),
  block: (c) => c.block("free-longText", "title", "The tower"),
  view: (c) => c.view("free-longText", "lectern"),
  pictureTag: (c) => c.pictureTag("free-picture", false),
  model: (c) => c.model("free-model", { kind: "view", view: "toy" }),
  scene: (c) =>
    c.scene({
      kind: "extent",
      ref: { kind: "block", id: "free-model" },
      value: 3,
    }),
};
const NAMES = Object.keys(WRITES) as (keyof ArEditCommands)[];

// Why: a size typed on the sheet is given without a look at the ground: the
// item could shrink until all of it is under it, unseen by every visitor. The
// fingers see the ground, which must not move from where it is.
it.each([
  [undefined, 0.2],
  [true, 0.4],
] as const)(
  "makes an item in the ground smaller (the ground stays: %s)",
  (groundStays, groundM) => {
    const { store, commands, object } = harness();
    const item = object("free-picture");
    store.dispatch(
      tourDocumentActions.edited({
        object: {
          ...item,
          widthM: 2,
          groundM: 0.4,
        } as unknown as TourObject,
        what: "sink",
      }),
    );
    const ref = { kind: "block", id: "free-picture" } as const;
    const stays = groundStays === undefined ? {} : { groundStays };
    commands.scene({ kind: "extent", ref, value: 1, ...stays });
    expect(object("free-picture")).toMatchObject({ widthM: 1, groundM });
  },
);

describe("a written edit", () => {
  // Why: one undo must take back the whole edit, a replay applies each
  // logged edit once, and "Saved" is what tells the creator to walk on.
  for (const name of NAMES) {
    it(`${name}: is one step, said as saving and then as saved, and logged once`, async () => {
      const h = harness();
      const before = h.tour.revision();
      const out = WRITES[name](h.commands);
      expect(out).toBe("written");
      expect(h.tour.revision()).toBe(before + 1);
      expect(h.reports.map((r) => r.kind)).toEqual(["saving"]);
      await settled();
      expect(h.reports.map((r) => r.kind)).toEqual(["saving", "saved"]);
      expect(h.reports[1]!.text).toMatch(
        /^Saved .+ - it goes into the zip when you save the tour\.$/,
      );
      expect(h.logged.map((a) => a.type)).toEqual([
        name === "station"
          ? "tourAuthoring/stationEdited"
          : "tourAuthoring/objectEdited",
      ]);
      expect(h.logged[0]!.payload).toMatchObject({
        arVisitIndex: 3,
        surface: "ar",
      });
      expect(h.changes()).toBe(1);
    });
  }

  it("logs the item as it was and as it is, and a station's edit alone", () => {
    // Why: a replay of the recording applies what the log holds.
    const h = harness();
    const before = h.object("free-longText");
    h.commands.block("free-longText", "title", "The tower");
    expect(h.logged[0]!.payload).toMatchObject({
      before,
      after: h.object("free-longText"),
    });
    h.commands.station(STORY_STATION, { foundRadiusM: 40 });
    expect(h.logged[1]!.payload).toMatchObject({
      stationId: STORY_STATION,
      edit: { foundRadiusM: 40 },
    });
  });

  it("a text of a story's block is its station's edit, and logged as one", () => {
    // Why: a story's block is no item of its own, so a replay could not find
    // it by an item's action.
    const h = harness();
    expect(h.commands.block("story-shortText", "caption", "Good day")).toBe(
      "written",
    );
    expect(h.logged.map((a) => a.type)).toEqual([
      "tourAuthoring/stationEdited",
    ]);
  });

  it("a model's view stands against its first and last note", () => {
    // Why: a tour opened on the phone was made before, so its model's view
    // is somebody's choice, never the default the desktop may switch.
    const h = harness();
    h.commands.model("free-model", { kind: "note-delete", index: 0 });
    h.commands.model("free-model", {
      kind: "note-add",
      at: { position: [0, 0, 0], normal: [0, 1, 0] },
    });
    expect(h.object("free-model").view).toBe("placed");
  });
});

describe("the Undo of an edit", () => {
  // Why: the sheet covers most of the scene, and a chip or a switch is hit
  // by accident. Each edit can be taken back, by the name the desktop's Undo
  // gives it.
  it("is offered for every edit", () => {
    const targets = NAMES.map((name) => {
      const offers: UndoOffer[] = [];
      WRITES[name](harness({ offers }).commands);
      return [name, ...offers.map((o) => o.target)];
    });
    expect(targets).toEqual([
      ["station", 'the change of "The town gate"'],
      ["text", 'the text of "North gate"'],
      ["block", 'the title of "The tower"'],
      ["view", 'the view of "The wall"'],
      ["pictureTag", "the tag of a photo"],
      ["model", 'the view of "The arch"'],
      ["scene", 'the size of "The arch"'],
    ]);
  });

  // Why: one offer takes back one edit. Swept over every item edit, the item
  // is again exactly what it was, and the log says so for a replay.
  it("puts back each edit whole", async () => {
    for (const name of NAMES.filter((n) => n !== "station")) {
      const offers: UndoOffer[] = [];
      const h = harness({ offers });
      const before = h.tour.objects().map((o) => o.object);
      WRITES[name](h.commands);
      await settled();
      await expect(offers[0]!.run(false)).resolves.toBe(true);
      expect(
        h.tour.objects().map((o) => o.object),
        name,
      ).toEqual(before);
      expect(h.reports.at(-1)!.text).toBe(`Undone: ${offers[0]!.target}.`);
      const { payload } = h.logged.at(-1)! as {
        payload: { after: TourObject };
      };
      expect(before, name).toContainEqual(payload.after);
    }
  });

  // Why: a replay applies what the log holds, so the way back has to name
  // each field the edit changed with what stood there, an absent one too.
  it.each([
    [{ title: "The harbour" }, { title: "The town gate" }],
    [{ title: null }, { title: "The town gate" }],
    [{ description: "By the water." }, { description: null }],
    [{ foundRadiusM: 40 }, { foundRadiusM: 25 }],
  ])("puts a station's %o back, and logs the way back", async (edit, back) => {
    const offers: UndoOffer[] = [];
    const h = harness({ offers });
    const before = h.tour.state().stations;
    expect(h.commands.station(STORY_STATION, edit)).toBe("written");
    await settled();
    expect(h.tour.state().stations).not.toEqual(before);
    await expect(offers[0]!.run(false)).resolves.toBe(true);
    expect(h.tour.state().stations).toEqual(before);
    expect(h.logged.map((a) => a.type)).toEqual([
      "tourAuthoring/stationEdited",
      "tourAuthoring/stationEdited",
    ]);
    expect(h.logged[1]!.payload).toMatchObject({
      stationId: STORY_STATION,
      edit: back,
      arVisitIndex: 3,
      surface: "ar",
    });
    expect(h.reports.at(-1)!.text).toBe(`Undone: ${offers[0]!.target}.`);
  });

  it("is not offered for a text of a station's story", () => {
    // Why this test matters: the log's way back holds the station's own
    // fields only, so this Undo would leave a replay with the edit.
    const offers: UndoOffer[] = [];
    harness({ offers }).commands.block(
      "story-shortText",
      "caption",
      "Good day",
    );
    expect(offers).toEqual([]);
  });

  it("is not offered for a size that is the item's already", () => {
    const offers: UndoOffer[] = [];
    const h = harness({ offers });
    WRITES.scene(h.commands);
    WRITES.scene(h.commands);
    expect(offers).toHaveLength(1);
  });

  for (const lands of [true, false]) {
    it(`puts the size back, logs the way back and says so (its backup ${lands ? "landed" : "failed"})`, async () => {
      const offers: UndoOffer[] = [];
      let ok = true;
      const h = harness({ offers, lands: () => Promise.resolve(ok) });
      // An edit before it, so that the size goes back to a record of the
      // draft, not to the tour's file.
      h.commands.model("free-model", { kind: "view", view: "toy" });
      const before = h.object("free-model");
      WRITES.scene(h.commands);
      await settled();
      const sized = h.object("free-model");
      ok = lands;
      await expect(offers.at(-1)!.run(false)).resolves.toBe(lands);
      expect(h.object("free-model")).toEqual(before);
      expect(h.logged.at(-1)).toMatchObject({
        type: "tourAuthoring/objectEdited",
        payload: { before: sized, after: before },
      });
      expect(h.changes()).toBe(3);
      expect(h.reports.slice(-2).map((r) => [r.kind, r.text])).toEqual([
        ["saving", 'Undoing the size of "The arch"…'],
        lands
          ? ["saved", 'Undone: the size of "The arch".']
          : [
              "not-backed-up",
              `Undone: the size of "The arch", but ${NOT_BACKED_UP}`,
            ],
      ]);
    });
  }

  // Why: the zip saved meanwhile has the size that was taken back. A creator
  // who reads only "Undone" would hand that zip out.
  for (const lands of [true, false]) {
    it(`says that the next Finish has to save it, once one wrote the size (its backup ${lands ? "landed" : "failed"})`, async () => {
      const offers: UndoOffer[] = [];
      let ok = true;
      const h = harness({ offers, lands: () => Promise.resolve(ok) });
      h.commands.model("free-model", { kind: "view", view: "toy" });
      WRITES.scene(h.commands);
      await settled();
      ok = lands;
      await offers.at(-1)!.run(true);
      expect(h.reports.at(-1)!.text).toBe(
        `Undone: the size of "The arch"${lands ? "." : `, but ${NOT_BACKED_UP}`} The next Finish saves this in the zip.`,
      );
    });
  }

  it("is refused in words while a Finish rebuilds the zip", async () => {
    const offers: UndoOffer[] = [];
    const h = harness({ offers });
    WRITES.scene(h.commands);
    await settled();
    h.tour.finishClaimed();
    const sized = h.object("free-model");
    expect(offers[0]!.run(false)).toBeNull();
    expect(h.reports.at(-1)).toMatchObject({
      kind: "refused",
      text: FINISH_RUNS_WAIT,
    });
    expect(h.object("free-model")).toEqual(sized);
  });
});

describe("an edit the draft did not take", () => {
  // Why: the phone holds the only copy until the zip is saved. An edit said
  // as saved though no backup took it is gone at the next reload.
  for (const name of NAMES) {
    it(`${name}: is said as changed but not backed up`, async () => {
      const h = harness({ lands: () => Promise.resolve(false) });
      WRITES[name](h.commands);
      await settled();
      expect(h.reports.at(-1)).toMatchObject({ kind: "not-backed-up" });
      expect(h.reports.at(-1)!.text).toMatch(/^Changed .+, but /);
      expect(h.reports.at(-1)!.text).toContain(NOT_BACKED_UP);
    });
  }

  it("nor is one of a photo whose picture is not kept, though its record landed", async () => {
    // Why: the draft's reader drops a photo's record that has no picture.
    const asked: string[] = [];
    const h = harness({
      pictureKept: (id) => {
        asked.push(id);
        return Promise.resolve(false);
      },
    });
    h.commands.block("free-picture", "caption", "At noon");
    await settled();
    expect(asked).toEqual(["free-picture"]);
    expect(h.reports.at(-1)).toMatchObject({ kind: "not-backed-up" });
  });

  it("a picture's answer that fails counts as not backed up", async () => {
    // Why: an answer lost to an error would leave the edit at "Saving" for
    // ever, or claim a backup nobody saw.
    const h = harness({ pictureKept: () => Promise.reject(new Error("no")) });
    h.commands.block("free-picture", "caption", "At noon");
    await settled();
    expect(h.reports.at(-1)).toMatchObject({ kind: "not-backed-up" });
  });
});

describe("an edit that writes nothing", () => {
  it("says so, and counts as written so the field takes the tour's text", () => {
    // Why: a value typed back is no mistake, so it needs no refusal, but it
    // must not become an undo step or a logged edit either.
    const h = harness();
    const before = h.tour.state();
    for (const out of [
      h.commands.text("free-shortText", "The gate"),
      h.commands.block("free-longText", "title", "The wall"),
      h.commands.view("free-longText", "reading"),
      h.commands.pictureTag("free-picture", true),
      h.commands.model("free-model", { kind: "view", view: "placed" }),
      h.commands.station(STORY_STATION, { title: "The town gate" }),
    ]) {
      expect(out).toBe("written");
    }
    expect(h.reports.map((r) => [r.kind, r.text])).toEqual(
      Array.from({ length: 6 }, () => ["unchanged", "Nothing changed."]),
    );
    expect(h.tour.state()).toBe(before);
    expect(h.logged).toEqual([]);
    expect(h.changes()).toBe(0);
  });

  it("is refused in the rule's words", () => {
    // Why: a refused text leaves the field as it was; without the reason the
    // creator cannot tell a slip from a broken field.
    const h = harness();
    const before = h.tour.state();
    expect(h.commands.block("free-longText", "title", "")).toBe("refused");
    expect(h.commands.text("gone", "x")).toBe("refused");
    expect(h.commands.station(STORY_STATION, { foundRadiusM: 1 })).toBe(
      "refused",
    );
    expect(h.reports.map((r) => [r.kind, r.text])).toEqual([
      ["refused", "A title cannot be empty."],
      ["refused", NOT_IN_TOUR],
      ["refused", STATION_REFUSALS.radius],
    ]);
    expect(h.tour.state()).toBe(before);
    expect(h.logged).toEqual([]);
  });

  for (const name of NAMES) {
    it(`${name}: is refused while a Finish rebuilds the zip`, () => {
      // Why: the rebuild has read the tour, so the edit would be in
      // neither the zip nor what the next Finish writes.
      const h = harness();
      h.tour.finishClaimed();
      const before = h.tour.state();
      const out = WRITES[name](h.commands);
      expect(out).toBe("refused");
      expect(h.reports.map((r) => [r.kind, r.text])).toEqual([
        ["refused", FINISH_RUNS_WAIT],
      ]);
      expect(h.tour.state()).toBe(before);
      expect(h.logged).toEqual([]);
      // The control: the Finish over, the same edit is taken.
      h.tour.finishReleased();
      expect(WRITES[name](h.commands)).toBe("written");
    });
  }
});

describe("an edit that would change where something stands", () => {
  // Why: in AR a pose is written through the visit's alignment and its
  // code (`ar-pose-write.ts`); a second way in would skip both, and the
  // item would jump at the settle.
  it("scene: takes an item's size only, any other edit is refused in words", () => {
    const h = harness();
    const before = h.tour.state();
    const block = { kind: "block", id: "free-model" } as const;
    const geo = { ...h.object("free-model").geo, lat: 48.6 };
    for (const edit of [
      { kind: "pose", ref: block, geo },
      { kind: "bend", ref: block, deg: 10 },
      { kind: "point", ref: block, at: [1, 0, 0] },
      { kind: "extent", ref: { kind: "station", id: STORY_STATION }, value: 9 },
      { kind: "extent", ref: { kind: "folder", id: "f" }, value: 2 },
      { kind: "extent", ref: { kind: "viewpoint", id: "x" }, value: 2 },
      { kind: "extent", ref: { kind: "storyEntry", id: "x" }, value: 2 },
    ] as Parameters<ArEditCommands["scene"]>[0][]) {
      expect(h.commands.scene(edit)).toBe("refused");
      expect(h.reports.at(-1)).toMatchObject({
        kind: "refused",
        text: "Only an item's size is set here.",
      });
    }
    expect(h.reports).toHaveLength(7);
    expect(h.tour.state()).toBe(before);
  });

  it("station: a story's entry is neither moved nor turned", () => {
    const h = harness();
    const before = h.tour.state();
    for (const edit of [
      {
        storyPose: {
          block: "story-shortText",
          pose: { position: [2, 0, 2], rotation: [0, 0, 0, 1] },
        },
      },
      { character: { block: "story-character", facingDeg: 90 } },
    ] as Parameters<ArEditCommands["station"]>[1][]) {
      expect(h.commands.station(STORY_STATION, edit)).toBe("refused");
      expect(h.reports.at(-1)).toMatchObject({
        kind: "refused",
        text: "A story's entry is not moved or turned here.",
      });
    }
    expect(h.tour.state()).toBe(before);
    // The control: the character's other fields are.
    expect(
      h.commands.station(STORY_STATION, {
        character: { block: "story-character", view: "bubble" },
      }),
    ).toBe("written");
  });
});

describe("an edit while the draft question is open", () => {
  // Why: an edit carries the whole item as its rule read it. One that waited
  // for the answer would write over what an earlier waiting change of the
  // same item made, so none waits: each is refused, with what to do first.
  const OPEN = {
    "the draft is still being read": {
      ask: () => undefined,
      text: `${DRAFT_BEING_READ} Try again in a moment.`,
    },
    "the draft is offered": {
      ask: (h: ReturnType<typeof harness>) => {
        offer(h);
      },
      text: DRAFT_DECIDE_BEFORE_EDIT,
    },
    "the draft is put off": {
      ask: (h: ReturnType<typeof harness>) => {
        h.store.dispatch(tourDraftActions.declined(offer(h)));
      },
      text: DRAFT_DECIDE_BEFORE_EDIT,
    },
    "the draft is being deleted": {
      ask: (h: ReturnType<typeof harness>) => {
        h.store.dispatch(tourDraftActions.deleteStarted(offer(h)));
      },
      text: `${DRAFT_DELETING} Try again in a moment.`,
    },
  };
  function offer(h: ReturnType<typeof harness>): { generation: number } {
    const { generation } = selectTourDraft(h.store.getState());
    h.store.dispatch(tourDraftActions.found({ generation, text: "Saved" }));
    return { generation };
  }

  for (const [when, { ask, text }] of Object.entries(OPEN)) {
    for (const name of NAMES) {
      it(`${name}: is refused in words while ${when}, and taken after the answer`, async () => {
        const h = harness();
        h.store.dispatch(tourDraftActions.readStarted());
        h.store.draftGate.hold(() => undefined);
        ask(h);
        const before = h.tour.state();
        expect(WRITES[name](h.commands)).toBe("refused");
        await settled();
        expect(h.reports.map((r) => [r.kind, r.text])).toEqual([
          ["refused", text],
        ]);
        // It does not wait either: the answer finds nothing to apply.
        expect(h.store.draftGate.release()).toBe(0);
        expect(h.tour.state()).toBe(before);
        expect(h.logged).toEqual([]);
        expect(h.changes()).toBe(0);
        expect(WRITES[name](h.commands)).toBe("written");
      });
    }
  }

  it("is refused before its rule: a value typed back is not 'Nothing changed'", () => {
    // Why: a change of the same item may be waiting, so what the tour holds
    // now is not what the creator last wrote.
    const h = harness();
    h.store.draftGate.hold(() => undefined);
    h.commands.text("free-shortText", "The gate");
    h.commands.text("gone", "x");
    expect(h.reports.map((r) => [r.kind, r.text])).toEqual(
      Array.from({ length: 2 }, () => [
        "refused",
        `${DRAFT_BEING_READ} Try again in a moment.`,
      ]),
    );
  });
});

describe("two edits at once", () => {
  it("each outcome names its own edit", async () => {
    // Why: the second edit is made while the first is still being saved;
    // the first one's end must not be taken for the second's.
    const ends: ((ok: boolean) => void)[] = [];
    const h = harness({
      lands: () =>
        new Promise((resolve) => {
          ends.push(resolve);
        }),
    });
    h.commands.block("free-longText", "title", "One");
    h.commands.block("free-longText", "title", "Two");
    ends[1]!(true);
    await settled();
    ends[0]!(false);
    await settled();
    expect(h.reports.map((r) => [r.kind, r.text.slice(0, 26)])).toEqual([
      ["saving", 'Saving the title of "One"…'],
      ["saving", 'Saving the title of "Two"…'],
      ["saved", 'Saved the title of "Two" -'],
      ["not-backed-up", 'Changed the title of "One"'],
    ]);
  });
});

describe("an edit that is gone when its backup ends", () => {
  // Why: a backup takes seconds on a slow phone. "Saved the title" said
  // after the creator took the title back, or deleted the item, tells of
  // work the tour no longer has, over the words of what they did last.
  const TITLE = (c: ArEditCommands) =>
    c.block("free-longText", "title", "The tower");
  const STATION = WRITES.station;
  type Harness = ReturnType<typeof slow>["h"];

  function slow() {
    const ends: ((ok: boolean) => void)[] = [];
    const h = harness({
      lands: () =>
        new Promise((resolve) => {
          ends.push(resolve);
        }),
    });
    return {
      h,
      land: async (ok: boolean) => {
        for (const end of ends.splice(0)) end(ok);
        await settled();
        for (const end of ends.splice(0)) end(ok);
        await settled();
      },
    };
  }
  const undo = (h: Harness) => {
    expect(h.tour.undo().kind).toBe("undone");
  };
  const remove = (h: Harness) => {
    expect(h.tour.remove("free-longText", "the delete")).not.toBeNull();
  };

  const GONE: Readonly<
    Record<string, { edit: typeof TITLE; then: (h: Harness) => void }>
  > = {
    "an item's edit, undone": { edit: TITLE, then: undo },
    "a station's edit, undone": {
      edit: (c) => STATION(c) as ReturnType<typeof TITLE>,
      then: undo,
    },
    "an edit undone, and another made in its place": {
      edit: TITLE,
      then: (h) => {
        undo(h);
        h.tour.edit(
          { ...h.object("free-shortText"), caption: "x" } as TourObject,
          "another",
        );
      },
    },
    "an edit undone with a later one": {
      edit: TITLE,
      then: (h) => {
        h.tour.remove("free-shortText", "another");
        undo(h);
        undo(h);
      },
    },
    "an edit whose item was deleted": { edit: TITLE, then: remove },
    "a station's edit whose station went with its only item": {
      edit: (c) =>
        c.station(stationIdOf("free-model"), {
          foundRadiusM: 40,
        }),
      then: (h) => {
        h.tour.remove("free-model", "the delete");
      },
    },
    "an edit of a tour that was closed": {
      edit: TITLE,
      then: (h) => {
        h.tour.close();
      },
    },
    "an edit of a tour opened again": {
      edit: TITLE,
      then: (h) => {
        h.tour.open(inspectorTour());
      },
    },
  };
  for (const [what, { edit, then }] of Object.entries(GONE)) {
    for (const ok of [true, false]) {
      it(`${what}: nothing is said when its backup ${ok ? "landed" : "failed"}`, async () => {
        const { h, land } = slow();
        edit(h.commands);
        then(h);
        await land(ok);
        expect(h.reports.map((r) => r.kind)).toEqual(["saving"]);
      });
    }
  }

  const STANDS: Readonly<Record<string, (h: Harness) => void>> = {
    "a later change was undone": (h) => {
      h.tour.remove("free-shortText", "another");
      undo(h);
    },
    "its item was deleted and came back": (h) => {
      remove(h);
      undo(h);
    },
    "another item was deleted": (h) => {
      h.tour.remove("free-shortText", "another");
    },
  };
  for (const [when, then] of Object.entries(STANDS)) {
    it(`is still said when ${when}`, async () => {
      const { h, land } = slow();
      TITLE(h.commands);
      then(h);
      await land(true);
      expect(h.reports.map((r) => r.kind)).toEqual(["saving", "saved"]);
    });
  }
});
