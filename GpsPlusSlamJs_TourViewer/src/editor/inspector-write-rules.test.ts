/**
 * The inspector's write rules on their own (`inspector-write-rules.ts`).
 *
 * Why these tests matter: two pages write by these rules, the desktop
 * editor and the AR creator page, and each reads the same answer: what to
 * write, what the undo calls it, or the sentence the creator reads. A rule
 * that answered wrongly would do so on both, where a test comparing the
 * two pages sees no difference.
 */
import type { TourObject } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { describe, expect, it } from "vitest";

import {
  inspectorTour,
  STORY_STATION,
} from "../test-support/inspector-tour.js";
import {
  documentObjects,
  manifestToWrite,
  tourDocumentActions,
  tourDocumentReducer,
  type TourDocumentState,
} from "../tour-document.js";
import {
  blockFieldWrite,
  blockViewWrite,
  createDefaultViews,
  extentWrite,
  modelWrite,
  NO_SUCH_STATION,
  NOT_IN_TOUR,
  pictureTagWrite,
  pinTextWrite,
  STATION_REFUSALS,
  stationPoseOf,
  stationWrite,
} from "./inspector-write-rules.js";

const state: TourDocumentState = tourDocumentReducer(
  undefined,
  tourDocumentActions.opened({ manifest: inspectorTour() }),
);

function objectOf(id: string): TourObject {
  const found = documentObjects(state).find((o) => o.object.id === id);
  if (found === undefined) throw new Error(`no ${id}`);
  return found.object;
}

const refusal = (reason: string) => ({ kind: "refused", reason });

describe("an edit of what is not there", () => {
  // Why: a card stays open while a restore or another page's save takes its
  // item away, or the tour is closed; the edit must end in words.
  const rules = {
    pinText: (s: TourDocumentState | null) => pinTextWrite(s, "gone", "x"),
    field: (s: TourDocumentState | null) =>
      blockFieldWrite(s, "gone", "title", "x"),
    view: (s: TourDocumentState | null) => blockViewWrite(s, "gone", "pin"),
    tag: (s: TourDocumentState | null) => pictureTagWrite(s, "gone", true),
    model: (s: TourDocumentState | null) =>
      modelWrite(s, "gone", { kind: "view", view: "toy" }, true),
    extent: (s: TourDocumentState | null) => extentWrite(s, "gone", 1),
  };
  for (const [name, rule] of Object.entries(rules)) {
    it(`${name}: is refused for an unknown id and for no open tour`, () => {
      expect(rule(state)).toEqual(refusal(NOT_IN_TOUR));
      expect(rule(null)).toEqual(refusal(NOT_IN_TOUR));
    });
  }

  it("station: names the station that is gone, and a tour that is not open", () => {
    expect(stationWrite(state, "gone", { title: "x" })).toEqual(
      refusal(NO_SUCH_STATION),
    );
    expect(stationWrite(null, STORY_STATION, { title: "x" })).toEqual(
      refusal(NOT_IN_TOUR),
    );
  });
});

describe("blockFieldWrite", () => {
  it("names the step by the field's label and the item", () => {
    // Why: the undo button reads this sentence; a field's own name
    // ("alt") would mean nothing to the creator.
    expect(
      blockFieldWrite(state, "free-longText", "title", "The tower"),
    ).toMatchObject({
      kind: "item",
      after: { title: "The tower" },
      what: 'the title of "The tower"',
    });
  });

  it("takes a free pin's caption the way of its text", () => {
    // Why: the caption is typed in the head and, by the same name, in the
    // fields; two undo sentences for one text would look like two edits.
    expect(
      blockFieldWrite(state, "free-shortText", "caption", "North gate"),
    ).toEqual(pinTextWrite(state, "free-shortText", "North gate"));
  });

  it("makes a story block's text an edit of its station", () => {
    // Why: a block a story shows is no free item; written as one it would
    // leave the story.
    expect(
      blockFieldWrite(state, "story-shortText", "caption", "Good day"),
    ).toEqual({
      kind: "station",
      stationId: STORY_STATION,
      edit: {
        storyText: {
          block: "story-shortText",
          field: "caption",
          value: "Good day",
        },
      },
      what: 'the caption of "Hello"',
    });
  });

  it("refuses a needed text emptied with the same words, free or in a story", () => {
    // Why: the two are written by different paths, and one rule must not
    // read as two.
    const words = refusal("A title cannot be empty.");
    expect(blockFieldWrite(state, "free-longText", "title", " ")).toEqual(
      words,
    );
    expect(blockFieldWrite(state, "story-longText", "title", " ")).toEqual(
      words,
    );
  });

  it("changes nothing for the text it has and for a field the block lacks", () => {
    // Why: a field left untouched is committed too; written, it would be an
    // undo step that undoes nothing.
    for (const [id, field, value] of [
      ["free-longText", "title", "The wall"],
      ["free-longText", "no-such-field", "x"],
      ["story-longText", "title", "The book"],
      ["story-longText", "no-such-field", "x"],
    ] as const) {
      expect(blockFieldWrite(state, id, field, value)).toEqual({
        kind: "unchanged",
      });
    }
  });
});

describe("blockViewWrite", () => {
  // Why: a pin's sign half in the ground becomes an arrow on it. Cut at the
  // sign's height, no visitor would see any of the arrow, nor why.
  it("takes an item out of the ground for a view that lies on it, and only then", () => {
    const pin = documentObjects(state).find(
      ({ object }) => object.kind === "shortText" && object.view === "pin",
    )!.object;
    const sunk = tourDocumentReducer(
      state,
      tourDocumentActions.edited({
        object: { ...pin, groundM: 0.3 },
        what: "sink",
      }),
    );
    for (const view of ["ground", "edgeHint"]) {
      const write = blockViewWrite(sunk, pin.id, view);
      if (write.kind !== "item") throw new Error(write.kind);
      expect(write.after).not.toHaveProperty("groundM");
      expect(write.after.geo.alt).toBeCloseTo(pin.geo.alt + 0.3, 6);
    }
    expect(blockViewWrite(sunk, pin.id, "sign")).toMatchObject({
      after: { view: "sign", groundM: 0.3, geo: { alt: pin.geo.alt } },
    });
  });

  // Why: a finger pushes a reading sign, 2.56 m high, down to its last tenth.
  // The stand is lower than that ground, so switched to it nothing at all would
  // be seen, by a visitor or, but faintly, by its author.
  it("raises an item in the ground until enough of a shorter view shows", () => {
    for (const [id, from, to, sunkM, leftM] of [
      ["free-longText", "reading", "lectern", 2.3, 1.602],
      ["free-shortText", "pin", "sign", 1.6, 0.891],
      // The controls: what shows enough stays where it is.
      ["free-longText", "reading", "lectern", 1.5, 1.5],
      ["free-longText", "lectern", "reading", 1.6, 1.6],
    ] as const) {
      const item = objectOf(id);
      const sunk = tourDocumentReducer(
        state,
        tourDocumentActions.edited({
          object: { ...item, view: from, groundM: sunkM } as typeof item,
          what: "sink",
        }),
      );
      const write = blockViewWrite(sunk, id, to);
      if (write.kind !== "item") throw new Error(write.kind);
      const { groundM } = write.after as { groundM?: number };
      const name = `${from} to ${to}, ${String(sunkM)} m`;
      expect(groundM, name).toBeCloseTo(leftM, 6);
      // The ground stays where it is.
      expect(write.after.geo.alt + groundM!, name).toBeCloseTo(
        item.geo.alt + sunkM,
        6,
      );
    }
  });

  it("gives a picture's first view from a viewpoint its viewpoint", () => {
    // Why: without one the view has nothing to line the picture up with,
    // and the creator would see no change after pressing the chip.
    const write = blockViewWrite(state, "free-picture", "thenNow");
    expect(write).toMatchObject({
      kind: "item",
      after: { view: "thenNow", viewpoint: { position: expect.any(Array) } },
    });
    // The control: a view that stands at its pose gets none.
    const plain = blockViewWrite(state, "free-picture", "framed");
    expect(plain).toMatchObject({ kind: "item", after: { view: "framed" } });
    expect(plain.kind === "item" && "viewpoint" in plain.after).toBe(false);
  });

  it("stands the first viewpoint in front of where the picture was moved to", () => {
    // Why: the picture moves and then gets the view, with no save between.
    // Taken from the file's pose, its viewpoint would look at an empty spot.
    const gate = inspectorTour().stations.find((x) => x.id === STORY_STATION);
    if (gate === undefined) throw new Error("no gate");
    const hang = (from: TourDocumentState, northM: number) =>
      tourDocumentReducer(
        from,
        tourDocumentActions.moved({
          object: {
            ...objectOf("free-picture"),
            geo: { ...gate.geo, lat: gate.geo.lat + northM / 111_200 },
          },
          joinStation: STORY_STATION,
          what: "",
        }),
      );
    // The gate's own picture, as a file read again has it.
    const saved = tourDocumentReducer(
      undefined,
      tourDocumentActions.opened({
        manifest: manifestToWrite(hang(state, 0))!,
      }),
    );
    const moved = hang(saved, 4);
    const at = (from: TourDocumentState): readonly number[] => {
      const write = blockViewWrite(from, "free-picture", "thenNow");
      if (write.kind !== "item" || write.after.kind !== "picture") {
        throw new Error("not written");
      }
      return write.after.viewpoint?.position ?? [];
    };
    const [x = 0, , z = 0] = at(saved);
    const [movedX = 0, , movedZ = 0] = at(moved);
    expect(Math.hypot(movedX - x, movedZ - z)).toBeCloseTo(4, 0);
  });

  it("keeps a viewpoint the picture already has", () => {
    // Why: the creator lined that viewpoint up by hand; a view tried out and
    // back must not cost it.
    const first = blockViewWrite(state, "free-picture", "thenNow");
    if (first.kind !== "item") throw new Error("not written");
    const viewpoint = {
      ...(first.after as { viewpoint: object }).viewpoint,
      distanceM: 12,
    };
    const held = tourDocumentReducer(
      state,
      tourDocumentActions.edited({
        object: { ...first.after, viewpoint } as TourObject,
        what: "",
      }),
    );
    expect(blockViewWrite(held, "free-picture", "sharpen")).toMatchObject({
      after: { view: "sharpen", viewpoint },
    });
  });

  it("refuses a view of another kind, a story's card and a model", () => {
    // Why: a view the kind lacks makes a tour the format's reader refuses.
    const notItsView = refusal("This block cannot be shown that way.");
    expect(blockViewWrite(state, "free-shortText", "plane")).toEqual(
      notItsView,
    );
    expect(blockViewWrite(state, "free-audio", "card")).toEqual(notItsView);
    expect(blockViewWrite(state, "free-model", "toy")).toEqual(
      refusal("A 3D model's view is set in its own fields."),
    );
  });

  it("changes nothing for the view in use", () => {
    // Why: choosing the view in use again must be no undo step.
    expect(blockViewWrite(state, "free-shortText", "pin")).toEqual({
      kind: "unchanged",
    });
  });
});

describe("pictureTagWrite", () => {
  it("writes only a hidden tag; a shown one is the field's absence", () => {
    // Why: a file of a picture whose tag was hidden and shown again must
    // equal one never touched, or the tour reads as changed.
    const hidden = pictureTagWrite(state, "free-picture", false);
    if (hidden.kind !== "item") throw new Error("not written");
    expect(hidden.after).toMatchObject({ showTag: false });
    const held = tourDocumentReducer(
      state,
      tourDocumentActions.edited({ object: hidden.after, what: "" }),
    );
    const shown = pictureTagWrite(held, "free-picture", true);
    expect(shown.kind === "item" && shown.after).toEqual(
      objectOf("free-picture"),
    );
    expect(pictureTagWrite(state, "free-picture", true)).toEqual({
      kind: "unchanged",
    });
  });

  it("is refused for what is no picture", () => {
    // Why: the tag is a field of pictures alone; on another kind the file
    // would carry a field its reader does not know.
    expect(pictureTagWrite(state, "free-video", false)).toEqual(
      refusal("Only a picture has a tag."),
    );
  });
});

describe("a model's view and its notes", () => {
  const bare = tourDocumentReducer(
    state,
    tourDocumentActions.edited({
      object: Object.fromEntries(
        Object.entries(objectOf("free-model")).filter(
          ([key]) => key !== "annotations",
        ),
      ) as unknown as TourObject,
      what: "",
    }),
  );
  const note = {
    kind: "note-add",
    at: { position: [0, 0, 0], normal: [0, 1, 0] },
  } as const;

  it("a first note switches the view only while the view is nobody's choice", () => {
    // Why: notes are drawn in one view only, so a model just placed must
    // show its first note; a view the creator chose must stand.
    expect(modelWrite(bare, "free-model", note, false)).toMatchObject({
      after: { view: "hotspots" },
    });
    expect(modelWrite(bare, "free-model", note, true)).toMatchObject({
      after: { view: "placed" },
      what: 'the new note of "The arch"',
    });
  });

  it("only a placed model, its view untouched, counts as nobody's choice", () => {
    // Why: a view the creator chose must not be switched behind their back.
    const views = createDefaultViews();
    expect(views.explicitView("free-model")).toBe(true);
    views.placed(objectOf("free-picture"));
    expect(views.explicitView("free-picture")).toBe(true);
    views.placed(objectOf("free-model"));
    expect(views.explicitView("free-model")).toBe(false);
    // A note is no choice of a view, and neither is a refused view.
    views.edited("free-model", note, { kind: "unchanged" });
    views.edited(
      "free-model",
      { kind: "view", view: "?" },
      { kind: "refused", reason: "" },
    );
    expect(views.explicitView("free-model")).toBe(false);
    // The chip already pressed is.
    views.edited(
      "free-model",
      { kind: "view", view: "placed" },
      { kind: "unchanged" },
    );
    expect(views.explicitView("free-model")).toBe(true);
  });

  it("is refused for what is no model", () => {
    // Why: notes and sections on another kind are fields its reader does not
    // know.
    expect(modelWrite(state, "free-picture", note, true)).toEqual(
      refusal("Only a 3D model has notes, sections and views."),
    );
  });
});

describe("extentWrite", () => {
  it("takes both bounds and refuses past them and what is no number", () => {
    // Why: the format's reader refuses a size out of its bounds, so one
    // let through here would make a file nobody can open.
    const words = refusal("Its width must be from 0.05 m to 50 m.");
    for (const value of [0.05, 50]) {
      expect(extentWrite(state, "free-picture", value)).toMatchObject({
        kind: "item",
        field: "widthM",
        value,
        after: { widthM: value },
      });
    }
    for (const value of [0.049, 50.001, Number.NaN, -1]) {
      expect(extentWrite(state, "free-picture", value)).toEqual(words);
    }
  });

  it("writes the field its view's placement row names", () => {
    // Why: the size is a width, a height or a radius by the view; written
    // into the wrong one, the item would keep its size and be said to change.
    expect(extentWrite(state, "free-model", 3)).toMatchObject({
      field: "sizeM",
      what: 'the size of "The arch"',
    });
    expect(extentWrite(state, "free-model", 1)).toEqual({ kind: "unchanged" });
    expect(extentWrite(state, "free-audio", 3)).toEqual(
      refusal("This item has no size to set."),
    );
  });
});

describe("stationWrite", () => {
  it("names the step after the station and refuses in the field's words", () => {
    // Why: several stations can be edited in a row, and the undo button has
    // only this name to tell them apart.
    expect(
      stationWrite(state, STORY_STATION, { foundRadiusM: 40 }),
    ).toMatchObject({
      kind: "station",
      stationId: STORY_STATION,
      what: 'the change of "The town gate"',
    });
    expect(stationWrite(state, STORY_STATION, { foundRadiusM: 1 })).toEqual(
      refusal(STATION_REFUSALS.radius),
    );
    expect(
      stationWrite(state, STORY_STATION, { title: "x".repeat(400) }),
    ).toEqual(refusal(STATION_REFUSALS.title));
    expect(
      stationWrite(state, STORY_STATION, { title: "The town gate" }),
    ).toEqual({ kind: "unchanged" });
  });
});

describe("stationPoseOf", () => {
  it("is the item's pose in its station, the anchor for one it lacks", () => {
    // Why: a viewpoint made from this pose is stored in the station's frame;
    // in another frame it would stand somewhere else after the save.
    const manifest = inspectorTour();
    const [station] = manifest.stations;
    const moved = {
      stations: [
        {
          ...station!,
          children: [
            {
              id: "p",
              kind: "shortText",
              view: "pin",
              caption: "P",
              pose: { position: [3, 1, 4], rotation: [0, 0, 0, 1] },
            },
          ],
        },
      ],
    } as unknown as typeof manifest;
    expect(stationPoseOf(moved, "p").position).toEqual([3, 1, 4]);
    expect(stationPoseOf(moved, "gone").position).toEqual([0, 0, 0]);
    expect(stationPoseOf(null, "p").position).toEqual([0, 0, 0]);
  });
});
