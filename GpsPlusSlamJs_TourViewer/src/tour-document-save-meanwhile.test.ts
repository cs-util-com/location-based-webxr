/**
 * Why these tests matter: a save builds for seconds, and a creator goes on
 * working. The file it writes holds the tour as it was when the save began, so
 * an item that left the free items since (into a story, or for good) is still
 * free in it. When the write lands, the document must know that as a deletion:
 * without it the item came back beside its story's copy, which no save can
 * write, or came back though it was deleted.
 *
 * One rule measures every row and the property: steps made while the write
 * runs leave what the same steps leave when they are made after it landed.
 * There the file has held every item all along, so its deletions are the ones
 * any edit of a saved tour writes. It is asked of the tour the next save
 * writes, of the deletions, and of every undo and redo from there.
 */
import type { UnknownAction } from "@reduxjs/toolkit";
import fc from "fast-check";
import {
  parseTourManifest,
  serializeTourManifest,
  type TourManifest,
  type TourObject,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { tourObjects } from "gps-plus-slam-app-framework/ar/tour-station-pose";
import { tourStories } from "gps-plus-slam-app-framework/ar/tour-story";
import { describe, expect, it } from "vitest";

import { stationContent, storyOf } from "./test-support/station-content.js";
import { tourOf } from "./test-support/tour-of.js";
import {
  changeCount,
  documentObjects,
  initialTourDocumentState,
  manifestToWrite,
  tourDocumentActions as act,
  tourDocumentReducer as reduce,
  type TourDocumentState,
} from "./tour-document.js";

const POSE = { position: [0, 0, 0], rotation: [0, 0, 0, 1] } as const;
const LAT = { a: 48.52, b: 48.5205, c: 48.521 } as const;

function pin(id: string, lat: number): TourObject {
  return {
    id,
    kind: "shortText",
    view: "pin",
    caption: `pin ${id}`,
    createdAtIso: "2026-10-18T00:00:00.000Z",
    geo: { lat, lon: 9.05, alt: 400, rotation: [0, 0, 0, 1] },
  };
}

const block = (id: string) =>
  ({
    id,
    kind: "shortText",
    view: "pin",
    caption: `pin ${id}`,
    pose: POSE,
  }) as const;

const station = (
  id: keyof typeof LAT,
  children: Parameters<typeof stationContent>[0],
) =>
  ({
    id: `st-${id}`,
    title: `Station ${id}`,
    geo: { lat: LAT[id], lon: 9.05, alt: 400, rotation: [0, 0, 0, 1] },
    activateRadiusM: 50,
    foundRadiusM: 25,
    hint: "arrow",
    ...stationContent(children),
  }) as const;

/** Three stations about 55 m apart: `a` free beside a story that tells `t`,
 *  `b` free, and one that stays, since a tour keeps its last station. */
const OPENED: TourManifest = parseTourManifest(
  JSON.parse(
    serializeTourManifest(
      tourOf([], {
        stations: [
          station("a", [storyOf("tale", [block("t")], "The tale"), block("a")]),
          station("b", [block("b")]),
          station("c", []),
        ],
      }),
    ),
  ),
);

type Step = (state: TourDocumentState) => UnknownAction;

const NOTHING: UnknownAction = { type: "nothing" };

/** A new pin at station a (it joins it), or at a new station of its own. */
const placed =
  (id: "near" | "far"): Step =>
  () =>
    act.placed({
      object: pin(id, id === "near" ? LAT.a + 0.00002 : 48.523),
      newStationId: `st-${id}`,
      what: "placed",
    });
const deleted =
  (id: string): Step =>
  () =>
    act.deleted({ id, what: "deleted" });
const childDeleted =
  (child: string): Step =>
  () =>
    act.storyChildDeleted({ child, what: "deleted from the story" });
const told =
  (id: string, story = "tale"): Step =>
  () =>
    act.childMoved({
      id,
      to: { place: "story", story, index: 0 },
      what: "into the story",
    });
const freed =
  (id: string): Step =>
  () =>
    act.childMoved({ id, to: { place: "free" }, what: "out of the story" });
const across =
  (id: string, to: string): Step =>
  () =>
    act.childMoved({
      id,
      to: { place: "station", station: to },
      what: "to another station",
    });
const storyAdded: Step = () =>
  act.storyAdded({
    stationId: "st-a",
    id: "tale2",
    title: "Another tale",
    what: "a story",
  });
const storyDeleted =
  (story: string): Step =>
  () =>
    act.storyDeleted({ story, what: "the story deleted" });
/** The station deleted, once: one without a title that went while a write ran
 *  is listed empty after it, until the next write leaves it out. */
const stationDeleted =
  (stationId: string): Step =>
  (state) =>
    state.stations.some((s) => s.id === stationId)
      ? act.stationDeleted({ stationId, what: "the station deleted" })
      : NOTHING;
const stationMoved =
  (stationId: string, dLat: number): Step =>
  (state) => {
    const geo = state.stations.find((s) => s.id === stationId)?.geo;
    return act.stationMoved({
      stationId,
      geo: {
        ...(geo ?? OPENED.stations[0]!.geo),
        lat: (geo?.lat ?? LAT.a) + dLat,
      },
      what: "the station moved",
    });
  };
/** A free item's new text; nothing for one that is not free, or has it. */
const edited =
  (id: string, caption: string): Step =>
  (state) => {
    const object = documentObjects(state).find(
      (o) => o.object.id === id,
    )?.object;
    return object?.kind === "shortText" && object.caption !== caption
      ? act.edited({ object: { ...object, caption }, what: "text" })
      : NOTHING;
  };
const undo: Step = () => act.undone();
const redo: Step = () => act.redone();

const run = (state: TourDocumentState, steps: readonly Step[]) =>
  steps.reduce((now, step) => reduce(now, step(now)), state);

const open = (): TourDocumentState =>
  reduce(initialTourDocumentState, act.opened({ manifest: OPENED }));

/** A save begins; what `landed` ends. */
const begun = (state: TourDocumentState): TourDocumentState =>
  reduce(state, act.saveStarted({ generation: state.generation }));

/** The write of the tour as `start` had it lands in `state`, and its save
 *  ends. */
function landed(
  state: TourDocumentState,
  start: TourDocumentState,
  inPlace = false,
): TourDocumentState {
  const { generation } = start;
  const now = reduce(
    state,
    act.saved({
      generation,
      written: manifestToWrite(start)!,
      appliedDeletions: [...start.deleted],
      stationsAtStart: start.stations,
      ...(inPlace ? { inPlaceAt: start.position } : {}),
    }),
  );
  return reduce(now, act.saveEnded({ generation }));
}

/** A save of `start` with `meanwhile` made while it builds. */
const savedWith = (start: TourDocumentState, meanwhile: readonly Step[]) =>
  landed(run(begun(start), meanwhile), start);

/** The same steps made once that save is over. No undo and no redo: the
 *  document takes none while a save runs. */
const savedThen = (start: TourDocumentState, meanwhile: readonly Step[]) =>
  run(
    savedWith(start, []),
    meanwhile.filter((step) => step !== undo && step !== redo),
  );

/** Where each item stands in the tour the next save writes, which the format
 *  reads back (it refuses an id twice); poses to about a millimetre. */
function tourNow(state: TourDocumentState): unknown {
  const tour = parseTourManifest(
    JSON.parse(serializeTourManifest(manifestToWrite(state)!)),
  );
  const free = tourObjects(tour).map((o) => [
    o.id,
    o.station,
    o.geo.lat.toFixed(8),
    "caption" in o ? o.caption : null,
  ]);
  const stories = tour.stations.flatMap((s) =>
    tourStories(s).map((story) => [
      s.id,
      story.id,
      story.children.map((c) => [c.id, "caption" in c ? c.caption : null]),
    ]),
  );
  return {
    free: free.sort((x, y) => String(x[0]).localeCompare(String(y[0]))),
    stories,
    stations: tour.stations.map((s) => [s.id, s.geo.lat.toFixed(8)]).sort(),
  };
}

/** What `state` holds, and what each undo down to the open and each redo back
 *  holds: the tour, and the items it deletes from the written file. */
function wholeHistory(state: TourDocumentState): unknown[] {
  const at = (now: TourDocumentState) => ({
    tour: tourNow(now),
    deleted: [...now.deleted].sort(),
  });
  const seen = [at(state)];
  let now = state;
  while (now.past.length > 0) {
    now = reduce(now, act.undone());
    seen.push(at(now));
  }
  while (now.future.length > 0) {
    now = reduce(now, act.redone());
    seen.push(at(now));
  }
  return seen;
}

/** Row: what it is, the steps before the save, those while it builds, and the
 *  deletions the landed write leaves. */
type Row = readonly [string, readonly Step[], readonly Step[], string[]];

const ROWS: readonly Row[] = [
  ["a new item moved into a story", [placed("near")], [told("near")], ["near"]],
  ["a new item deleted", [placed("near")], [deleted("near")], ["near"]],
  [
    "a new item deleted with the station it started",
    [placed("far")],
    [deleted("far")],
    ["far"],
  ],
  [
    "a new item's station deleted",
    [placed("far")],
    [stationDeleted("st-far")],
    ["far"],
  ],
  [
    "a new item edited, then deleted",
    [placed("near")],
    [edited("near", "New text"), deleted("near")],
    ["near"],
  ],
  [
    "a new item moved into a story and out again",
    [placed("near")],
    [told("near"), freed("near")],
    [],
  ],
  [
    "a new item moved into a story, out again and edited",
    [placed("near")],
    [told("near"), freed("near"), edited("near", "New text")],
    [],
  ],
  [
    "a new item moved into a story and deleted there",
    [placed("near")],
    [told("near"), childDeleted("near")],
    ["near"],
  ],
  [
    "a new item moved into a story made meanwhile",
    [placed("near")],
    [storyAdded, told("near", "tale2")],
    ["near"],
  ],
  [
    "a new item moved into a story that is then deleted",
    [placed("near")],
    [told("near"), storyDeleted("tale")],
    ["near"],
  ],
  [
    "a new item moved from its new station into a story of another",
    [placed("far")],
    [across("far", "st-a"), told("far")],
    ["far"],
  ],
  [
    "a new item moved into a story, and its station moved",
    [placed("near")],
    [told("near"), stationMoved("st-a", 0.0001)],
    ["near"],
  ],
  [
    "a new item deleted, and another station moved",
    [placed("near")],
    [deleted("near"), stationMoved("st-b", 0.0001)],
    ["near"],
  ],
  [
    "an item taken out of a story before, told again",
    [freed("t")],
    [told("t")],
    ["t"],
  ],
  [
    "an item taken out of a story before, deleted",
    [freed("t")],
    [deleted("t")],
    ["t"],
  ],
  // The other direction, and what no file has: nothing stays to delete.
  ["an item taken out of a story", [], [freed("t")], []],
  [
    "a new item in a story, taken out of it",
    [placed("near"), told("near")],
    [freed("near")],
    [],
  ],
  [
    "an item taken out of a story and deleted",
    [],
    [freed("t"), deleted("t")],
    [],
  ],
  ["a story's item deleted", [], [childDeleted("t")], []],
  [
    "an item placed and deleted meanwhile",
    [],
    [placed("far"), deleted("far")],
    [],
  ],
  [
    "an item placed meanwhile and moved into a story",
    [],
    [placed("near"), told("near")],
    [],
  ],
  // An item of the opened file has had its deletion all along.
  ["an item of the file moved into a story", [], [told("a")], ["a"]],
  ["an item of the file deleted", [], [deleted("a")], ["a"]],
  [
    "an item the file lost in this write, back and gone again",
    [told("a")],
    [freed("a"), deleted("a")],
    [],
  ],
  // An undo waits for the save's end, so the step before it stands.
  [
    "a new item moved into a story, and an undo asked for",
    [placed("near")],
    [told("near"), undo],
    ["near"],
  ],
  [
    "a new item, and an undo of its placing asked for",
    [placed("near")],
    [undo],
    [],
  ],
  // Its placing taken back before the save, and a redo asked for.
  ["a new item taken back before", [placed("near"), undo], [redo], []],
];

describe("a write that lands after steps made while it ran", () => {
  it.each(ROWS)(
    "%s: the deletions, the tour and its history are those of a step made after the write",
    (_what, before, meanwhile, deletions) => {
      const start = run(open(), before);
      const during = savedWith(start, meanwhile);
      const after = savedThen(start, meanwhile);
      expect(during.deleted).toEqual(deletions);
      expect(wholeHistory(during)).toEqual(wholeHistory(after));
    },
  );

  // Why: a write that lands changes nothing the creator sees. Its deletion is
  // there for the next write to carry out, and must then be spent, or each
  // later save would count as a change.
  it.each(ROWS)(
    "%s: the next save writes the tour as it stands, and nothing stays pending",
    (_what, before, meanwhile) => {
      const start = run(open(), before);
      const left = tourNow(run(begun(start), meanwhile));
      const during = savedWith(start, meanwhile);
      expect(tourNow(during)).toEqual(left);
      const saved = savedWith(during, []);
      expect(tourNow(saved)).toEqual(left);
      expect(saved.deleted).toEqual([]);
      expect(changeCount(saved)).toBe(0);
    },
  );

  // Why: a station started while the write runs may stand between two that the
  // file holds. Put after them all, the order the creator gave was gone.
  it("a station started meanwhile keeps its place among the others", () => {
    const start = open();
    const order = ["st-a", "st-b", "st-far", "st-c"];
    const during = savedWith(start, [
      placed("far"),
      () => act.stationsReordered({ order, what: "ordered" }),
    ]);
    expect(during.stations.map((s) => s.id)).toEqual(order);
  });

  // Why: a write in place that fails after its build has landed in the
  // document all the same: the next save rebuilds from that build, so its
  // items are the ones to delete.
  it("a write in place that does not arrive leaves the same deletion", () => {
    const start = run(open(), [placed("near")]);
    const failed = reduce(
      landed(run(begun(start), [deleted("near")]), start, true),
      act.saveReleased({ error: "the disk is full" }),
    );
    expect(failed.deleted).toEqual(["near"]);
    expect(tourNow(savedWith(failed, []))).toEqual(tourNow(open()));
  });

  // Why: a save that built nothing wrote no file, so none holds the item.
  it("a save that failed to build leaves no deletion", () => {
    const start = run(open(), [placed("near")]);
    const { generation } = start;
    const failed = reduce(
      run(begun(start), [deleted("near")]),
      act.saveEnded({ generation, error: "no file" }),
    );
    expect(failed.deleted).toEqual([]);
    expect(tourNow(failed)).toEqual(tourNow(open()));
  });

  // Why: the rows are the cases someone thought of. Random steps before a
  // write, while it runs and while a second one runs right after must keep to
  // the same rule, with each item in one place and no deletion of an item the
  // file does not hold.
  it("holds for any steps, over two writes in a row (property)", () => {
    const ids = ["a", "b", "t", "near", "far"];
    const stations = ["st-a", "st-b", "st-far", "st-near"];
    const each = (
      name: string,
      step: (id: string) => Step,
      of = ids,
    ): [string, Step][] => of.map((id) => [`${name} ${id}`, step(id)]);
    const often: [string, Step][] = [
      ["place near", placed("near")],
      ["place far", placed("far")],
      ...each("tell", told),
      ...each("free", freed),
    ];
    const others: [string, Step][] = [
      ...each("delete", deleted),
      ...each("delete from the story", childDeleted),
      ...each("tell in tale2", (id) => told(id, "tale2")),
      ...each("reword", (id) => edited(id, "New text")),
      ...stations.flatMap((to) => each(`to ${to}:`, (id) => across(id, to))),
      ...each("delete", stationDeleted, stations),
      ...each("move", (id) => stationMoved(id, 0.0001), stations),
      ...each("delete", storyDeleted, ["tale", "tale2"]),
      ["add tale2", storyAdded],
    ];
    const back: [string, Step][] = [
      ["undo", undo],
      ["redo", redo],
    ];
    /** Every step by its name, which a counterexample shows. */
    const byName = new Map([...often, ...others, ...back]);
    const steps = fc.array(
      fc.oneof(
        ...[often, others, back].map((some) =>
          fc.constantFrom(...some.map(([name]) => name)),
        ),
      ),
      { maxLength: 6 },
    );
    /** The steps of `names`, each placing only once: every new item of a
     *  page has an id of its own. */
    const stepsOf = (names: readonly (readonly string[])[]): Step[][] => {
      const placings = new Set<string>();
      return names.map((some) =>
        some.flatMap((name) => {
          if (placings.has(name)) return [];
          if (name.startsWith("place")) placings.add(name);
          return [byName.get(name)!];
        }),
      );
    };
    fc.assert(
      fc.property(steps, steps, steps, steps, (...names) => {
        const [before, first, between, second] = stepsOf(names) as [
          Step[],
          Step[],
          Step[],
          Step[],
        ];
        const start = run(open(), before);
        const during = savedWith(start, first);
        const after = savedThen(start, first);
        expect(wholeHistory(during)).toEqual(wholeHistory(after));
        expect(wholeHistory(savedWith(run(during, between), second))).toEqual(
          wholeHistory(savedThen(run(after, between), second)),
        );
      }),
      { numRuns: 200 },
    );
  });
});
