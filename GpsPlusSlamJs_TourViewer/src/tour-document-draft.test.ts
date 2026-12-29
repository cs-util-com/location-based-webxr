/**
 * Why these tests matter: a page's draft is what brings a creator's work
 * back after a closed tab, and it now follows the tour document's STATE
 * rather than each gesture. These pin that the state-diff writes exactly
 * what the gestures' own writes did (`draft-actions.ts`): a tombstone for
 * a written object, a forgotten record for one only this page had, and on
 * an undo the record BEFORE its tombstone goes - so an undo cut short
 * leaves the object deleted, never half restored. A save is followed by what
 * its file changes for the draft alone, and nothing is written across an open.
 */

import { describe, expect, it } from "vitest";
import type {
  TourObject,
  TourPin,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import {
  followDocument,
  followSave,
  parseSettingsRecord,
  settingsRecord,
  settingsRecordText,
  type TourDocumentDraft,
} from "./tour-document-draft.js";
import {
  documentObjects,
  initialTourDocumentState,
  isDocumentEdit,
  manifestToWrite,
  selectTourDocument,
  storyItemIds,
  tourDocumentActions as act,
  tourDocumentReducer as reduce,
  type TourDocumentState,
} from "./tour-document.js";
import { tourOf } from "./test-support/tour-of.js";
import { createTourViewerStore } from "./tour-viewer-session.js";
import { stationContent, storyOf } from "./test-support/station-content.js";

function pin(id: string, label = `pin ${id}`): TourPin {
  return {
    id,
    kind: "shortText",
    view: "pin",
    caption: label,
    createdAtIso: "2026-10-18T00:00:00.000Z",
    geo: { lat: 48.52, lon: 9.05, alt: 400, rotation: [0, 0, 0, 1] },
  };
}

/** A draft that records the writes in the order they were issued. */
function recordingDraft(): { draft: TourDocumentDraft; calls: string[] } {
  const calls: string[] = [];
  const ok = (call: string) => {
    calls.push(call);
    return Promise.resolve(true);
  };
  return {
    calls,
    draft: {
      saveObject: (object, blob) =>
        ok(`saveObject ${object.id}${blob === undefined ? "" : " +picture"}`),
      saveDeletion: (id) => ok(`saveDeletion ${id}`),
      forgetDeletion: (id) => ok(`forgetDeletion ${id}`),
      forgetObject: (id) => {
        calls.push(`forgetObject ${id}`);
        return Promise.resolve();
      },
      saveSettings: (settings) =>
        ok(`saveSettings ${JSON.stringify(settings)}`),
    },
  };
}

const opened = reduce(
  initialTourDocumentState,
  act.opened({ manifest: tourOf([pin("a"), pin("b")]) }),
);

/** The writes the draft gets for the step from `before` by `actions`. */
function writesFor(
  before: TourDocumentState,
  ...actions: Parameters<typeof reduce>[1][]
): { after: TourDocumentState; calls: string[] } {
  const { draft, calls } = recordingDraft();
  let state = before;
  for (const action of actions) {
    const next = reduce(state, action);
    followDocument(draft, state, next, (id) =>
      id === "p" ? new Blob(["p"]) : undefined,
    );
    state = next;
  }
  return { after: state, calls };
}

/** `before` after a save, begun at `start`, that landed: what it wrote, and
 *  the writes the draft gets for the landing. */
function landed(
  start: TourDocumentState,
  before = start,
  draft = recordingDraft(),
): { after: TourDocumentState; calls: string[] } {
  const after = reduce(
    before,
    act.saved({
      generation: start.generation,
      written: manifestToWrite(start)!,
      appliedDeletions: start.deleted,
      stationsAtStart: start.stations,
    }),
  );
  followSave(draft.draft, before, after);
  return { after, calls: draft.calls };
}

describe("followSave", () => {
  it("writes nothing for a save whose file changes nothing for the draft, the saved entries' records left alone", () => {
    // Why: the landing takes the entries off the pending list. Read as
    // forgotten, the opened file would no longer be offered the work.
    const { after: edited } = writesFor(
      opened,
      act.edited({ object: pin("a", "new"), what: "e" }),
      act.deleted({ id: "b", what: "d" }),
    );
    const { after, calls } = landed(edited);
    expect(after.placed).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("notes a new item gone while the file holding it was built, after the settings", () => {
    // Why: no file had the item when it left, so its record was forgotten and
    // no deletion noted. The settings land first: they may have the item in a
    // story, and a tab closed between the two must not find it in neither
    // place.
    const title = (text: string | null) =>
      act.stationEdited({
        stationId: "st-b",
        edit: { title: text },
        what: "t",
      });
    const { after: start } = writesFor(
      opened,
      act.placed({ object: { ...pin("n"), station: "st-a" }, what: "p" }),
      title("B"),
    );
    const { after: before } = writesFor(
      start,
      title(null),
      act.deleted({ id: "n", what: "d" }),
    );
    expect(landed(start, before).calls.map((c) => c.split(" ")[0])).toEqual([
      "saveSettings",
      "saveDeletion",
    ]);
  });

  it("lets the note of an item moved into a story wait for the settings, and need them", () => {
    // Why: the settings are what has the item in the story. A note that the
    // free item is gone, on the disk before them or without them, leaves it in
    // neither place. The write here never ends: the note is issued all the same,
    // in its place before those of later steps.
    const { after: start } = writesFor(
      opened,
      act.storyAdded({ stationId: "st-a", id: "t", title: "T", what: "s" }),
      act.placed({ object: { ...pin("n"), station: "st-a" }, what: "p" }),
    );
    const { after: before } = writesFor(
      start,
      act.childMoved({
        id: "n",
        to: { place: "story", story: "t", index: 0 },
        what: "m",
      }),
    );
    const settings = new Promise<boolean>(() => undefined);
    const waits: unknown[] = [];
    const recording = recordingDraft();
    landed(start, before, {
      ...recording,
      draft: {
        ...recording.draft,
        saveSettings: () => settings,
        saveDeletion: (id, ...given) => {
          waits.push(id, ...given);
          return Promise.resolve(true);
        },
      },
    });
    expect(waits).toEqual(["n", settings, settings]);
    expect(waits[1]).toBe(settings);
    expect(waits[2]).toBe(settings);
  });

  it("writes the settings again when their last write did not land", () => {
    // Why: a save may be the last thing that happens before the tab closes.
    const draft = recordingDraft();
    const unsaved = { ...draft.draft, settingsUnsaved: () => true };
    const { calls } = landed(opened, opened, { ...draft, draft: unsaved });
    expect(calls.map((c) => c.split(" ")[0])).toEqual(["saveSettings"]);
  });

  it("writes nothing for a save of a tour opened before this one", () => {
    // Why: the draft is the open tour's; the late save is another's.
    const reopened = reduce(opened, act.opened({ manifest: tourOf([]) }));
    const draft = recordingDraft();
    const unsaved = { ...draft.draft, settingsUnsaved: () => true };
    const late = landed(opened, reopened, { ...draft, draft: unsaved });
    expect(late.calls).toEqual([]);
  });

  it("keeps the record of an item an undo brings back to its saved text, until the file is written in place", () => {
    // Why: a download leaves the opened file on disk, with the older text. Over
    // a file written in place nothing is left to offer.
    const edit = (text: string) =>
      act.edited({ object: pin("a", text), what: "e" });
    const { after: saved } = landed(reduce(opened, edit("saved")));
    const undone = (from: TourDocumentState) =>
      writesFor(from, edit("later"), act.undone()).calls;
    expect(undone(saved)).toEqual(["saveObject a", "saveObject a"]);
    const inPlace = reduce(
      reduce(
        reduce(opened, edit("saved")),
        act.saved({
          generation: opened.generation,
          written: saved.written!,
          appliedDeletions: [],
          stationsAtStart: opened.stations,
          inPlaceAt: 1,
        }),
      ),
      act.saveDelivered({ inPlace: true, name: "tour.zip" }),
    );
    expect(undone(inPlace)).toEqual(["saveObject a", "forgetObject a"]);
  });

  it("measures the draft against every file written since the open, until one is written in place", () => {
    // Why: each download stays with the creator. A story saved in the first and
    // deleted before the second must stay deleted over the first.
    const { after: told } = writesFor(
      opened,
      act.storyAdded({ stationId: "st-a", id: "t", title: "T", what: "s" }),
    );
    const { after: first } = landed(told);
    const gone = reduce(first, act.storyDeleted({ story: "t", what: "d" }));
    const { after: second } = landed(gone);
    const recorded = (state: TourDocumentState) =>
      settingsRecord(state).frames?.map((f) => f.id);
    expect(recorded(second)).toEqual(["st-a"]);
    const inPlace = reduce(
      second,
      act.saveDelivered({ inPlace: true, name: "tour.zip" }),
    );
    expect(recorded(inPlace)).toEqual([]);
  });
});

describe("followDocument", () => {
  it("an edit writes the record; the same content again writes nothing", () => {
    const edit = act.edited({ object: pin("a", "new"), what: "e" });
    const { after, calls } = writesFor(opened, edit, edit);
    expect(calls).toEqual(["saveObject a"]);
    expect(after.placed).toHaveLength(1);
  });

  it("a written object's delete is a tombstone; a new one's forgets its record", () => {
    const placed = writesFor(
      opened,
      act.placed({ object: pin("n"), what: "p" }),
      act.deleted({ id: "n", what: "d" }),
      act.deleted({ id: "a", what: "d" }),
    );
    // (An object the written file lacks also forgets any tombstone of its
    // id - for a new one a no-op; see the undo across a save below.)
    expect(placed.calls).toEqual([
      "saveObject n",
      "forgetDeletion n",
      "forgetObject n",
      "saveDeletion a",
    ]);
  });

  it("an undo of an edited object's delete writes the record before the tombstone goes", () => {
    const { after: edited } = writesFor(
      opened,
      act.edited({ object: pin("a", "new"), what: "e" }),
    );
    const { calls } = writesFor(
      edited,
      act.deleted({ id: "a", what: "d" }),
      act.undone(),
    );
    expect(calls).toEqual([
      "saveDeletion a",
      "saveObject a",
      "forgetDeletion a",
    ]);
  });

  it("an undo of a delete a save already wrote forgets its tombstone after the record", () => {
    // Why: the save takes the id out of the document's deletions but not
    // the draft's tombstone, so the undo that brings it back must forget
    // it - or a later restore deletes the object again.
    const { after: deleted } = writesFor(
      opened,
      act.deleted({ id: "a", what: "d" }),
    );
    // The save landing is not an edit: the draft does not follow it.
    expect(isDocumentEdit(act.saved({} as never))).toBe(false);
    const saved = reduce(
      deleted,
      act.saved({
        generation: deleted.generation,
        written: manifestToWrite(deleted)!,
        appliedDeletions: ["a"],
        stationsAtStart: deleted.stations,
      }),
    );
    expect(saved.deleted).toEqual([]);
    const { calls } = writesFor(saved, act.undone());
    // (The undo also brings back the station the save dropped with its
    // last item, so the settings record follows; not this test's point.)
    expect(calls.filter((c) => !c.startsWith("saveSettings"))).toEqual([
      "saveObject a",
      "forgetDeletion a",
    ]);
  });

  it("a redo of a delete a save already wrote writes its tombstone again", () => {
    // Why: a download leaves the draft
    // standing (no in-place write landed), and the file a reload opens is
    // the OPENED one, which still holds the object. Delete, save, undo,
    // redo used to forget the undo's record and leave no tombstone, so the
    // reload brought the deleted object back.
    const { after: deleted } = writesFor(
      opened,
      act.deleted({ id: "a", what: "d" }),
    );
    const saved = reduce(
      deleted,
      act.saved({
        generation: deleted.generation,
        written: manifestToWrite(deleted)!,
        appliedDeletions: ["a"],
        stationsAtStart: deleted.stations,
      }),
    );
    const { calls } = writesFor(saved, act.undone(), act.redone());
    expect(calls.filter((c) => !c.startsWith("saveSettings"))).toEqual([
      "saveObject a",
      "forgetDeletion a",
      "saveDeletion a",
    ]);
  });

  it("a new object the written file lacks forgets its record when it goes", () => {
    // The other side of the rule above: an object the opened file never
    // held has nothing for a reload to bring back, so no tombstone.
    const { calls } = writesFor(
      opened,
      act.placed({ object: pin("n"), what: "p" }),
      act.undone(),
    );
    expect(calls).toEqual([
      "saveObject n",
      "forgetDeletion n",
      "forgetObject n",
    ]);
  });

  it("a first edit of a written object writes its record only", () => {
    const { calls } = writesFor(
      opened,
      act.edited({ object: pin("b", "new"), what: "e" }),
    );
    expect(calls).toEqual(["saveObject b"]);
  });

  it("a photo's picture the page holds goes with its record", () => {
    const photo: TourObject = {
      id: "p",
      kind: "picture",
      view: "plane",
      image: "p",
      widthM: 1,
      imageAsset: {
        id: "p",
        path: "content/p.jpg",
        kind: "image",
        width: 4,
        height: 3,
      },
      createdAtIso: "2026-10-18T00:00:00.000Z",
      geo: { lat: 48.52, lon: 9.05, alt: 400, rotation: [0, 0, 0, 1] },
    };
    const { calls } = writesFor(
      opened,
      act.placed({ object: photo, what: "p" }),
    );
    expect(calls).toEqual(["saveObject p +picture", "forgetDeletion p"]);
  });

  it("the settings record follows the setting and, once set, the details", () => {
    const { calls } = writesFor(
      opened,
      act.settingsChanged({ needsNoGps: true, what: "s" }),
      act.detailsChanged({ details: { title: "T" }, what: "d" }),
      act.undone(),
    );
    expect(calls).toEqual([
      'saveSettings {"needsNoGps":true}',
      'saveSettings {"needsNoGps":true,"details":{"title":"T"}}',
      'saveSettings {"needsNoGps":true,"details":{}}',
    ]);
  });

  it("follows the edits only: a save landing or an open is not one, and nothing is written across an open", () => {
    expect(isDocumentEdit(act.edited({ object: pin("a"), what: "e" }))).toBe(
      true,
    );
    expect(isDocumentEdit(act.undone())).toBe(true);
    // A landed save takes entries off the pending list: read as an edit,
    // that would forget their records.
    expect(
      isDocumentEdit(
        act.saved({
          generation: 1,
          written: opened.written!,
          appliedDeletions: [],
          stationsAtStart: [],
        }),
      ),
    ).toBe(false);
    expect(isDocumentEdit(act.opened({ manifest: opened.written! }))).toBe(
      false,
    );
    const { after } = writesFor(
      opened,
      act.edited({ object: pin("a", "new"), what: "e" }),
    );
    const { draft, calls } = recordingDraft();
    followDocument(
      draft,
      after,
      reduce(after, act.opened({ manifest: tourOf([pin("z")]) })),
      () => undefined,
    );
    expect(calls).toEqual([]);
  });

  it("names the settings record's shape", () => {
    expect(settingsRecord(opened)).toEqual({ needsNoGps: false });
    expect(documentObjects(opened).map((o) => o.object.id)).toEqual(["a", "b"]);
  });
});

/**
 * Why these tests matter: an item in a story stands in the settings record, a
 * free one in its own. The order the draft writes the two in is what a tab
 * closed between them leaves on the disk: an item in neither is lost, one in
 * both is put right by the restore. What each page brings back is pinned by
 * `draft-shared-behaviour.test.ts`; here the order itself, for every kind of
 * step that has one.
 */
describe("followDocument, the order of an item's writes and the settings", () => {
  const stationOf = (at: number) => opened.stations[at]!.id;
  const tale = act.storyAdded({
    stationId: stationOf(0),
    id: "tale",
    title: "The tale",
    what: "s",
  });
  const into = (id: string) =>
    act.childMoved({
      id,
      to: { place: "story", story: "tale", index: 0 },
      what: "in",
    });
  const free = (id: string) =>
    act.childMoved({ id, to: { place: "free" }, what: "out" });
  /** The writes' names, a settings record's text left out. */
  const order = (before: TourDocumentState, action: Action) =>
    writesFor(before, action).calls.map((c) => c.replace(/ \{.*/, ""));
  type Action = Parameters<typeof reduce>[1];
  const after = (...actions: Action[]) => actions.reduce(reduce, opened);

  it("an item that enters a story: the settings before its free copy goes, by hand and by an undo", () => {
    expect(order(after(tale), into("a"))).toEqual([
      "saveSettings",
      "saveDeletion a",
    ]);
    expect(order(after(tale, into("a"), free("a")), act.undone())).toEqual([
      "saveSettings",
      "saveDeletion a",
    ]);
  });

  it("an item that leaves a story: its record before the settings, by hand and by an undo", () => {
    expect(order(after(tale, into("a")), free("a")).at(-1)).toBe(
      "saveSettings",
    );
    expect(order(after(tale, into("a")), act.undone())).toEqual([
      "forgetObject a",
      "forgetDeletion a",
      "saveSettings",
    ]);
  });

  it("a station an undo brings back: its pose before its item", () => {
    const station = opened.stations[0]!;
    const moved = act.stationMoved({
      stationId: station.id,
      geo: { ...station.geo, lat: station.geo.lat + 0.001 },
      what: "m",
    });
    expect(
      order(after(moved, act.deleted({ id: "a", what: "d" })), act.undone())[0],
    ).toBe("saveSettings");
  });

  it("a new item at a new station: the item first, which a restore can seat without its station", () => {
    const far = { ...pin("far"), geo: { ...pin("far").geo, lat: 48.53 } };
    const calls = order(
      opened,
      act.placed({ object: far, what: "p", newStationId: "made" }),
    );
    expect(calls[0]).toBe("saveObject far");
    expect(calls.at(-1)).toBe("saveSettings");
  });

  it("one step of both kinds: what leaves a story, the settings, then what comes with its station", () => {
    // The undo of a restore that moved a pin into a story and deleted the
    // last pin of another station.
    const restored = reduce(
      after(tale),
      act.restored({
        ...settingsRecord(after(tale, into("a"))),
        objects: [],
        deleted: ["b"],
        what: "r",
      }),
    );
    expect(storyItemIds(restored), "the restore put a in").toContain("a");
    expect(order(restored, act.undone())).toEqual([
      "forgetObject a",
      "forgetDeletion a",
      "saveSettings",
      "forgetObject b",
      "forgetDeletion b",
    ]);
  });

  // Why: a disk that refused a deletion keeps the record from before it (the
  // note's station had moved). An undo that brings the note back as the file
  // has it must take that record away with the tombstone, or the next open
  // puts the note at the place the creator undid.
  it("a note that comes back as the file has it loses its record and its tombstone", () => {
    expect(
      order(after(act.deleted({ id: "a", what: "d" })), act.undone()).filter(
        (c) => c !== "saveSettings",
      ),
    ).toEqual(["forgetObject a", "forgetDeletion a"]);
  });
});

describe("the Tour Viewer store and the document", () => {
  // The store every page builds holds the document, and its listener runs
  // after the reducer with both states at hand - what a page's draft needs
  // to follow it; nothing of it reaches the phone's recording.
  it("mounts the document and lets a page follow its edits", () => {
    const store = createTourViewerStore();
    expect(selectTourDocument(store.getState())).toEqual(
      initialTourDocumentState,
    );
    const { draft, calls } = recordingDraft();
    const stop = store.listenToDocument({
      predicate: isDocumentEdit,
      effect: (_action, api) => {
        followDocument(
          draft,
          selectTourDocument(api.getOriginalState()),
          selectTourDocument(api.getState()),
          () => undefined,
        );
      },
    });
    store.dispatch(act.opened({ manifest: tourOf([pin("a")]) }));
    store.dispatch(act.edited({ object: pin("a", "new"), what: "e" }));
    expect(calls).toEqual(["saveObject a"]);
    stop();
    store.dispatch(act.deleted({ id: "a", what: "d" }));
    expect(calls).toEqual(["saveObject a"]);
  });
});

/**
 * Why (the r875 milestone review #1): the settings record is what brings
 * a moved station back after a reload, so a frame's move must write it -
 * with every station's pose - and a record that never saw a move carries
 * no opinion about the stations.
 */
describe("followDocument, the station poses (review #1)", () => {
  it("a station move writes the settings record with every station's pose; before any, it carries none", () => {
    expect(settingsRecord(opened)).toEqual({ needsNoGps: false });
    const station = opened.stations[0]!;
    const geo = { ...station.geo, lat: station.geo.lat + 0.0001 };
    const { after, calls } = writesFor(
      opened,
      act.stationMoved({ stationId: station.id, geo, what: "s" }),
    );
    expect(settingsRecord(after)).toEqual({
      needsNoGps: false,
      stations: after.stations.map(({ id, geo: pose }) => ({ id, geo: pose })),
    });
    expect(settingsRecord(after).stations?.[0]?.geo).toEqual(geo);
    expect(calls.filter((c) => c.startsWith("saveSettings"))).toHaveLength(1);
  });
});

/**
 * Why: a station move and its undo each write the settings record (the
 * draft follows every pose change).
 * The poses a draft holds are never merged into a record any more: every
 * edit waits while a draft is undecided (`draft-edit-gate.test.ts`).
 */
describe("the station moves, followed by the settings record", () => {
  it("a station move and its undo each write the record", () => {
    let writes = 0;
    const draft: TourDocumentDraft = {
      ...recordingDraft().draft,
      saveSettings: () => {
        writes += 1;
        return Promise.resolve(true);
      },
    };
    const station = opened.stations[0]!;
    const geo = { ...station.geo, lat: station.geo.lat + 0.0001 };
    let state = opened;
    for (const action of [
      act.stationMoved({ stationId: station.id, geo, what: "s" }),
      act.undone(),
    ]) {
      const next = reduce(state, action);
      followDocument(draft, state, next, () => undefined);
      state = next;
    }
    expect(writes).toBe(2);
  });
});

/**
 * Why: a station the station rule started is the document's from that
 * moment, and the objects' records only name it. The settings record keeps
 * its whole frame, so a reload brings the station back where it stood -
 * and a record whose frames do not read loses only them (the objects that
 * named them are seated by the rule), never the setting beside them.
 */
describe("followDocument, the stations this page created", () => {
  const far: TourObject = {
    ...pin("far"),
    geo: { lat: 48.53, lon: 9.05, alt: 400, rotation: [0, 0, 0, 1] },
  };

  it("a placement that starts a station writes its whole frame; one that joins a station writes none", () => {
    const joined = writesFor(
      opened,
      act.placed({ object: pin("near"), what: "p", newStationId: "unused" }),
    );
    expect(settingsRecord(joined.after)).toEqual({ needsNoGps: false });
    expect(joined.calls.filter((c) => c.startsWith("saveSettings"))).toEqual(
      [],
    );
    const started = writesFor(
      opened,
      act.placed({ object: far, what: "p", newStationId: "made" }),
    );
    const record = settingsRecord(started.after);
    expect(record.createdStations).toEqual([
      started.after.stations.find((f) => f.id === "made"),
    ]);
    expect(
      started.calls.filter((c) => c.startsWith("saveSettings")),
    ).toHaveLength(1);
    // Read back from disk as the frame it was.
    expect(parseSettingsRecord(settingsRecordText(record))).toEqual(record);
  });

  // Why: the created frames were read as one list, so one broken frame
  // (a hand-edited record, a frame of a newer build) lost every station
  // this browser made, and the objects in them were seated anew.
  it("a broken created frame among good ones costs only itself; a repeated id keeps the first", () => {
    const started = writesFor(
      opened,
      act.placed({ object: far, what: "p", newStationId: "made" }),
    );
    const frame = settingsRecord(started.after).createdStations![0]!;
    const other = { ...frame, id: "made2" };
    const record = {
      needsNoGps: false,
      createdStations: [
        frame,
        { ...frame, id: "broken", foundRadiusM: -1 },
        other,
        { ...frame, id: "made", title: "A second made" },
      ],
    };
    expect(parseSettingsRecord(settingsRecordText(record))).toEqual({
      needsNoGps: false,
      createdStations: [frame, other],
    });
  });

  // Why: a frame stored by an older build may name a sibling - its `next`,
  // a quiz answer sending the visitor on. Such names are not part of a
  // station any more, so they neither cost the frame nor survive the
  // read: a frame naming a sibling that does not read comes back, and
  // carries neither name into the written tour.json.
  it("a frame naming a created sibling that does not read is kept, read without the name", () => {
    const started = writesFor(
      opened,
      act.placed({ object: far, what: "p", newStationId: "made" }),
    );
    const frame = settingsRecord(started.after).createdStations![0]!;
    // B's latitude is stored as a string: B does not read.
    const b = { ...frame, id: "b", geo: { ...frame.geo, lat: "48.53" } };
    const quiz = {
      kind: "quiz",
      question: "Which way?",
      points: 1,
      answer: { type: "number", value: 1, tolerance: 0 },
    } as const;
    // A's quiz sends a right answer to B.
    const routed = { id: "q", ...quiz, route: { correct: "b" } };
    const a = {
      ...frame,
      id: "a",
      ...stationContent([storyOf("a-story", [routed])]),
    };
    // C goes on to B.
    const c = { ...frame, id: "c", next: "b" };
    const parsed = parseSettingsRecord(
      JSON.stringify({ needsNoGps: false, createdStations: [frame, a, b, c] }),
    );
    expect(parsed).toEqual({
      needsNoGps: false,
      createdStations: [
        frame,
        {
          ...frame,
          id: "a",
          ...stationContent([storyOf("a-story", [{ id: "q", ...quiz }])]),
        },
        { ...frame, id: "c" },
      ],
    });
  });

  // Why: `children` is required, so a frame an older format wrote is
  // dropped. Read as a station with no children, it would empty a station
  // when the record is restored.
  it("drops a frame of the older shape, never reading it as empty", () => {
    const started = writesFor(
      opened,
      act.placed({ object: far, what: "p", newStationId: "made" }),
    );
    const record = settingsRecord(started.after);
    const { children: _children, ...frame } = record.createdStations![0]!;
    expect(
      parseSettingsRecord(
        JSON.stringify({
          ...record,
          createdStations: [{ ...frame, blocks: [], steps: [] }],
        }),
      ),
    ).toEqual({ needsNoGps: false });
  });

  it("a record whose created frames do not read keeps the rest", () => {
    const started = writesFor(
      opened,
      act.placed({ object: far, what: "p", newStationId: "made" }),
    );
    const record = settingsRecord(started.after);
    const broken = {
      ...record,
      createdStations: [{ ...record.createdStations![0]!, foundRadiusM: -1 }],
    };
    expect(parseSettingsRecord(JSON.stringify(broken))).toEqual({
      needsNoGps: false,
    });
    expect(
      parseSettingsRecord(
        JSON.stringify({ ...record, createdStations: "not a list" }),
      ),
    ).toEqual({ needsNoGps: false });
  });
});

describe("parseSettingsRecord says what it could not read", () => {
  // Why these tests matter: a frame that does not read is dropped and a
  // record that does not read is lost whole. Silent, the author only finds
  // a station missing later; both pages tell the author from this report.
  const heard = (text: string | undefined): string[] => {
    const lost: string[] = [];
    parseSettingsRecord(text, undefined, (what) => {
      lost.push(what);
    });
    return lost;
  };

  it("reports nothing for no record, and nothing for a record that reads", () => {
    expect(heard(undefined)).toEqual([]);
    expect(heard(JSON.stringify({ needsNoGps: false }))).toEqual([]);
  });

  it("reports a record that does not read, once", () => {
    expect(heard("{not json")).toEqual(["record"]);
    expect(heard(JSON.stringify({ needsNoGps: "yes" }))).toEqual(["record"]);
    expect(heard("null")).toEqual(["record"]);
  });

  it("reports each frame that does not read, and a frame list that is none", () => {
    expect(
      heard(
        JSON.stringify({
          needsNoGps: false,
          frames: [{ id: "bad", foundRadiusM: -1 }, 7],
          createdStations: "not a list",
        }),
      ),
    ).toEqual(["frame", "frame", "frame"]);
  });
});

describe("followDocument, the codes record (plan M3b)", () => {
  // Why these tests matter: the draft's codes moved out of the phone's meta
  // into a record the document's listener writes. It must follow every
  // change of the codes the draft keeps - the code in hand and the codes
  // the hosted zip does not hold - and only those, and a page that keeps
  // no codes record (the desktop's) must get no codes write.
  const a1 = { id: "a", json: "a-1" };
  const a2 = { id: "a", json: "a-2" };
  const codesOpened = reduce(
    opened,
    act.codeTaken({ level: a1, measurement: null }),
  );

  function codeWrites(
    steps: readonly {
      action: Parameters<typeof reduce>[1];
      hand: { id: string; json: string } | null;
    }[],
    withCodes = true,
  ): string[] {
    const { draft, calls } = recordingDraft();
    const tracked: TourDocumentDraft = withCodes
      ? {
          ...draft,
          saveCodes: (codes) => {
            calls.push(`saveCodes ${JSON.stringify(codes)}`);
            return Promise.resolve(true);
          },
        }
      : draft;
    let state = codesOpened;
    let hand: { id: string; json: string } | null = a1;
    for (const step of steps) {
      const next = reduce(state, step.action);
      followDocument(tracked, state, next, () => undefined, {
        before: hand,
        after: step.hand,
      });
      state = next;
      hand = step.hand;
    }
    return calls.filter((c) => c.startsWith("saveCodes"));
  }

  it("writes the record when a code's text or the hand changes, and nothing for the same codes", () => {
    expect(
      codeWrites([
        { action: act.codeSaved({ level: a2, hand: a2 }), hand: a2 },
        { action: act.codeSaved({ level: a2, hand: a2 }), hand: a2 },
        { action: act.handReleased({ levelIds: ["a"] }), hand: null },
      ]),
    ).toEqual([
      `saveCodes ${JSON.stringify({ level: a2, levels: [a2] })}`,
      `saveCodes ${JSON.stringify({ level: null, levels: [a2] })}`,
    ]);
  });

  it("writes no codes for a draft that keeps none", () => {
    expect(
      codeWrites(
        [{ action: act.codeSaved({ level: a2, hand: a2 }), hand: a2 }],
        false,
      ),
    ).toEqual([]);
  });
});

describe("settingsRecordText", () => {
  // Why: a draft stores its station frames inside the settings record,
  // and the record's reader reads each frame as the tour format reads a
  // station - its story blocks and the steps that show them. A frame
  // stored in any other shape would be dropped on reload, and the
  // station's story with it.
  const frame = {
    id: "gate",
    geo: { lat: 47.5, lon: 8.7, alt: 400, headingDeg: 0 },
    activateRadiusM: 30,
    foundRadiusM: 10,
    hint: "arrow" as const,
    ...stationContent([
      storyOf("gate-story", [
        {
          id: "welcome",
          kind: "longText" as const,
          view: "card" as const,
          title: "Gate",
          body: "Welcome",
          pose: {
            position: [0, 0, 0] as [number, number, number],
            rotation: [0, 0, 0, 1] as [number, number, number, number],
          },
          advance: { mode: "tap" as const },
        },
      ]),
    ]),
  };

  it("stores a frame with its story blocks and steps, and reads it back as the frame it was", () => {
    const record = { needsNoGps: false, frames: [frame] };
    const text = settingsRecordText(record);
    expect(parseSettingsRecord(text)?.frames).toEqual([frame]);
  });

  it("changes nothing else: the same text as before for a record without frames", () => {
    const record = { needsNoGps: true, order: ["a", "b"] };
    expect(settingsRecordText(record)).toBe(JSON.stringify(record));
  });
});

/**
 * Why: the settings record is written only when the document changes it,
 * so a refused write of it stayed refused until the record changed again.
 * A placement that started a station lost that station with the refused
 * write; a second placement there left the record as it was, and the next
 * open found two objects naming a station no record holds. The next edit
 * of any kind writes the record again while the draft says its last write
 * did not land.
 */
describe("followDocument, a settings record whose write did not land", () => {
  const editA = act.edited({ object: pin("a", "new"), what: "e" });

  function settingsWrites(unsaved: boolean | undefined): string[] {
    const recording = recordingDraft();
    const draft: TourDocumentDraft = {
      ...recording.draft,
      ...(unsaved === undefined ? {} : { settingsUnsaved: () => unsaved }),
    };
    followDocument(draft, opened, reduce(opened, editA), () => undefined);
    return recording.calls.filter((c) => c.startsWith("saveSettings"));
  }

  it("is written again by the next edit, though the edit leaves it unchanged", () => {
    expect(settingsWrites(true)).toEqual([
      `saveSettings ${JSON.stringify(settingsRecord(reduce(opened, editA)))}`,
    ]);
  });

  it("is not written by an edit that leaves it unchanged once it landed", () => {
    expect(settingsWrites(false)).toEqual([]);
    expect(settingsWrites(undefined)).toEqual([]);
  });
});
