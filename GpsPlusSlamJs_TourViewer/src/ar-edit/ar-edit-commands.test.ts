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

import { DRAFT_EDIT_NOT_APPLIED } from "../draft-edit-gate.js";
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
import type { TourDocumentDraft } from "../tour-document-draft.js";
import {
  createTourViewerSession,
  createTourViewerStore,
} from "../tour-viewer-session.js";
import {
  createArEditCommands,
  type ArEditCommands,
  type ArEditReport,
} from "./ar-edit-commands.js";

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
}: {
  lands?: () => Promise<boolean>;
  pictureKept?: (id: string) => Promise<boolean>;
} = {}) {
  const store = createTourViewerStore();
  const ctx = createTourViewerSession(store);
  ctx.tourDocument.open(inspectorTour());
  ctx.tourDocument.follow(draftOf(lands));
  ctx.arSessionGeneration = 3;
  const reports: ArEditReport[] = [];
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
    changed: () => {
      changes += 1;
    },
    pictureKept,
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

describe("a written edit", () => {
  for (const name of NAMES) {
    it(`${name}: is one step, said as saving and then as saved, and logged once`, async () => {
      const h = harness();
      const before = h.tour.revision();
      const out = WRITES[name](h.commands);
      expect(out).toBe(name === "scene" ? true : "written");
      expect(h.tour.revision()).toBe(before + 1);
      expect(h.reports.map((r) => r.kind)).toEqual(["saving"]);
      await settled();
      expect(h.reports.map((r) => r.kind)).toEqual(["saving", "saved"]);
      expect(h.reports[0]!.write).toBe(h.reports[1]!.write);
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

describe("an edit the draft did not take", () => {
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
    const h = harness({ pictureKept: () => Promise.reject(new Error("no")) });
    h.commands.block("free-picture", "caption", "At noon");
    await settled();
    expect(h.reports.at(-1)).toMatchObject({ kind: "not-backed-up" });
  });
});

describe("an edit that writes nothing", () => {
  it("says so, and counts as written so the field takes the tour's text", () => {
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
      expect(out).toBe(name === "scene" ? false : "refused");
      expect(h.reports.map((r) => [r.kind, r.text])).toEqual([
        ["refused", FINISH_RUNS_WAIT],
      ]);
      expect(h.tour.state()).toBe(before);
      expect(h.logged).toEqual([]);
      // The control: the Finish over, the same edit is taken.
      h.tour.finishReleased();
      expect(WRITES[name](h.commands)).toBe(
        name === "scene" ? true : "written",
      );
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
      expect(h.commands.scene(edit)).toBe(false);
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

describe("an edit that waits for the draft question", () => {
  for (const name of ["block", "station"] as const) {
    it(`${name}: is logged and said as saved only once it landed`, async () => {
      const h = harness();
      h.store.draftGate.hold(() => undefined);
      expect(WRITES[name](h.commands)).toBe("written");
      await settled();
      expect(h.reports.map((r) => r.kind)).toEqual(["saving"]);
      expect(h.logged).toEqual([]);
      expect(h.changes()).toBe(0);
      h.store.draftGate.release();
      await settled();
      expect(h.reports.map((r) => r.kind)).toEqual(["saving", "saved"]);
      expect(h.logged).toHaveLength(1);
      expect(h.changes()).toBe(1);
    });

    it(`${name}: is said as not applied when it is dropped`, async () => {
      const h = harness();
      h.store.draftGate.hold(() => undefined);
      WRITES[name](h.commands);
      h.store.draftGate.drop();
      await settled();
      expect(h.reports.map((r) => [r.kind, r.text]).at(-1)).toEqual([
        "dropped",
        DRAFT_EDIT_NOT_APPLIED,
      ]);
      expect(h.logged).toEqual([]);
      expect(h.changes()).toBe(0);
    });
  }
});

describe("two edits at once", () => {
  it("each outcome names its own write", async () => {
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
    expect(h.reports.map((r) => [r.write, r.kind])).toEqual([
      [1, "saving"],
      [2, "saving"],
      [2, "saved"],
      [1, "not-backed-up"],
    ]);
  });
});
