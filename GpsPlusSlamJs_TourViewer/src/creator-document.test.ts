/**
 * The phone's handle on the shared tour document (`creator-document.ts`).
 *
 * Why these tests matter: the phone's creator kept the tour in three
 * session fields of its own, and the desktop in the slice - two copies of
 * one tour that meant different things (D29, D30). The handle is now the
 * phone's ONLY copy: each test pins one promise the creator path relies on
 * that the slice alone does not give - work made before a tour opened
 * coming along, the side tables (pictures, AR placements) staying beside
 * the state, the draft's writes reported to the change that caused them,
 * and a stable identity for the readers that memoize on it.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type {
  TourObject,
  TourPicture,
  TourPin,
} from "gps-plus-slam-app-framework/ar/tour-manifest";

import {
  createCreatorDocument,
  type CreatorDocumentStore,
} from "./creator-document.js";
import { stationsAsFinished } from "./creator-stations.js";
import { manifestToWrite, tourDocumentActions } from "./tour-document.js";
import {
  parseSettingsRecord,
  settingsRecordText,
  type TourDocumentDraft,
  type TourSettingsRecord,
} from "./tour-document-draft.js";
import { createTourViewerStore } from "./tour-viewer-session.js";
import type { VisitPlacement } from "./visit-settle.js";
import { landWrite } from "./test-support/land-write.js";
import { tourOf, withCaption } from "./test-support/tour-of.js";
import {
  stationContent,
  stationBlocks,
} from "./test-support/station-content.js";

function pin(id: string, lat = 48.52): TourPin {
  return {
    id,
    kind: "shortText",
    view: "pin",
    caption: `pin ${id}`,
    createdAtIso: "2026-10-19T00:00:00.000Z",
    geo: { lat, lon: 9.05, alt: 340, headingDeg: 0 },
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
    createdAtIso: "2026-10-19T00:00:00.000Z",
    geo: { lat: 48.5201, lon: 9.05, alt: 340, rotation: [0, 0, 0, 1] },
  };
}

/** What an anchor keeps of a placement: a point of a visit, no facing. */
const anchorAt = ({ visit, local }: VisitPlacement, item: string) => ({
  visit,
  local,
  item,
});

const PLACEMENT = {
  visit: 1,
  facing: "room" as const,
  local: {
    position: [1, 0, 2] as [number, number, number],
    rotation: [0, 0, 0, 1] as [number, number, number, number],
  },
};

/** The store each test's document was made from, for a write landing
 *  in it (`landWrite`). */
const storeOfDoc = new WeakMap<object, CreatorDocumentStore>();

function fresh() {
  const store = createTourViewerStore();
  const doc = createCreatorDocument(store);
  storeOfDoc.set(doc, store);
  return doc;
}

/** A draft that records its calls and answers as told. */
function recordingDraft(answer: (call: string) => boolean = () => true) {
  const calls: string[] = [];
  const say = (call: string): Promise<boolean> => {
    calls.push(call);
    return Promise.resolve(answer(call));
  };
  const draft: TourDocumentDraft = {
    saveObject: (object, blob) =>
      say(`save ${object.id}${blob === undefined ? "" : " +picture"}`),
    saveDeletion: (id) => say(`delete ${id}`),
    forgetDeletion: (id) => say(`undelete ${id}`),
    forgetObject: (id) => say(`forget ${id}`).then(() => undefined),
    saveSettings: (settings) =>
      say(`settings ${JSON.stringify(settings.stations?.map((s) => s.id))}`),
  };
  return { draft, calls };
}

describe("the creator's document: no tour, and a tour opening", () => {
  it("has no manifest before a tour opens, and takes placements anyway", () => {
    // The document itself takes a placement with no tour open (the slice
    // takes edits only into an open document, and "no tour" is one); the
    // page locks placing then (`creator-placement.ts`).
    const doc = fresh();
    expect(doc.manifest()).toBeNull();
    expect(doc.place(pin("p"), {}, "a pin")).not.toBeNull();
    expect(doc.entries().map((e) => e.object.id)).toEqual(["p"]);
    expect(doc.manifest()).toBeNull();
  });

  it("keeps a tour without tour.json as no manifest until a write lands", () => {
    const doc = fresh();
    doc.open(null);
    doc.place(pin("p"), {}, "a pin");
    expect(doc.manifest()).toBeNull();
    expect(doc.entries()).toHaveLength(1);
  });

  it("drops everything of a tour at its close, side tables included", () => {
    const doc = fresh();
    doc.open(tourOf([pin("a")]));
    doc.place(
      photo("q"),
      { blob: new Blob(["q"]), placement: PLACEMENT },
      "a photo",
    );
    doc.remove("a", "the delete");
    doc.close();
    expect(doc.manifest()).toBeNull();
    expect(doc.entries()).toEqual([]);
    expect(doc.deleted()).toEqual([]);
    expect(doc.pictureOf("q")).toBeUndefined();
    // A tour opened next does not inherit the closed one's work.
    doc.open(tourOf([pin("b")]));
    expect(doc.objects().map((o) => o.object.id)).toEqual(["b"]);
  });
});

describe("the creator's document: identities the readers memoize on", () => {
  it("returns the same manifest and entries until the document changes", () => {
    const doc = fresh();
    doc.open(tourOf([pin("a")]));
    const m = doc.manifest();
    const e = doc.entries();
    expect(doc.manifest()).toBe(m);
    expect(doc.entries()).toBe(e);
    doc.place(pin("p"), {}, "a pin");
    expect(doc.entries()).not.toBe(e);
  });

  // Why: the manifest depends on the tombstones too - a cover whose photo
  // is deleted is none (`effectiveDetails`). Every reducer that changes
  // `deleted` today also replaces `placed`, so a memo keyed without
  // `deleted` looks right; no reducer can produce the state below, so the
  // memo is driven directly through a store that serves it. A later
  // reducer that touches only the tombstones would otherwise serve the
  // manifest with the deleted photo still its cover.
  it("gives a new manifest when only the tombstones change", () => {
    const real = createTourViewerStore();
    let served: ReturnType<typeof real.getState> | null = null;
    const doc = createCreatorDocument({
      getState: () => served ?? real.getState(),
      dispatch: (action) => real.dispatch(action),
      listenToDocument: real.listenToDocument,
    });
    doc.open(tourOf([photo("q"), pin("b")], { cover: "q" }));
    const before = doc.manifest();
    expect(before?.cover).toBe("q");
    const s = real.getState();
    served = { ...s, tourDocument: { ...s.tourDocument, deleted: ["q"] } };
    expect(served.tourDocument.placed).toBe(s.tourDocument.placed);
    const after = doc.manifest();
    expect(after).not.toBe(before);
    expect(after?.cover).toBeUndefined();
  });

  it("joins a picture kept later into the entries", () => {
    const doc = fresh();
    doc.open(tourOf([]));
    doc.place(photo("q"), {}, "a photo");
    const before = doc.entries();
    void doc.keepPicture("q", new Blob(["q"]));
    expect(doc.entries()).not.toBe(before);
    expect(doc.entries()[0]?.blob).toBeInstanceOf(Blob);
  });
});

describe("the creator's document: changes through the slice's guards", () => {
  it("refuses a placement of an id the tour carries", () => {
    const doc = fresh();
    doc.open(tourOf([pin("a")]));
    expect(doc.place(pin("a"), {}, "a pin")).toBeNull();
  });

  // Why: a move beyond its station's found radius re-runs the station
  // rule, so however far it goes the object stands in a station near it -
  // the format's 10 km bound between an item and its station cannot be
  // crossed by a move. A move of an id the document lacks is refused.
  it("refuses a move beyond its station's reach, and an unknown id, keeping nothing", () => {
    const doc = fresh();
    doc.open(tourOf([]));
    doc.place(pin("a"), { placement: PLACEMENT }, "a pin");
    const a = doc.objects()[0]!.object;
    // About 110 km north: far beyond the format's bound.
    expect(
      doc.move({ ...a, geo: { ...a.geo, lat: 49.5 } }, "far", {
        ...PLACEMENT,
        visit: 2,
      }),
    ).toBeNull();
    expect(doc.objects()[0]!.object).toEqual(a);
    // The AR placement of a refused move is not kept either: its settle
    // would put the object at the spot the document refused.
    expect(doc.entries()[0]?.placement).toEqual(PLACEMENT);
    expect(doc.move({ ...pin("nobody") }, "nobody")).toBeNull();
  });

  it("keeps an object's AR placement across an edit, replaces it on a move in AR", () => {
    const doc = fresh();
    doc.open(tourOf([]));
    doc.place(pin("p"), { placement: PLACEMENT }, "a pin");
    doc.edit({ ...pin("p"), caption: "New" }, "the text");
    expect(doc.entries()[0]?.placement).toEqual(PLACEMENT);
    const moved = { ...PLACEMENT, visit: 2 };
    doc.move({ ...pin("p"), caption: "New" }, "the move", moved);
    expect(doc.entries()[0]?.placement).toEqual(moved);
  });

  it("moves a station's frame with its items, and refuses an unknown one", () => {
    const doc = fresh();
    doc.open(tourOf([pin("a")]));
    const station = doc.state().stations[0]!;
    const geo = { ...station.geo, lat: station.geo.lat + 0.0001 };
    expect(doc.moveStation("nowhere", geo, "a move")).toBeNull();
    expect(doc.moveStation(station.id, geo, "a move")).not.toBeNull();
    expect(doc.manifest()?.stations[0]?.geo).toEqual(geo);
    expect(doc.objects()[0]?.object.geo.lat).toBeGreaterThan(48.52);
  });

  it("undoes a delete, and refuses while a write runs", () => {
    const doc = fresh();
    doc.open(tourOf([pin("a")]));
    doc.remove("a", "the delete");
    const store = storeOfDoc.get(doc)!;
    const { generation } = doc.state();
    store.dispatch(tourDocumentActions.saveStarted({ generation }));
    expect(doc.undo()).toEqual({ kind: "refused", reason: "saving" });
    store.dispatch(tourDocumentActions.saveEnded({ generation }));
    expect(doc.undo()).toMatchObject({ kind: "undone", what: "the delete" });
    expect(doc.objects().map((o) => o.object.id)).toEqual(["a"]);
    expect(doc.undo()).toEqual({ kind: "nothing" });
  });

  // Why: the phone's Finish keeps its status in the shared save status
  // through these four calls alone; the page reads it back through
  // finish-status.ts, so each must land in the field it names.
  it("holds the Finish's slot, progress, failure and waiting Done in the save status", () => {
    const doc = fresh();
    doc.open(tourOf([pin("a")]));
    doc.finishWaits(true);
    expect(doc.state().save.finishWaits).toBe(true);
    doc.finishWaits(false);
    doc.finishClaimed();
    doc.finishProgressed({ kind: "rebuilding", done: 1, total: 4 });
    expect(doc.state().save).toMatchObject({
      status: "saving",
      by: "explicit",
      progress: { kind: "rebuilding", done: 1, total: 4 },
      finishWaits: false,
    });
    doc.finishReleased("disk full");
    expect(doc.state().save).toMatchObject({
      status: "error",
      by: null,
      progress: null,
      error: "disk full",
    });
    doc.finishClaimed();
    expect(doc.state().save.error).toBeNull();
    doc.finishReleased();
    expect(doc.state().save).toMatchObject({ status: "idle", error: null });
  });

  it("refuses an undo that brings back a photo whose picture it lacks", () => {
    const doc = fresh();
    const tour = tourOf([photo("f")]);
    doc.open(tour);
    doc.remove("f", "the delete");
    const written = { ...tour, stations: [] };
    landWrite(storeOfDoc.get(doc)!, doc, {
      written,
      appliedDeletions: ["f"],
      stationsAtStart: doc.state().stations,
    });
    expect(doc.undo()).toEqual({ kind: "refused", reason: "picture-gone" });
    void doc.keepPicture("f", new Blob(["f"]));
    expect(doc.undo().kind).toBe("undone");
  });

  it("drops the AR placement of an entry a write took out", () => {
    const doc = fresh();
    doc.open(tourOf([]));
    doc.place(pin("p"), { placement: PLACEMENT }, "a pin");
    const written = manifestToWrite(doc.state())!;
    landWrite(storeOfDoc.get(doc)!, doc, {
      written,
      appliedDeletions: [],
      stationsAtStart: doc.state().stations,
    });
    expect(doc.entries()).toEqual([]);
    expect(doc.manifest()).not.toBeNull();
  });
});

describe("the creator's document: the AR anchors of the stations it starts", () => {
  // Why these tests matter: a station started in an AR visit is anchored
  // where its first item stood at the tap, through the tap's alignment;
  // the visit's settle then moves that item. Unless the settle can re-pose
  // the station too, its anchor drifts off the item it was started for.
  // The settle can only do that with the anchor's odometry pose in that
  // visit, which never enters the tour state: it is kept beside it, like
  // an object's AR placement.
  const ELSEWHERE = {
    visit: 2,
    facing: "room" as const,
    local: {
      position: [40, 0, 9] as [number, number, number],
      rotation: [0, 0, 0, 1] as [number, number, number, number],
    },
  };
  const stationOf = (doc: ReturnType<typeof fresh>, id: string) =>
    doc.objects().find((o) => o.object.id === id)!.object.station!;

  it("anchors a station a placement starts at that item's AR placement; a later item changes nothing", () => {
    const doc = fresh();
    doc.open(tourOf([]));
    doc.place(pin("p"), { placement: PLACEMENT }, "a pin");
    doc.place(pin("q"), { placement: ELSEWHERE }, "a pin");
    const station = stationOf(doc, "p");
    expect(stationOf(doc, "q")).toBe(station);
    expect([...doc.stationPlacements()]).toEqual([
      [station, anchorAt(PLACEMENT, "p")],
    ]);
  });

  it("anchors nothing for an item placed without an AR placement, nor a station the tour carries", () => {
    const doc = fresh();
    doc.open(tourOf([pin("a")]));
    // 1.1 km from "a": a station of its own, with no AR placement.
    doc.place(pin("p", 48.53), {}, "a pin");
    // Next to "a": the tour's station takes it.
    doc.place(pin("q"), { placement: PLACEMENT }, "a pin");
    expect(stationOf(doc, "q")).toBe(stationOf(doc, "a"));
    expect(doc.stationPlacements().size).toBe(0);
  });

  // Why: a move starts no station, so it must not touch one's anchor
  // either: only a placement anchors a station.
  it("keeps a station and its anchor through a move in AR and a settle", () => {
    const doc = fresh();
    doc.open(tourOf([]));
    doc.place(pin("p"), { placement: PLACEMENT }, "a pin");
    const first = stationOf(doc, "p");
    doc.move(pin("p", 48.53), "a move in AR", ELSEWHERE);
    doc.move(pin("p", 48.54), "the settle");
    expect(stationOf(doc, "p")).toBe(first);
    expect([...doc.stationPlacements()]).toEqual([
      [first, anchorAt(PLACEMENT, "p")],
    ]);
  });

  it("keeps an anchor through an undo and a redo of its station", () => {
    const store = createTourViewerStore();
    const doc = createCreatorDocument(store);
    doc.open(tourOf([]));
    doc.place(pin("p"), { placement: PLACEMENT }, "a pin");
    const station = stationOf(doc, "p");
    doc.undo();
    expect(doc.stationPlacements().size).toBe(0);
    store.dispatch(tourDocumentActions.redone());
    expect([...doc.stationPlacements()]).toEqual([
      [station, anchorAt(PLACEMENT, "p")],
    ]);
  });

  it("drops the anchors with the tour: a draft restored into it again brings none", () => {
    const doc = fresh();
    doc.open(tourOf([]));
    doc.place(pin("p"), { placement: PLACEMENT }, "a pin");
    const station = stationOf(doc, "p");
    const frame = doc.state().stations.find((f) => f.id === station)!;
    const object = doc.objects()[0]!.object;
    doc.close();
    doc.open(tourOf([]));
    doc.restore(
      {
        objects: [object],
        deleted: [],
        pictures: new Map(),
        createdStations: [frame],
      },
      "the draft",
    );
    expect(stationOf(doc, "p")).toBe(station);
    expect(doc.stationPlacements().size).toBe(0);
  });

  it("drops the anchor of a station a write carried, keeping one the write did not", () => {
    const doc = fresh();
    doc.open(tourOf([]));
    doc.place(pin("p"), { placement: PLACEMENT }, "a pin");
    const written = manifestToWrite(doc.state())!;
    const stationsAtStart = doc.state().stations;
    // Placed while the write ran: its station is not in the write.
    doc.place(pin("q", 48.53), { placement: ELSEWHERE }, "a pin");
    landWrite(storeOfDoc.get(doc)!, doc, {
      written,
      appliedDeletions: [],
      stationsAtStart,
    });
    expect([...doc.stationPlacements()]).toEqual([
      [stationOf(doc, "q"), anchorAt(ELSEWHERE, "q")],
    ]);
  });
});

describe("the creator's document: a settle's batch (plan M3b, Q-D)", () => {
  // Why these tests matter: a settle moves stations and objects, and each
  // move reads the document as the moves before it left it (the station
  // rule reads the frames as they stand). The batch must give it that
  // view while nothing reaches the store, take everything as ONE step at
  // its commit, and anchor a station a move started as a move outside a
  // batch does - or the settle's own anchors drift from their items.
  it("reads as its changes leave it, reaches the store only at its commit, as one step", () => {
    const doc = fresh();
    doc.open(tourOf([pin("a")]));
    const station = doc.state().stations[0]!;
    const geo = { ...station.geo, lat: station.geo.lat + 0.0001 };
    const revision = doc.revision();
    const batch = doc.settleBatch();
    expect(batch.moveStation("nowhere", geo)).toBe(false);
    expect(batch.move(pin("nobody"))).toBe(false);
    expect(batch.moveStation(station.id, geo)).toBe(true);
    expect(batch.state().stations[0]?.geo).toEqual(geo);
    expect(batch.objects()[0]?.object.geo.lat).toBeGreaterThan(48.52);
    expect(doc.revision(), "nothing in the store yet").toBe(revision);
    expect(doc.objects()[0]?.object.geo.lat).toBe(48.52);
    const past = doc.state().past.length;
    expect(
      batch.commit({ levels: [], hand: null }, "the settle"),
    ).not.toBeNull();
    expect(doc.state().past.length).toBe(past + 1);
    expect(doc.state().stations[0]?.geo).toEqual(geo);
    expect(doc.objects()[0]?.object).toEqual(batch.objects()[0]?.object);
    expect(
      batch.commit({ levels: [], hand: null }, "again"),
      "a batch commits once",
    ).toBeNull();
    expect(doc.state().past.length).toBe(past + 1);
  });

  // Why: `kept` is only where an undo leads. The document after the settle,
  // which a Finish writes, must be the one a settle without it makes.
  it("ends the same with a kept state as without one, and an undo leads to that state", () => {
    const settled = (kept: boolean) => {
      const doc = fresh();
      doc.open(tourOf([pin("a")]));
      const geo = (metres: number) => ({
        ...doc.state().stations[0]!.geo,
        lat: 48.52 + metres / 111_320,
      });
      const id = doc.state().stations[0]!.id;
      const [batch, other] = [doc.settleBatch(), doc.settleBatch()];
      batch.moveStation(id, geo(7));
      batch.move(pin("a", 48.52003));
      other.moveStation(id, geo(3));
      other.move(pin("a", 48.52001));
      const code = (json: string) => ({ id: "aaaaaaaaaaa1", json });
      const refined = { id: "bbbbbbbbbbb2", json: "refined" };
      batch.commit(
        {
          levels: [code("improved"), refined],
          hand: null,
          ...(kept
            ? { kept: { changes: other.changes, codes: [refined] } }
            : {}),
        },
        "the settle",
      );
      return { doc, other };
    };
    const [plain, both] = [settled(false), settled(true)];
    const content = ({ doc }: typeof both) => {
      const { stations, placed, codes } = doc.state();
      return { stations, placed, codes };
    };
    expect(content(both)).toEqual(content(plain));
    expect(both.doc.state().past).toHaveLength(2);
    both.doc.undo();
    const { stations, codes } = both.doc.state();
    expect(stations).toEqual(both.other.state().stations);
    expect(both.doc.objects()[0]?.object).toEqual(
      both.other.objects()[0]?.object,
    );
    expect(codes.book.map((c) => [c.levelId, c.saved])).toEqual([
      ["aaaaaaaaaaa1", null],
      ["bbbbbbbbbbb2", "refined"],
    ]);
  });

  it("takes no step for a batch that moved nothing and saved no code", () => {
    const doc = fresh();
    doc.open(tourOf([pin("a")]));
    const revision = doc.revision();
    expect(
      doc.settleBatch().commit({ levels: [], hand: null }, "the settle"),
    ).toBeNull();
    expect(doc.revision()).toBe(revision);
  });

  it("anchors the station a move in it starts at the placement the item keeps", () => {
    const doc = fresh();
    doc.open(tourOf([]));
    doc.place(pin("p"), { placement: PLACEMENT }, "a pin");
    const batch = doc.settleBatch();
    batch.move(pin("p", 48.53));
    batch.commit({ levels: [], hand: null }, "the settle");
    const station = doc.objects().find((o) => o.object.id === "p")!.object
      .station!;
    expect([...doc.stationPlacements()]).toEqual([
      [station, anchorAt(PLACEMENT, "p")],
    ]);
  });
});

describe("the creator's document: the draft follows it", () => {
  it("writes each change from the listener, with the photo's picture", async () => {
    const doc = fresh();
    const { draft, calls } = recordingDraft();
    doc.follow(draft);
    doc.open(tourOf([pin("a")]));
    const placed = doc.place(photo("q"), { blob: new Blob(["q"]) }, "a photo");
    // Issued inside the dispatch: the change knows its writes at once (a
    // new object also forgets any tombstone of its id, `followDocument`).
    expect(calls).toEqual(["save q +picture", "undelete q"]);
    await expect(placed?.backedUp).resolves.toBe(true);
    await doc.remove("a", "the delete")?.backedUp;
    expect(calls).toEqual(["save q +picture", "undelete q", "delete a"]);
  });

  // Why: a hosted photo's bytes are read from the zip while the creator
  // moves it already. Its record went to the draft without them, and the
  // draft's reader drops such a record: the move was lost with a reload.
  it("saves a page's record again once its picture arrives, and says so; nothing for a photo that has none", async () => {
    const doc = fresh();
    const { draft, calls } = recordingDraft();
    doc.follow(draft);
    doc.open(tourOf([photo("q"), photo("still")]));
    const q = doc.objects().find((o) => o.object.id === "q")!.object;
    doc.move(
      { ...q, geo: { ...q.geo, alt: q.geo.alt + 1 } },
      "a move",
      PLACEMENT,
    );
    expect(calls).toEqual(["save q"]);
    const saved = doc.keepPicture("q", new Blob(["q"]));
    expect(calls).toEqual(["save q", "save q +picture"]);
    await expect(saved).resolves.toBe(true);
    // Not a record of this page: its picture is only kept.
    await expect(doc.keepPicture("still", new Blob(["s"]))).resolves.toBe(
      false,
    );
    expect(calls).toHaveLength(2);
    expect(doc.pictureOf("still")).toBeDefined();
  });

  it("says when the record of an arrived picture did not land", async () => {
    const doc = fresh();
    const { draft } = recordingDraft((call) => !call.endsWith("+picture"));
    doc.follow(draft);
    doc.open(tourOf([photo("q")]));
    const q = doc.objects()[0]!.object;
    doc.move({ ...q, geo: { ...q.geo, alt: q.geo.alt + 1 } }, "m", PLACEMENT);
    await expect(doc.keepPicture("q", new Blob(["q"]))).resolves.toBe(false);
  });

  // Why this test matters: the draft's codes record follows the
  // codes through the same listener, with the hand from the page's code
  // state - but a tour's close empties the book, and a write then would
  // wipe the closed tour's codes from its draft.
  it("writes the codes record when the codes change, with the hand, and nothing at a tour's close", () => {
    const store = createTourViewerStore();
    const doc = createCreatorDocument(store);
    const { draft, calls } = recordingDraft();
    doc.follow({
      ...draft,
      saveCodes: (codes) => {
        calls.push(`codes ${JSON.stringify(codes)}`);
        return Promise.resolve(true);
      },
    });
    doc.open(tourOf([]));
    const level = { id: "c", json: "c-1" };
    store.dispatch(tourDocumentActions.codeTaken({ level, measurement: null }));
    store.dispatch(tourDocumentActions.codesForgotten());
    expect(calls.filter((c) => c.startsWith("codes"))).toEqual([
      `codes ${JSON.stringify({ level, levels: [level] })}`,
    ]);
  });

  it("reports a write that did not land to the change that caused it", async () => {
    const doc = fresh();
    const { draft } = recordingDraft((call) => !call.startsWith("delete"));
    doc.follow(draft);
    doc.open(tourOf([pin("a"), pin("b", 48.5202)]));
    const a = doc.objects()[0]!.object;
    await expect(doc.edit(withCaption(a, "x"), "e")?.backedUp).resolves.toBe(
      true,
    );
    await expect(doc.remove("b", "the delete")?.backedUp).resolves.toBe(false);
  });

  it("writes the station poses when a frame moves (the settings record)", () => {
    const doc = fresh();
    const { draft, calls } = recordingDraft();
    doc.follow(draft);
    doc.open(tourOf([pin("a")]));
    const station = doc.state().stations[0]!;
    doc.moveStation(
      station.id,
      { ...station.geo, lat: station.geo.lat + 1e-4 },
      "m",
    );
    expect(calls).toContain(`settings ${JSON.stringify([station.id])}`);
  });

  it("writes nothing for an open, a close or a write landing", () => {
    const doc = fresh();
    const { draft, calls } = recordingDraft();
    doc.follow(draft);
    doc.open(tourOf([pin("a")]));
    doc.edit(withCaption(doc.objects()[0]!.object, "x"), "e");
    calls.length = 0;
    landWrite(storeOfDoc.get(doc)!, doc, {
      written: manifestToWrite(doc.state())!,
      appliedDeletions: [],
      stationsAtStart: doc.state().stations,
    });
    doc.close();
    expect(calls).toEqual([]);
  });
});

describe("the creator's document: the tour as opened", () => {
  // Why (the r880 milestone review LOW-5): the phone's draft compares its
  // records with the tour as HOSTED - the file opened, not what a Finish
  // wrote since nor this page's changes - and reads it from here rather
  // than keeping a copy of its own.
  it("is the file opened, through changes and a Finish; none without a tour", () => {
    const doc = fresh();
    expect(doc.opened()).toBeNull();
    const file = tourOf([pin("a")]);
    doc.open(file);
    doc.edit(withCaption(doc.objects()[0]!.object, "x"), "e");
    landWrite(storeOfDoc.get(doc)!, doc, {
      written: manifestToWrite(doc.state())!,
      appliedDeletions: [],
      stationsAtStart: doc.state().stations,
    });
    expect(doc.manifest()).not.toBe(file);
    expect(doc.opened()).toBe(file);
    doc.close();
    expect(doc.opened()).toBeNull();
  });
});

describe("the creator's document: the tour's name (plan W2, §23 #8)", () => {
  // Why these tests matter: the phone's name used to reach only its
  // Finish, unchecked - a name alone was never saved, and a name over the
  // format's 80 characters was written. It is a document change now,
  // checked by the desktop's own rule, and counted as work.
  it("renames the tour as a change of the document, and counts it as work", async () => {
    const doc = fresh();
    doc.open(tourOf([pin("a")], { title: "Old" }));
    expect(doc.tourChanged()).toBe(false);
    const renamed = doc.rename("  Castle walk ");
    expect(renamed.kind).toBe("renamed");
    const backedUp = renamed.kind === "renamed" ? await renamed.backedUp : null;
    expect(backedUp).toBe(true);
    expect(doc.manifest()?.title).toBe("Castle walk");
    expect(doc.tourChanged()).toBe(true);
  });

  it("removes the title for an emptied name, and says nothing changed for the same one", () => {
    const doc = fresh();
    doc.open(tourOf([pin("a")], { title: "Old" }));
    expect(doc.rename("Old").kind).toBe("unchanged");
    expect(doc.rename("   ").kind).toBe("renamed");
    expect(doc.manifest()?.title).toBeUndefined();
  });

  it("refuses a name over 80 characters, counted as a reader counts them", () => {
    // §23 #8: characters are code points, not UTF-16 units - 80 emoji are
    // 160 units and still a valid name.
    const doc = fresh();
    doc.open(tourOf([pin("a")]));
    const refused = doc.rename("x".repeat(81));
    expect(refused).toEqual({
      kind: "refused",
      reason: "The name is longer than 80 characters.",
    });
    expect(doc.manifest()?.title).toBeUndefined();
    expect(doc.rename("\u{1F3F0}".repeat(80)).kind).toBe("renamed");
  });

  it("keeps the tour's other details when it renames", () => {
    const doc = fresh();
    doc.open(
      tourOf([pin("a")], {
        title: "Old",
        description: "A walk around the castle.",
        contact: "https://example.org",
      }),
    );
    doc.rename("New");
    expect(doc.manifest()).toMatchObject({
      title: "New",
      description: "A walk around the castle.",
      contact: "https://example.org",
    });
  });

  it("counts a station moved with no items as work too", () => {
    const doc = fresh();
    doc.open(
      tourOf([], {
        stations: [
          {
            id: "empty",
            geo: { lat: 48.52, lon: 9.05, alt: 340, rotation: [0, 0, 0, 1] },
            activateRadiusM: 50,
            foundRadiusM: 25,
            hint: "arrow",
            ...stationContent([]),
          },
        ],
      }),
    );
    doc.moveStation(
      "empty",
      { lat: 48.5201, lon: 9.05, alt: 340, rotation: [0, 0, 0, 1] },
      "a station",
    );
    expect(doc.entries()).toEqual([]);
    expect(doc.tourChanged()).toBe(true);
  });
});

// Why (owner decision D8 of the editor round-2 plan, 2026-10-18): places
// closer than about 40 m cannot be separated by any automatic radius, so
// the phone's "New station here" makes the NEXT placed item start its own
// station even within the radius. The arm is a flag of the shared slice,
// not the page's module scope; the placement goes through the document's
// own path (an object naming a station the tour lacks), so the HUD, the
// draft, the undo and the Finish all see the same station. The document
// starts the station when its caller ASKS (`ownStation`): the caller takes
// the arm when the item is committed (a photo's shutter tap, not its
// encode's end), so the document never reads the arm itself.
describe("the creator's document: 'New station here' (D8)", () => {
  /** About 5 m north of `pin("a")`'s station anchor: within R (25 m). */
  const NEAR = 48.52 + 5 / 111_320;
  const OWN = { ownStation: true } as const;

  function opened() {
    const store = createTourViewerStore();
    const doc = createCreatorDocument(store);
    doc.open(tourOf([pin("a")]));
    return { doc, store };
  }

  it("is off until armed; arming and disarming are no edit of the tour", () => {
    const doc = fresh();
    const { draft, calls } = recordingDraft();
    doc.follow(draft);
    doc.open(tourOf([pin("a")]));
    expect(doc.newStationArmed()).toBe(false);
    const revision = doc.revision();
    doc.armNewStation(true);
    expect(doc.newStationArmed()).toBe(true);
    doc.armNewStation(false);
    expect(doc.newStationArmed()).toBe(false);
    expect(doc.revision()).toBe(revision);
    expect(calls).toEqual([]);
    expect(doc.undo()).toEqual({ kind: "nothing" });
  });

  it("without it, a pin 5 m from a station joins it (the rule D8 overrides)", () => {
    const { doc } = opened();
    expect(doc.place(pin("b", NEAR), {}, "a pin")?.ownStation).toBe(false);
    const stations = stationsAsFinished({ state: doc.state() });
    expect(stations.map((s) => s.itemIds)).toEqual([["a", "b"]]);
  });

  it("starts the placement's own station, anchored at it, within the radius", () => {
    const { doc } = opened();
    const change = doc.place(pin("b", NEAR), OWN, "a pin");
    expect(change?.ownStation).toBe(true);
    const stations = stationsAsFinished({ state: doc.state() });
    expect(stations.map((s) => s.itemIds)).toEqual([["a"], ["b"]]);
    expect(stations[1]).toMatchObject({
      started: true,
      anchor: { lat: NEAR, lon: 9.05, alt: 340 },
    });
    // What the Finish writes is what the HUD says.
    const written = manifestToWrite(doc.state());
    expect(
      written?.stations.map((s) => stationBlocks(s).map((i) => i.id)),
    ).toEqual([["a"], ["b"]]);
  });

  it("follows its caller, never the arm: the caller takes the arm when the item is committed", () => {
    // A photo armed at its shutter tap lands after the visit ended (and
    // its arm with it); a photo shot BEFORE the creator armed lands while
    // the arm waits for the next item. Both are decided by the caller.
    const { doc } = opened();
    doc.armNewStation(true);
    expect(doc.place(pin("b", NEAR), {}, "a pin")?.ownStation).toBe(false);
    expect(doc.newStationArmed()).toBe(true);
    doc.armNewStation(false);
    expect(doc.place(pin("c", NEAR), OWN, "a pin")?.ownStation).toBe(true);
    expect(doc.newStationArmed()).toBe(false);
    expect(
      stationsAsFinished({ state: doc.state() }).map((s) => s.itemIds),
    ).toEqual([["a", "b"], ["c"]]);
  });

  it("a placement after it follows the rule again", () => {
    const { doc } = opened();
    doc.place(pin("b", NEAR), OWN, "a pin");
    // 1 m past "b": nearer b's new station than a's, so it joins b's.
    const after = doc.place(pin("c", NEAR + 1 / 111_320), {}, "a pin");
    expect(after?.ownStation).toBe(false);
    const stations = stationsAsFinished({ state: doc.state() });
    expect(stations.map((s) => s.itemIds)).toEqual([["a"], ["b", "c"]]);
  });

  it("two such placements in a row start two stations, even 1 m apart", () => {
    const { doc } = opened();
    const first = doc.place(pin("b", NEAR), OWN, "a pin");
    const second = doc.place(pin("c", NEAR + 1 / 111_320), OWN, "a pin");
    expect(first?.object.station).toBeDefined();
    expect(second?.object.station).toBeDefined();
    expect(second?.object.station).not.toBe(first?.object.station);
    expect(
      stationsAsFinished({ state: doc.state() }).map((s) => s.itemIds),
    ).toEqual([["a"], ["b"], ["c"]]);
  });

  it("a refused placement starts nothing", () => {
    const { doc } = opened();
    // An id the tour carries: refused by the slice's guard.
    expect(doc.place(pin("a"), OWN, "a pin")).toBeNull();
    expect(stationsAsFinished({ state: doc.state() })).toHaveLength(1);
  });

  it("an undo removes the new station and a redo brings the same station back; neither re-arms", () => {
    const { doc, store } = opened();
    const placed = doc.place(pin("b", NEAR), OWN, "a pin");
    const own = placed?.object.station;
    expect(own).toBeDefined();
    expect(doc.undo()).toMatchObject({ kind: "undone", what: "a pin" });
    expect(
      stationsAsFinished({ state: doc.state() }).map((s) => s.itemIds),
    ).toEqual([["a"]]);
    expect(doc.newStationArmed()).toBe(false);
    store.dispatch(tourDocumentActions.redone());
    expect(doc.entries().find((e) => e.object.id === "b")?.object.station).toBe(
      own,
    );
    expect(
      stationsAsFinished({ state: doc.state() }).map((s) => s.itemIds),
    ).toEqual([["a"], ["b"]]);
    expect(manifestToWrite(doc.state())?.stations.map((s) => s.id)).toContain(
      own,
    );
    expect(doc.newStationArmed()).toBe(false);
  });

  it("writes the placement into the draft naming its own station, so a reload keeps it apart", () => {
    // Why: the station is the document's from the placement on, so the
    // draft keeps its whole frame (the settings record's created
    // stations) beside the object naming it. Without the frame a reload
    // would seat "b" by the rule - into a's station, 5 m away.
    const doc = fresh();
    const saved: TourObject[] = [];
    let settings: TourSettingsRecord | null = null;
    const { draft } = recordingDraft();
    doc.follow({
      ...draft,
      saveObject: (object) => {
        saved.push(object);
        return Promise.resolve(true);
      },
      saveSettings: (record) => {
        settings = record;
        return Promise.resolve(true);
      },
    });
    doc.open(tourOf([pin("a")]));
    doc.place(pin("b", NEAR), OWN, "a pin");
    const own = saved.find((o) => o.id === "b")?.station;
    expect(own).toBeDefined();
    expect(own).not.toBe(doc.state().stations[0]!.id);
    // The record as a later open reads it back from disk.
    const read = parseSettingsRecord(settingsRecordText(settings!));
    expect(read?.createdStations?.map((f) => f.id)).toEqual([own]);
    // A later page restoring those records starts the same separate
    // station, anchored where it stood.
    const reloaded = fresh();
    reloaded.open(tourOf([pin("a")]));
    reloaded.restore(
      {
        objects: saved,
        deleted: [],
        pictures: new Map(),
        createdStations: read?.createdStations ?? [],
      },
      "the draft",
    );
    expect(
      stationsAsFinished({ state: reloaded.state() }).map((s) => s.itemIds),
    ).toEqual([["a"], ["b"]]);
    expect(reloaded.state().stations[1]).toEqual(doc.state().stations[1]);
    // The control: the objects alone come back by the rule, into a's.
    const bare = fresh();
    bare.open(tourOf([pin("a")]));
    bare.restore(
      { objects: saved, deleted: [], pictures: new Map() },
      "the draft",
    );
    expect(
      stationsAsFinished({ state: bare.state() }).map((s) => s.itemIds),
    ).toEqual([["a", "b"]]);
  });

  it("is disarmed by a tour opening or closing", () => {
    const { doc } = opened();
    doc.armNewStation(true);
    doc.open(tourOf([pin("x")]));
    expect(doc.newStationArmed()).toBe(false);
    doc.armNewStation(true);
    doc.close();
    expect(doc.newStationArmed()).toBe(false);
  });
});

describe("a placement that waits for the draft question", () => {
  // Why: a photo's bytes and its AR placement are kept beside the document
  // from the tap on, before the placement waits for the draft question. A
  // waiting placement dropped (Restore, "Not now") never lands, so its
  // bytes would stay in memory for the rest of the tour with nothing
  // naming them; one that lands keeps them, its preview draws from them.
  function held() {
    const store = createTourViewerStore();
    const doc = createCreatorDocument(store);
    doc.open(tourOf([pin("a")]));
    store.draftGate.hold(() => undefined);
    const change = doc.place(
      photo("p"),
      {
        blob: new Blob(["jpg"]),
        placement: {
          visit: 1,
          facing: "room",
          local: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
        },
      },
      "a photo",
    );
    expect(change?.held).toBe(true);
    return { store, doc };
  }

  it("frees its photo's bytes and placement when it is dropped", async () => {
    const { store, doc } = held();
    store.draftGate.drop();
    await Promise.resolve();
    await Promise.resolve();
    expect(doc.pictureOf("p")).toBeUndefined();
    store.draftGate.release();
    expect(doc.entries()).toEqual([]);
  });

  it("keeps them when it lands", async () => {
    const { store, doc } = held();
    store.draftGate.release();
    await Promise.resolve();
    await Promise.resolve();
    expect(doc.pictureOf("p")).toBeDefined();
    expect(doc.entries()[0]?.placement?.visit).toBe(1);
  });
});

describe("a move in AR that waits for the draft question", () => {
  // Why: a move in AR replaces the object's AR placement beside the
  // document, and the settle re-poses the object from that placement. A
  // waiting move dropped (Restore, "Not now") never lands, so the
  // document keeps the old pose; a side table still holding the new
  // placement would make the next settle move the object to a spot the
  // document never took.
  const MOVED = {
    visit: 2,
    facing: "room" as const,
    local: {
      position: [5, 0, 5] as [number, number, number],
      rotation: [0, 0, 0, 1] as [number, number, number, number],
    },
  };

  function heldMove(placedWith: typeof PLACEMENT | undefined) {
    const store = createTourViewerStore();
    const doc = createCreatorDocument(store);
    doc.open(tourOf([]));
    doc.place(
      pin("a"),
      placedWith === undefined ? {} : { placement: placedWith },
      "a pin",
    );
    const a = doc.objects()[0]!.object;
    store.draftGate.hold(() => undefined);
    const change = doc.move(moved(a, 1), "the move", MOVED);
    expect(change?.held).toBe(true);
    return { store, doc };
  }

  async function settled(): Promise<void> {
    for (let i = 0; i < 4; i += 1) await Promise.resolve();
  }

  it("puts the replaced placement back when it is dropped", async () => {
    const { store, doc } = heldMove(PLACEMENT);
    store.draftGate.drop();
    await settled();
    expect(doc.entries()[0]?.placement).toEqual(PLACEMENT);
  });

  it("leaves an object placed without one with none when it is dropped", async () => {
    const { store, doc } = heldMove(undefined);
    store.draftGate.drop();
    await settled();
    expect(doc.entries()[0]?.placement).toBeUndefined();
  });

  it("keeps the new placement when it lands", async () => {
    const { store, doc } = heldMove(PLACEMENT);
    store.draftGate.release();
    await settled();
    expect(doc.entries()[0]?.placement).toEqual(MOVED);
  });

  // Why: the second of two waiting moves replaced a placement that itself
  // never landed. Putting that one back leaves the object at a spot the
  // document never took, and the next settle moves it there.
  it("puts back the last placement that landed when two moves of one object are dropped", async () => {
    const { store, doc } = heldMove(PLACEMENT);
    const a = doc.objects()[0]!.object;
    expect(doc.move(a, "the second move", at(7))?.held).toBe(true);
    // Read before the drop: the entries are joined again only when the
    // side tables say they changed.
    expect(doc.entries()[0]?.placement).toEqual(at(7));
    store.draftGate.drop();
    await settled();
    expect(doc.entries()[0]?.placement).toEqual(PLACEMENT);
  });

  it("undoes two moves that waited and landed one by one, each to the placement it replaced", async () => {
    const { store, doc } = heldMove(PLACEMENT);
    const a = doc.objects()[0]!.object;
    const second = doc.move(moved(a, 2), "the second move", at(7))!;
    store.draftGate.release();
    await settled();
    expect(doc.isLastStep(second)).toBe(true);
    expect(doc.entries()[0]?.placement).toEqual(at(7));
    expect(doc.undo().kind).toBe("undone");
    expect(doc.entries()[0]?.placement).toEqual(MOVED);
    expect(doc.isLastStep(second)).toBe(false);
    expect(doc.undo().kind).toBe("undone");
    expect(doc.entries()[0]?.placement).toEqual(PLACEMENT);
  });
});

/** A placement of visit 1 told apart by its north. */
const at = (north: number): VisitPlacement => ({
  visit: 1,
  facing: "geo",
  local: { position: [north, 0, 0], rotation: [0, 0, 0, 1] },
});
/** `object`, `n` hundred-thousandths of a degree north. */
const moved = (object: TourObject, n: number): TourObject => ({
  ...object,
  geo: { ...object.geo, lat: 48.52 + n / 100_000 },
});

describe("a late settle after a change", () => {
  // Why: a change's outcome is said while it is the creator's last one. A
  // settle that comes late is a step of the tour, but nothing they did, and
  // an undo offered then would take back that settle, not their change.
  it("is no change of the creator's, though the last step", () => {
    const doc = fresh();
    const tour = tourOf([pin("a"), pin("b")]);
    doc.open(tour);
    const settleTo = (n: number) =>
      doc.settleLate(() => {
        const batch = doc.settleBatch();
        batch.move(moved(pin("a"), n));
        batch.commit({ levels: [], hand: null }, "the settle");
      });
    const first = doc.edit({ ...pin("a"), caption: "First" }, "a text")!;
    settleTo(1);
    const gone = doc.remove("b", "the delete")!;
    expect(doc.isLastChange(first)).toBe(false);
    // One that moves nothing is no step.
    doc.settleLate(() => undefined);
    expect(doc.isLastStep(gone)).toBe(true);
    settleTo(2);
    settleTo(3);
    expect(doc.isLastStep(gone)).toBe(false);
    expect(doc.isLastChange(gone)).toBe(true);
    expect(doc.isLastChange(first)).toBe(false);

    const later = doc.edit({ ...pin("a"), caption: "Later" }, "a text")!;
    expect(doc.isLastChange(gone)).toBe(false);
    settleTo(4);
    expect(doc.isLastChange(later)).toBe(true);
    doc.undo();
    expect(doc.isLastChange(later)).toBe(false);
    doc.open(tour);
    expect(doc.isLastChange(later)).toBe(false);
  });
});

describe("the undo of a move in AR", () => {
  // Why: the document's history holds the object's pose, and the settle
  // re-poses the object from its AR placement beside it. An undo that puts
  // back only the pose is taken back by the next settle, which moves the
  // object to where the creator undid the move from.
  it("puts back the placement the move replaced, and none for an object without one", () => {
    for (const replaced of [PLACEMENT, undefined]) {
      const doc = fresh();
      doc.open(tourOf([]));
      doc.place(
        pin("a"),
        replaced === undefined ? {} : { placement: replaced },
        "a pin",
      );
      const a = doc.objects()[0]!.object;
      const change = doc.move(moved(a, 1), "the move", at(5))!;
      expect(doc.isLastStep(change)).toBe(true);
      expect(doc.entries()[0]?.placement).toEqual(at(5));
      expect(doc.undo().kind).toBe("undone");
      expect(doc.entries()[0]?.placement).toEqual(replaced);
      expect(doc.isLastStep(change)).toBe(false);
    }
  });

  // Why: a turn in a code's frame takes a placement away. Kept, the settle
  // would turn the item by it once more; lost for good, an Undo would bring
  // the item back without the turn it had in the room.
  it("takes the placement away on null, and an undo brings it back", () => {
    const doc = fresh();
    doc.open(tourOf([]));
    doc.place(pin("a"), { placement: PLACEMENT }, "a pin");
    doc.move(moved(doc.objects()[0]!.object, 1), "the turn", null);
    expect(doc.entries()[0]?.placement).toBeUndefined();
    expect(doc.undo().kind).toBe("undone");
    expect(doc.entries()[0]?.placement).toEqual(PLACEMENT);
  });

  // Why: the step an undo took back and the next step share a place in the
  // history, so what the first replaced must not come back with the second.
  it("follows the history through any order of moves, texts and undos", () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom("move", "text", "undo"), { maxLength: 25 }),
        (steps) => {
          const doc = fresh();
          doc.open(tourOf([]));
          doc.place(pin("a"), { placement: at(0) }, "a pin");
          const past: VisitPlacement[] = [];
          let now = at(0);
          for (const [i, step] of steps.entries()) {
            const { object } = doc.objects()[0]!;
            if (step === "undo") {
              const back = past.pop();
              if (back === undefined) continue;
              now = back;
              doc.undo();
            } else {
              past.push(now);
              if (step === "move") {
                now = at(i + 1);
                doc.move(moved(object, i + 1), "the move", now);
              } else {
                doc.edit(withCaption(object, `text ${String(i)}`), "a text");
              }
            }
            expect(doc.entries()[0]?.placement).toEqual(now);
          }
        },
      ),
    );
  });
});

describe("an edit of a station", () => {
  // Why: a station's name, radius and texts are the station's, not an
  // item's, so `edit` cannot carry them; without its own way in, the AR
  // page would dispatch past this handle, and nothing would report whether
  // the draft took the change.
  function gate() {
    const store = createTourViewerStore();
    const doc = createCreatorDocument(store);
    doc.open(tourOf([pin("a")]));
    const [station] = doc.manifest()!.stations;
    return { store, doc, id: station!.id };
  }
  const titleOf = (doc: ReturnType<typeof createCreatorDocument>) =>
    doc.manifest()?.stations[0]?.title;

  it("is one step, which one undo takes back whole", () => {
    const { doc, id } = gate();
    const before = doc.revision();
    const change = doc.editStation(
      id,
      { title: "The gate", foundRadiusM: 40 },
      "the change of a station",
    );
    expect(change).not.toBeNull();
    expect(doc.revision()).toBe(before + 1);
    expect(titleOf(doc)).toBe("The gate");
    expect(doc.undo()).toMatchObject({
      kind: "undone",
      what: "the change of a station",
    });
    expect(titleOf(doc)).toBeUndefined();
    expect(doc.manifest()?.stations[0]?.foundRadiusM).toBe(25);
  });

  it("is refused, nothing changed, for an unknown station, a name over the cap and no change", () => {
    const { doc, id } = gate();
    const before = doc.state();
    expect(doc.editStation("gone", { title: "x" }, "w")).toBeNull();
    expect(doc.editStation(id, { title: "x".repeat(81) }, "w")).toBeNull();
    expect(doc.editStation(id, { foundRadiusM: 25 }, "w")).toBeNull();
    expect(doc.state()).toBe(before);
    // The control: the longest name the format takes is taken.
    expect(doc.editStation(id, { title: "x".repeat(80) }, "w")).not.toBeNull();
  });

  it("is null when the document drops it: a radius for a station a delete emptied", () => {
    // Why: a change handed back here would be said as saved, though the
    // tour holds nothing of it.
    const { doc, id } = gate();
    doc.remove("a", "the delete");
    const before = doc.state();
    expect(doc.editStation(id, { foundRadiusM: 40 }, "w")).toBeNull();
    expect(doc.state()).toBe(before);
  });

  it("goes to the draft, and says when the draft did not take it", async () => {
    for (const lands of [true, false]) {
      const { doc, id } = gate();
      const { draft, calls } = recordingDraft(() => lands);
      doc.follow(draft);
      const change = doc.editStation(id, { title: "The gate" }, "w");
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatch(/^settings /);
      await expect(change?.backedUp).resolves.toBe(lands);
    }
  });

  it("waits for the draft question, lands or is dropped with it, as an item's edit", async () => {
    for (const lands of [true, false]) {
      const { store, doc, id } = gate();
      store.draftGate.hold(() => undefined);
      // A refused one is refused at once: it never waits for the answer.
      expect(doc.editStation(id, { title: "x".repeat(81) }, "w")).toBeNull();
      const change = doc.editStation(id, { title: "The gate" }, "w");
      expect(change?.held).toBe(true);
      expect(titleOf(doc)).toBeUndefined();
      if (lands) store.draftGate.release();
      else store.draftGate.drop();
      await expect(change?.landed).resolves.toBe(lands);
      expect(titleOf(doc)).toBe(lands ? "The gate" : undefined);
    }
  });
});

describe("whether an edit still stands", () => {
  // Why: an edit's outcome is said when its backup ends, seconds later; by
  // then an undo may have taken it back, and only this handle knows which
  // step an undo took.
  const titled = (doc: ReturnType<typeof createCreatorDocument>, t: string) => {
    const change = doc.editStation(
      doc.manifest()!.stations[0]!.id,
      { title: t },
      "a name",
    );
    expect(change).not.toBeNull();
    return change!;
  };
  function open() {
    const store = createTourViewerStore();
    const doc = createCreatorDocument(store);
    doc.open(tourOf([pin("a")]));
    return { store, doc };
  }

  it("until its own step is undone, whatever comes after or is undone before", () => {
    const { doc } = open();
    const first = titled(doc, "One");
    const second = titled(doc, "Two");
    const item = doc.edit(withCaption(doc.objects()[0]!.object, "x"), "w")!;
    expect([first, second, item].map((c) => doc.stands(c))).toEqual([
      true,
      true,
      true,
    ]);
    expect(doc.isLastStep(item)).toBe(true);
    doc.undo();
    doc.undo();
    expect([first, second, item].map((c) => doc.stands(c))).toEqual([
      true,
      false,
      false,
    ]);
    // A new step at the same place of the history is not the undone one.
    const third = titled(doc, "Three");
    expect(doc.stands(second)).toBe(false);
    doc.undo();
    expect([first, third].map((c) => doc.stands(c))).toEqual([true, false]);
  });

  it("not in the next tour, nor while it waits for the draft question", () => {
    const { store, doc } = open();
    const change = titled(doc, "One");
    doc.open(tourOf([pin("a")]));
    expect(doc.stands(change)).toBe(false);
    store.draftGate.hold(() => undefined);
    expect(doc.stands(titled(doc, "Two"))).toBe(false);
  });
});
