/**
 * Why these tests matter (second testing session, F13, and its cold
 * review). The draft exists to stop a crash losing a creator's walk, and
 * every way it can go wrong makes things WORSE than having no draft at
 * all:
 *
 * - restoring an object the hosted zip already has makes
 *   `serializeTourManifest` throw on every future finish, permanently,
 *   with no escape inside the app;
 * - resetting the draft at each finish loses the batch that only lives in
 *   an in-memory Blob, and produces two downloads that each miss the
 *   other's content, silently;
 * - keying it by the normalised archive url would give one tour two
 *   identities between a dev host and a deployment.
 *
 * So the rules are pure functions with their own tests, and the OPFS
 * mechanics are somebody else's problem.
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  parseTourManifest,
  serializeTourManifest,
  type TourManifest,
  type TourObject,
  type TourPicture,
  type TourPin,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { tourObjects } from "gps-plus-slam-app-framework/ar/tour-station-pose";

import {
  applyObjectChanges,
  draftDeletionsNotYetHosted,
  draftHasUnhostedLevel,
  draftIsSpent,
  draftKeyForTour,
  draftLevels,
  draftObjectsNotYetHosted,
  draftObjectsPublished,
  draftObjectsSuperseded,
  hostedObjects,
  manifestAsRead,
  objectContentKey,
  restoredText,
  restoreOfferText,
  draftLeftOut,
  type AuthoringDraft,
  type DraftBase,
  DRAFT_BASE_MAX_KEYS,
  mergeBases,
  withBaseKey,
  withoutOlderAway,
  WRITTEN_AWAY,
} from "./authoring-draft.js";
import { finishedManifest } from "./finish-rebuild.js";
import { storyOf } from "./test-support/station-content.js";
import { asHosted, tourOf, withCaption } from "./test-support/tour-of.js";

function pin(id: string): TourPin {
  return {
    id,
    kind: "shortText",
    view: "pin",
    caption: id,
    createdAtIso: "2026-09-09T00:00:00.000Z",
    geo: { lat: 47.5, lon: 8.7, alt: 400, headingDeg: 0 },
  };
}

function draftOf(
  objects: readonly TourObject[],
  deleted: readonly string[] = [],
): AuthoringDraft {
  return {
    tourUrl: "https://h/t.zip",
    sizeM: 0.16,
    level: { id: "abc", json: "{}" },
    objects,
    deleted,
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
    createdAtIso: "2026-09-09T00:00:00.000Z",
    geo: { lat: 47.5, lon: 8.7, alt: 400, rotation: [0, 0, 0, 1] },
  };
}

/** A pin with the same id and a new text: an edit. */
function edited(object: TourObject, label: string): TourObject {
  return object.kind === "shortText" ? { ...object, caption: label } : object;
}

function manifestOf(objects: readonly TourObject[]): TourManifest {
  return tourOf([...objects]);
}

describe("draftObjectsNotYetHosted", () => {
  it("adds back only what the hosted zip does not already carry", () => {
    // The one rule the whole feature turns on. An object the zip already
    // has must never be re-appended: ids are unique in tour.json, so a
    // duplicate does not corrupt the file - it makes every finish THROW,
    // for as long as the draft is restored.
    const draft = draftOf([pin("a"), pin("b"), pin("c")]);
    const hosted = manifestOf([pin("a")]);
    expect(draftObjectsNotYetHosted(draft, hosted).map((o) => o.id)).toEqual([
      "b",
      "c",
    ]);
  });

  it("counts an EDIT of a hosted object as not yet hosted - content, not ids (plan §3.4)", () => {
    // Why this test matters: comparing ids made an edit to a hosted pin
    // look "already in the zip", so the restore dropped it and the spent
    // rule deleted the draft that held it - the edit was lost silently
    // (cold review #8).
    const hosted = manifestOf([pin("a"), pin("b")]);
    const draft = draftOf([edited(pin("a"), "the new text"), pin("b")]);
    expect(draftObjectsNotYetHosted(draft, hosted).map((o) => o.id)).toEqual([
      "a",
    ]);
    // ...and it is hosted once the zip carries THAT content.
    expect(
      draftObjectsNotYetHosted(
        draft,
        manifestOf([edited(pin("a"), "the new text"), pin("b")]),
      ),
    ).toEqual([]);
  });

  it("judges content regardless of the order the fields were written in", () => {
    // A record read back from disk and one minted in memory carry their
    // fields in different orders; the same pin must still be the same pin.
    const reordered = JSON.parse(
      JSON.stringify({
        caption: "a",
        geo: { headingDeg: 0, alt: 400, lon: 8.7, lat: 47.5 },
        createdAtIso: "2026-09-09T00:00:00.000Z",
        view: "pin",
        kind: "shortText",
        id: "a",
      }),
    ) as TourObject;
    expect(
      draftObjectsNotYetHosted(draftOf([pin("a")]), manifestOf([reordered])),
    ).toEqual([]);
  });

  it("adds everything when the tour has no manifest yet", () => {
    // An empty starter zip, or one whose tour.json has not loaded: the
    // safe reading is "the zip has nothing of mine".
    const draft = draftOf([pin("a"), pin("b")]);
    expect(draftObjectsNotYetHosted(draft, null)).toHaveLength(2);
    expect(draftObjectsNotYetHosted(draft, manifestOf([]))).toHaveLength(2);
  });

  // Why: the hosted comparison re-expresses a draft object
  // in its HOSTED station's frame to absorb the round trip's micrometres,
  // and that step overwrote the object's own `station` - so an object moved
  // into another station at the same spot read as already saved, was never
  // offered back, and a spent draft would have deleted the re-assignment.
  it("counts a re-assignment to another station as not yet hosted, at the same spot", () => {
    const hosted = manifestOf([pin("a"), pin("b")]);
    const inA = asHosted(pin("a"));
    const movedToB: TourObject = { ...inA, station: "st-b" };
    const draft = draftOf([movedToB]);
    expect(draftObjectsNotYetHosted(draft, hosted).map((o) => o.id)).toEqual([
      "a",
    ]);
    expect(draftIsSpent({ ...draft, level: null }, hosted)).toBe(false);
    // The same object in its own station is still held, round trip and all.
    expect(draftObjectsNotYetHosted(draftOf([inA]), hosted)).toEqual([]);
    // A station the file does not have is no move: the writer keeps the
    // object where it is (`withTourContent`), so it is held.
    expect(
      draftObjectsNotYetHosted(draftOf([{ ...inA, station: "gone" }]), hosted),
    ).toEqual([]);
    // And one that names no station is judged by its spot alone, as before.
    expect(draftObjectsNotYetHosted(draftOf([pin("a")]), hosted)).toEqual([]);
  });

  it("never returns anything the manifest already has (property)", () => {
    // Stated as a property because the failure is permanent and silent:
    // the finish's own validation rejects duplicate ids, so ONE leak here
    // bricks the finish until the site's storage is cleared.
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.string({ minLength: 1 }), { maxLength: 8 }),
        fc.uniqueArray(fc.string({ minLength: 1 }), { maxLength: 8 }),
        (draftIds, hostedIds) => {
          const result = draftObjectsNotYetHosted(
            draftOf(draftIds.map(pin)),
            manifestOf(hostedIds.map(pin)),
          );
          const hosted = new Set(hostedIds);
          for (const object of result)
            expect(hosted.has(object.id)).toBe(false);
          // ...and nothing that SHOULD come back is dropped.
          expect(result.map((o) => o.id)).toEqual(
            draftIds.filter((id) => !hosted.has(id)),
          );
        },
      ),
    );
  });
});

describe("deletions (tombstones, plan §3.4)", () => {
  it("keeps a deletion pending while the hosted zip still carries the object", () => {
    const draft = draftOf([], ["a", "gone"]);
    expect(draftDeletionsNotYetHosted(draft, manifestOf([pin("a")]))).toEqual([
      "a",
    ]);
    expect(draftDeletionsNotYetHosted(draft, null)).toEqual([]);
  });

  it("is not spent while a deletion has not reached the hosted zip", () => {
    // A draft holding only a deletion is real work: deleting it as spent
    // would bring the deleted object back on the next Finish.
    const draft = { ...draftOf([], ["a"]), level: null };
    expect(draftIsSpent(draft, manifestOf([pin("a")]))).toBe(false);
    expect(draftIsSpent(draft, manifestOf([pin("b")]))).toBe(true);
  });
});

describe("draftIsSpent", () => {
  it("is spent exactly when the hosted zip carries all of it", () => {
    // This is the ONLY signal that deletes a draft. Not "the creator
    // tapped download": on Android that resolves true the moment a
    // download starts, before any file is known to exist - and the
    // creator still has to upload it by hand afterwards.
    const draft = draftOf([pin("a"), pin("b")]);
    const hosted = "{}"; // the draft's level, already in the zip
    expect(draftIsSpent(draft, manifestOf([pin("a")]), hosted)).toBe(false);
    expect(draftIsSpent(draft, manifestOf([pin("a"), pin("b")]), hosted)).toBe(
      true,
    );
    expect(draftIsSpent(draft, null, hosted)).toBe(false);
    // ...and NOT spent while the measurement is still only on this device,
    // however many of its objects the zip already has.
    expect(draftIsSpent(draft, manifestOf([pin("a"), pin("b")]), null)).toBe(
      false,
    );
  });

  it("an object-less draft is NOT spent while it still holds a measurement", () => {
    // The blocker this rule was written wrong for. Measuring is the most
    // expensive thing a creator does - walking to the poster, holding the
    // phone until the pose is stable and GPS has aligned. Mint, then have
    // the tab killed before the first pin, and a draft holds a level and
    // no objects. Judging that by objects alone DELETED the measurement
    // and sent them back to the wall.
    //
    // The earlier version of this test asserted the opposite and was the
    // reason the bug looked correct: not offering and DELETING are
    // different actions, and only the second is destructive.
    const withLevel = draftOf([]);
    expect(draftIsSpent(withLevel, null, null)).toBe(false);
    // ...and it IS spent once the hosted zip carries that same level.
    expect(draftIsSpent(withLevel, null, "{}")).toBe(true);
  });

  it("a draft with neither objects nor a measurement is spent", () => {
    const empty = { ...draftOf([]), level: null };
    expect(draftIsSpent(empty, null)).toBe(true);
  });

  it("a draft holding AR visits is NOT spent: the zip never carries them (M3a/M3b review #5)", () => {
    // A visit that only re-scanned a hosted code leaves nothing else, and
    // the sweep that follows "spent" deleted its file - the summary's only
    // evidence for that code. Only a discard drops visits.
    const empty = { ...draftOf([]), level: null };
    expect(draftIsSpent(empty, null, null, 1)).toBe(false);
    expect(
      draftIsSpent(draftOf([pin("a")]), manifestOf([pin("a")]), "{}", 2),
    ).toBe(false);
    expect(draftIsSpent(empty, null, null, 0)).toBe(true);
  });

  it("draftHasUnhostedLevel says when a measurement is worth offering", () => {
    expect(draftHasUnhostedLevel(draftOf([]), null)).toBe(true);
    expect(draftHasUnhostedLevel(draftOf([]), "{}")).toBe(false);
    expect(draftHasUnhostedLevel({ ...draftOf([]), level: null }, null)).toBe(
      false,
    );
  });
});

describe("applyObjectChanges (the Finish: replace and filter, plan §3.4)", () => {
  it("replaces an edited object in place, appends new ones and drops deleted ones", () => {
    // Why this test matters: the finish used to APPEND, skipping ids the
    // manifest had - so an edit to a hosted pin was silently dropped at
    // Finish, and a delete had no way to be written at all.
    const result = applyObjectChanges(
      [pin("a"), pin("b"), photo("c")],
      [edited(pin("a"), "moved text"), pin("d")],
      ["c"],
    );
    expect(result.map((o) => o.id)).toEqual(["a", "b", "d"]);
    expect(result[0]).toEqual(edited(pin("a"), "moved text"));
  });

  it("never resurrects a deleted id and never duplicates one, whatever it is given (property)", () => {
    // The finish serialises through `parseTourManifest`, which REJECTS
    // duplicate ids - so a duplicate here is a finish that throws on every
    // retry; and a deleted id coming back is the delete silently undone.
    const ids = fc.constantFrom<string>("a", "b", "c", "d", "e", "f");
    fc.assert(
      fc.property(
        fc.uniqueArray(ids, { maxLength: 6 }),
        fc.array(fc.tuple(ids, fc.string({ minLength: 1 })), {
          maxLength: 10,
        }),
        fc.array(ids, { maxLength: 6 }),
        (existingIds, changeSpecs, deleted) => {
          const changes = changeSpecs.map(([id, label]) =>
            edited(pin(id), label),
          );
          const out = applyObjectChanges(
            existingIds.map(pin),
            changes,
            deleted,
          );
          const outIds = out.map((o) => o.id);
          expect(new Set(outIds).size).toBe(outIds.length);
          for (const id of deleted) expect(outIds).not.toContain(id);
          const gone = new Set<string>(deleted);
          // Every surviving id is there, carrying its LAST change.
          const expected = new Set(
            [...existingIds, ...changes.map((c) => c.id)].filter(
              (id) => !gone.has(id),
            ),
          );
          expect(new Set(outIds)).toEqual(expected);
          const lastChange = new Map(changes.map((c) => [c.id, c]));
          expect(out).toEqual(out.map((o) => lastChange.get(o.id) ?? o));
          // Hosted order is kept: the existing survivors come first.
          const survivors = existingIds.filter((id) => !gone.has(id));
          expect(outIds.slice(0, survivors.length)).toEqual(survivors);
        },
      ),
    );
  });
});

describe("a deleted model leaves a shared asset", () => {
  // Why: placed 3D models (format minor 1) name a SHARED model asset, not a
  // file of their own. Deleting one model must never remove that asset's
  // file - the other model still draws from it - and the tour written
  // after the delete must still name a model asset that exists.
  it("removes no file when one of two models sharing an asset is deleted, and the rebuilt tour still validates", () => {
    const model = (id: string, lat: number): TourObject => ({
      id,
      kind: "model",
      view: "placed",
      asset: "statue",
      sizeM: 4,
      createdAtIso: "2026-10-19T00:00:00.000Z",
      geo: { lat, lon: 9.05, alt: 400, rotation: [0, 0, 0, 1] },
    });
    const both = [model("m1", 48.52), model("m2", 48.5201)];
    const manifest = tourOf(both, {
      assets: [{ id: "statue", path: "content/statue.glb", kind: "model" }],
    });
    const written = finishedManifest({ manifest, placed: [], deleted: ["m1"] });
    const read = parseTourManifest(JSON.parse(serializeTourManifest(written)));
    expect(tourObjects(read).map((i) => i.id)).toEqual(["m2"]);
    expect(read.assets.map((a) => a.path)).toEqual(["content/statue.glb"]);
  });
});

describe("draftKeyForTour", () => {
  it("keys by the creator's own link, so one tour has one identity", () => {
    // NOT `session.archive.url`: that is normalised, and a Drive tour's
    // proxy route is a RELATIVE path on a deployment and an absolute one
    // on a dev host - the same tour, two keys, and a draft that vanishes
    // when the creator moves between them.
    expect(draftKeyForTour("  https://h/t.zip  ")).toBe("https://h/t.zip");
    expect(draftKeyForTour("https://h/a.zip")).not.toBe(
      draftKeyForTour("https://h/b.zip"),
    );
    // Two tours that differ only in a query are different tours.
    expect(draftKeyForTour("https://h/t.zip?v=1")).not.toBe(
      draftKeyForTour("https://h/t.zip?v=2"),
    );
  });
});

describe("the words the creator reads", () => {
  it("names a file nothing uses yet, and never says that it goes into the zip", () => {
    // Why this test matters: such a file goes into no zip until an item is
    // made of it, so the creator has to hear that it still waits.
    expect(restoreOfferText(0, false, { files: 1 })).toBe(
      "Unsaved work from this tour is still on this device: 1 file you chose. Add it back?",
    );
    expect(restoreOfferText(1, false, { files: 2 })).toContain(
      "1 thing you placed and 2 files you chose. Add them back?",
    );
    expect(restoredText(0, false, { files: 2 })).toBe(
      "2 files you chose are in your tour again - place them with Add.",
    );
    expect(restoredText(1, false, { files: 1 })).toBe(
      "1 placed object restored - it goes into the zip on the next Finish. 1 file you chose is in your tour again - place it with Add.",
    );
  });

  it("says how much is waiting, and singular when it is one", () => {
    // The creator is being asked to decide about work they may not
    // remember doing; a count is the one fact that makes that possible.
    expect(restoreOfferText(1)).toContain("1 thing");
    expect(restoreOfferText(3)).toContain("3 things");
    expect(restoredText(1)).toContain("1 placed object");
    expect(restoredText(2)).toContain("2 placed objects");
  });

  it("names changes and deletions next to what was placed", () => {
    // A restore that brings back a deletion must say so: "Add it back?"
    // over a bare count would read as bringing the object back.
    expect(restoreOfferText(1, false, { changed: 1, deleted: 2 })).toContain(
      "1 thing you placed, 1 change and 2 deletions",
    );
    expect(restoreOfferText(0, false, { changed: 0, deleted: 1 })).toContain(
      "1 deletion",
    );
    expect(restoredText(0, false, { changed: 2, deleted: 0 })).toContain(
      "2 changes",
    );
  });

  it("names AR visits apart, and never says they go into the zip", () => {
    expect(restoreOfferText(0, false, { visits: 2 })).toBe(
      "Unsaved work from this tour is still on this device: 2 AR visits for the summary map. Add them back?",
    );
    expect(restoreOfferText(1, true, { visits: 1 })).toContain(
      "1 thing you placed, 1 AR visit for the summary map and the code's measured position",
    );
    expect(restoredText(0, false, { visits: 1 })).toBe(
      "1 AR visit restored - the summary after the next Finish shows it.",
    );
    expect(restoredText(2, false, { visits: 3 })).toBe(
      "2 placed objects restored - they go into the zip on the next Finish. 3 AR visits came back for the summary too.",
    );
  });

  // Why: live work on an id outranks the draft's, so a restore can bring
  // back nothing at all. The note then claimed the code's measured
  // position came back although no code did.
  it("claims the measured code only when one came back, and says when nothing did", () => {
    expect(restoredText(0, true)).toContain("measured position was restored");
    expect(restoredText(0, false)).not.toContain("measured position");
    expect(restoredText(0, false)).toContain("Nothing");
  });

  it("always names the count and never reads as a command (property)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 500 }), (count) => {
        expect(restoreOfferText(count)).toContain(String(count));
        expect(restoredText(count)).toContain(String(count));
      }),
    );
  });
});

describe("a draft with several codes (code book plan M4c-1)", () => {
  // Why: a draft holding two measured codes was judged by its one `level`,
  // so a draft whose OTHER code the hosted zip does not hold yet could be
  // deleted as spent - the measurement lost. Every code must be hosted.
  const a = { id: "aaaaaaaaaaa1", json: "A" };
  const b = { id: "bbbbbbbbbbb2", json: "B" };
  const twoCodes: AuthoringDraft = { ...draftOf([]), level: b, levels: [a, b] };
  const hostedOf = (texts: Record<string, string>) => (id: string) =>
    texts[id] ?? null;

  it("is spent only when the hosted zip holds every code", () => {
    expect(
      draftIsSpent(
        twoCodes,
        manifestOf([]),
        hostedOf({ [a.id]: "A", [b.id]: "B" }),
      ),
    ).toBe(true);
    expect(
      draftIsSpent(twoCodes, manifestOf([]), hostedOf({ [b.id]: "B" })),
    ).toBe(false);
    expect(draftHasUnhostedLevel(twoCodes, hostedOf({ [b.id]: "B" }))).toBe(
      true,
    );
    expect(
      draftHasUnhostedLevel(twoCodes, hostedOf({ [a.id]: "A", [b.id]: "B" })),
    ).toBe(false);
  });

  it("reads the legacy one-level form: a string is the hosted text of `level`", () => {
    const one: AuthoringDraft = { ...draftOf([]), level: a };
    expect(draftHasUnhostedLevel(one, "A")).toBe(false);
    expect(draftHasUnhostedLevel(one, "old")).toBe(true);
    expect(draftLevels(one)).toEqual([a]);
    expect(draftLevels(twoCodes)).toEqual([a, b]);
  });
});

describe("a newer edit elsewhere wins over the phone's draft (M6 E2p)", () => {
  // Why (E2 plan review #1): the desktop editor edits the hosted file. A
  // phone draft that still held an older edit of the same object offered
  // it back ("1 change. Add it back?"), and a yes reverted the desktop's
  // edit; a pin the desktop deleted came back as "1 thing you placed".
  const relabel = (o: TourObject, label: string): TourObject =>
    withCaption(o, label);
  /** A base that saw these versions hosted: as the hosted file reads
   *  them back (version 3: in their station, with a minted rotation). */
  const seen = (...objects: TourObject[]): DraftBase => ({
    seen: objects.map((o) => objectContentKey(asHosted(o))),
    written: [],
  });

  it("does not offer an edit whose hosted object was edited again elsewhere", () => {
    const hostedThen = pin("a");
    const phoneEdit = relabel(hostedThen, "phone");
    const draft: AuthoringDraft = {
      ...draftOf([phoneEdit]),
      bases: new Map([["a", seen(hostedThen)]]),
    };
    const hostedNow = manifestOf([relabel(hostedThen, "desktop")]);
    expect(draftObjectsNotYetHosted(draft, hostedNow)).toEqual([]);
    expect(draftObjectsSuperseded(draft, hostedNow).map((o) => o.id)).toEqual([
      "a",
    ]);
  });

  it("does not revive an object deleted elsewhere after it was published", () => {
    const placed = pin("p");
    const draft: AuthoringDraft = {
      ...draftOf([placed]),
      bases: new Map([["p", seen(placed)]]),
    };
    expect(draftObjectsNotYetHosted(draft, manifestOf([]))).toEqual([]);
    expect(draftObjectsSuperseded(draft, manifestOf([]))).toHaveLength(1);
  });

  // Why: an object this device itself wrote out of the file (deleted, or
  // moved into a story) and then brought back is its own work. Read as
  // deleted elsewhere, it was dropped at the open of that very file.
  it("offers an object this device wrote out of the file and brought back", () => {
    const back = pin("p");
    const draft: AuthoringDraft = {
      ...draftOf([back]),
      bases: new Map([["p", withBaseKey(seen(back), "written", WRITTEN_AWAY)]]),
    };
    expect(
      draftObjectsNotYetHosted(draft, manifestOf([])).map((o) => o.id),
    ).toEqual(["p"]);
    expect(draftObjectsSuperseded(draft, manifestOf([]))).toEqual([]);
  });

  // Why: the mark "written away" hides a deletion elsewhere for as long as it
  // stands. Dropped by a file older than the one without the object, it would
  // throw this device's own work away; never dropped, a deleted object comes
  // back.
  it.each([
    ["written after the file without it", ["v1", WRITTEN_AWAY, "v2"], [], true],
    ["written before the file without it", ["v2", WRITTEN_AWAY], [], false],
    ["seen before", ["v1", WRITTEN_AWAY, "v2"], ["v2"], false],
    ["made elsewhere", ["v1", WRITTEN_AWAY], [], false],
  ])(
    "a hosted version %s decides whether the object counts as written away",
    (_what, written, seenBefore, dropped) => {
      const base: DraftBase = { seen: seenBefore, written };
      const now = withoutOlderAway(base, "v2");
      expect(now.written.includes(WRITTEN_AWAY)).toBe(!dropped);
      expect(now === base).toBe(!dropped);
    },
  );

  // Why: the order in the list is what tells the files apart. A second file
  // without the object is the newest, and merging the page's own list with the
  // stored one must neither lose that nor write a list that did not change.
  it("keeps the written-away mark behind every version it was noted behind", () => {
    const base: DraftBase = { seen: [], written: [WRITTEN_AWAY, "v2"] };
    const again: DraftBase = { seen: [], written: ["v2", WRITTEN_AWAY] };
    const noted = withBaseKey(undefined, "written", WRITTEN_AWAY);
    expect(mergeBases(base, noted)).toEqual(again);
    expect(mergeBases(base, again)).toEqual(again);
    expect(mergeBases(again, base)).toBe(again);
    expect(mergeBases(base, base)).toBe(base);
  });

  it("still offers an edit made on top of the hosted version it started from", () => {
    const hosted = pin("a");
    const draft: AuthoringDraft = {
      ...draftOf([relabel(hosted, "phone")]),
      bases: new Map([["a", seen(hosted)]]),
    };
    expect(
      draftObjectsNotYetHosted(draft, manifestOf([hosted])).map((o) => o.id),
    ).toEqual(["a"]);
  });

  it("still offers a new placement, and treats a draft without bases as before", () => {
    const draft = draftOf([pin("new"), relabel(pin("a"), "phone")]);
    expect(
      draftObjectsNotYetHosted(draft, manifestOf([pin("a")])).map((o) => o.id),
    ).toEqual(["new", "a"]);
    expect(draftObjectsSuperseded(draft, manifestOf([pin("a")]))).toEqual([]);
  });

  it("lets a draft whose only objects were superseded be spent", () => {
    const hostedThen = pin("a");
    const draft: AuthoringDraft = {
      ...draftOf([relabel(hostedThen, "phone")]),
      level: null,
      bases: new Map([["a", seen(hostedThen)]]),
    };
    expect(
      draftIsSpent(draft, manifestOf([relabel(hostedThen, "desktop")])),
    ).toBe(true);
  });

  // Why (PR #612 review): a hosted file without a readable tour.json is
  // no evidence about any object - a wrong upload or a proxy answering with
  // another file. Reading it as "every seen object deleted elsewhere"
  // removed the records and could sweep the whole draft.
  it("supersedes nothing when there is no hosted manifest to compare with", () => {
    const a0 = pin("a");
    const draft: AuthoringDraft = {
      ...draftOf([relabel(a0, "phone")]),
      bases: new Map([["a", seen(a0)]]),
    };
    expect(draftObjectsSuperseded(draft, null)).toEqual([]);
    expect(draftObjectsNotYetHosted(draft, null).map((o) => o.id)).toEqual([
      "a",
    ]);
    expect(draftIsSpent({ ...draft, level: null }, null)).toBe(false);
  });

  // Why: a record found published is recorded as seen there, so a later
  // delete elsewhere is not undone - once, not on every open.
  it("names the published records whose base has not seen that version", () => {
    const published = pin("p");
    const known = pin("k");
    const draft: AuthoringDraft = {
      ...draftOf([published, known, pin("pending")]),
      bases: new Map([["k", seen(known)]]),
    };
    expect(
      draftObjectsPublished(draft, manifestOf([published, known])).map(
        (o) => o.id,
      ),
    ).toEqual(["p"]);
  });

  // Why (re-review #1): a version this device's own Finish wrote, uploaded
  // from the same tab, is its own work - never "made elsewhere" - though
  // the device never saw it hosted.
  it("does not call this device's own uploaded Finish a newer edit elsewhere", () => {
    const a0 = pin("a");
    const p1 = relabel(a0, "phone 1");
    const draft: AuthoringDraft = {
      ...draftOf([relabel(a0, "phone 2")]),
      bases: new Map([
        [
          "a",
          {
            seen: [objectContentKey(asHosted(a0))],
            written: [objectContentKey(asHosted(p1))],
          },
        ],
      ]),
    };
    expect(draftObjectsSuperseded(draft, manifestOf([p1]))).toEqual([]);
    expect(
      draftObjectsNotYetHosted(draft, manifestOf([p1])).map((o) => o.id),
    ).toEqual(["a"]);
    // A version neither seen nor written is still someone else's.
    expect(
      draftObjectsSuperseded(draft, manifestOf([relabel(a0, "desk")])),
    ).toHaveLength(1);
  });

  // Why (review #2): a new placement whose Finish was only downloaded is
  // absent from the hosted file because it was never uploaded, not because
  // it was deleted elsewhere - only a version SEEN hosted can be deleted.
  it("offers a placement its Finish wrote but nobody uploaded", () => {
    const placed = pin("n");
    const draft: AuthoringDraft = {
      ...draftOf([relabel(placed, "moved")]),
      bases: new Map([
        ["n", { seen: [], written: [objectContentKey(placed)] }],
      ]),
    };
    expect(
      draftObjectsNotYetHosted(draft, manifestOf([])).map((o) => o.id),
    ).toEqual(["n"]);
  });

  // Why: the lists only grow by facts; adding a known key changes nothing
  // (no write), and the newest keys are the ones kept.
  it("adds a key once, newest last, keeping the newest", () => {
    const one = withBaseKey(undefined, "seen", "k1");
    // A whole base added: both lists, and nothing new for keys already there.
    expect(mergeBases(one, { seen: ["k1"], written: ["w"] })).toEqual({
      seen: ["k1"],
      written: ["w"],
    });
    expect(mergeBases(one, one)).toBe(one);
    expect(one).toEqual({ seen: ["k1"], written: [] });
    expect(withBaseKey(one, "seen", "k1")).toBe(one);
    let many: DraftBase | undefined;
    for (let i = 0; i < DRAFT_BASE_MAX_KEYS + 3; i += 1) {
      many = withBaseKey(many, "written", `k${i}`);
    }
    expect(many?.written).toHaveLength(DRAFT_BASE_MAX_KEYS);
    expect(many?.written.at(-1)).toBe(`k${DRAFT_BASE_MAX_KEYS + 2}`);
  });
});

describe("draftLeftOut", () => {
  const key = (o: TourObject): string => objectContentKey(asHosted(o));
  const left = (
    draft: Partial<AuthoringDraft>,
    hosted: readonly TourObject[],
  ) => draftLeftOut({ ...draftOf([]), ...draft }, manifestOf([...hosted]));
  const base = (seen: readonly TourObject[], written: readonly TourObject[]) =>
    new Map([["a", { seen: seen.map(key), written: written.map(key) }]]);
  const [first, second, third] = ["1", "2", "3"].map((t) =>
    withCaption(pin("a"), t),
  ) as [TourObject, TourObject, TourObject];
  const NONE = { gone: [], changed: [], quiet: [] };

  // Why: what is in none of the three lists is offered or removed. A change
  // missing here is a change deleted by opening a file.
  it("names a change whose item the file lacks, or has in an unknown version", () => {
    const draft = { objects: [third], bases: base([second], []) };
    expect(left(draft, [])).toEqual({ ...NONE, gone: ["a"] });
    expect(left(draft, [first])).toEqual({ ...NONE, changed: ["a"] });
    expect(left(draft, [second])).toEqual(NONE);
  });

  // Why: a change back to the older text equals the older file. Only what this
  // browser saved or saw last is known to have reached a file.
  it("names a change back to an older version, but not one that a save wrote", () => {
    const back = { objects: [first] };
    expect(
      left({ ...back, bases: base([first, second], []) }, [first]),
    ).toEqual({ ...NONE, quiet: ["a"] });
    expect(left({ ...back, bases: base([second], []) }, [first])).toEqual({
      ...NONE,
      quiet: ["a"],
    });
    expect(left({ ...back, bases: base([second], [first]) }, [first])).toEqual(
      NONE,
    );
    expect(left(back, [first])).toEqual(NONE);
  });

  // Why: a deletion that no save wrote is unsaved work also over a file that
  // never had the item.
  it("names a deletion over a file without the item until a save wrote it", () => {
    const draft = { deleted: ["a"] };
    expect(left(draft, [])).toEqual({ ...NONE, quiet: ["a"] });
    expect(left(draft, [first])).toEqual(NONE);
    const away = new Map([["a", { seen: [], written: [WRITTEN_AWAY] }]]);
    expect(left({ ...draft, bases: away }, [])).toEqual(NONE);
  });

  // Why: an item moved into a story is deleted from its free place alone. The
  // file that has it in the story shows that: the deletion is done.
  it("names no deletion of an item that the file has in a story", () => {
    const tour = manifestOf([pin("b")]);
    const [station] = tour.stations;
    const card = {
      id: "a",
      kind: "shortText",
      view: "card",
      caption: "a",
      pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
    } as const;
    const inStory = {
      ...tour,
      stations: [{ ...station!, children: [storyOf("tale", [card])] }],
    };
    const draft = { ...draftOf([]), deleted: ["a"] };
    expect(draftLeftOut(draft, inStory)).toEqual(NONE);
    expect(draftLeftOut(draft, tour).quiet).toEqual(["a"]);
  });

  // Why: without a manifest nothing is known of any item.
  it("names nothing without a manifest", () => {
    const draft = { ...draftOf([third]), bases: base([second], []) };
    expect(draftLeftOut(draft, null)).toEqual(NONE);
  });
});

describe("the editor's uses of the shared rules", () => {
  // Why (E2p third review #5, lifted for the editor): the written
  // versions are keyed as a READER of the written file sees them - the
  // parser normalises a heading into [0, 360) - or a base never matches
  // the version the file carries.
  it("reads a manifest as a reader of the written file would", () => {
    const manifest = tourOf([pin("a")]);
    const turned: TourManifest = {
      ...manifest,
      stations: [
        {
          ...manifest.stations[0]!,
          geo: { lat: 1, lon: 2, alt: 3, headingDeg: 370 },
        },
      ],
    };
    const read = manifestAsRead(turned);
    expect(read.stations[0]?.geo).toMatchObject({ headingDeg: 10 });
    // A manifest the serializer refuses is returned as it is.
    const twice = tourOf([pin("a"), pin("a")]);
    expect(manifestAsRead(twice)).toBe(twice);
  });
});

describe("hostedObjects: which folder holds an object", () => {
  // Why: a creator who groups free items into a new folder changes no
  // pose, only the folder that holds them. The file does not hold that
  // folder, so it does not hold the grouped item as it now is: read as
  // held, the draft took the grouped item for one the file already has,
  // and a reload brought back the new folder empty, its items free.
  const block = (id: string) => ({
    id,
    kind: "shortText",
    view: "pin",
    caption: id,
    createdAtIso: "2026-09-09T00:00:00.000Z",
    pose: { position: [1, 1.5, 0], rotation: [0, 0, 0, 1] },
  });
  const manifest = parseTourManifest(
    JSON.parse(
      serializeTourManifest(
        tourOf([], {
          stations: [
            {
              id: "a",
              title: "Station A",
              geo: { lat: 48.52, lon: 9.05, alt: 340, rotation: [0, 0, 0, 1] },
              activateRadiusM: 50,
              foundRadiusM: 25,
              hint: "arrow",
              children: [
                {
                  id: "yard",
                  kind: "folder",
                  title: "Yard",
                  pose: { position: [0, 0, 4], rotation: [0, 0, 0, 1] },
                  children: [block("y")],
                },
                block("p"),
              ],
            },
          ],
        } as unknown as Partial<TourManifest>),
      ),
    ),
  );
  const hosted = hostedObjects(manifest);
  const objectOf = (id: string): TourObject => {
    const found = tourObjects(manifest).find((o) => o.id === id);
    if (found === undefined) throw new Error(id);
    return found;
  };

  it("holds an object in the folder the file has it in", () => {
    expect(objectOf("y").folder).toEqual(["yard"]);
    expect(hosted.holds(objectOf("y"))).toBe(true);
    expect(hosted.holds(objectOf("p"))).toBe(true);
  });

  it("does not hold a free item put in a folder the file lacks, nor an item taken out of its folder, though neither moved", () => {
    expect(hosted.holds({ ...objectOf("p"), folder: ["benches"] })).toBe(false);
    expect(hosted.holds({ ...objectOf("p"), folder: ["yard"] })).toBe(false);
    const { folder: _yard, ...free } = objectOf("y");
    expect(hosted.holds(free)).toBe(false);
  });
});
