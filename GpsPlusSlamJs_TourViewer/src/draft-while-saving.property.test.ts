/**
 * Any steps before, during and after a save, the tab closed at any moment,
 * on both pages that keep a draft.
 *
 * Why this suite matters: a draft says what the page holds beyond the file on
 * disk, and a save gives it a second file to be read against while the creator
 * works on. A step made while the save builds was once judged against the
 * older file alone, and a tab closed after the save brought back a wrong
 * tour: a deleted item was there again, an item had lost its newest text.
 * Each such case needs its own kinds of steps in its own order, so the class
 * is searched here instead of listed.
 *
 * What is held, at every moment after a step has reached the disk: whichever
 * file the creator opens next - the one opened before, or any one saved since -
 * a Restore gives the tour the page showed last. For a tab closed inside the
 * writes of a landed save: with the file opened before (the saved one is
 * handed over later) exactly that tour too. On the phone every file the
 * creator brought in is there as well, used by an item or not.
 *
 * `DRAFT_SAVE_RUNS` raises the runs for a sweep, `DRAFT_SAVE_SEED` moves the
 * seeds.
 */
import type { UnknownAction } from "@reduxjs/toolkit";
import fc from "fast-check";
import {
  serializeTourManifest,
  type TourAsset,
  type TourManifest,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { tourStories } from "gps-plus-slam-app-framework/ar/tour-story";
import { describe, expect, it, vi } from "vitest";

import { manifestAsRead } from "./authoring-draft.js";
import type * as finishRebuild from "./finish-rebuild.js";
import {
  memoryDraftStores,
  type MemoryDraftStores,
} from "./test-support/memory-draft-stores.js";
import {
  ADDED_KINDS,
  type DraftPage,
  FILE_KINDS,
  flush,
  itemFromFile,
  openPhone,
  pin,
  STATUE,
  type SavedFile,
  tourFile,
  unplacedItem,
} from "./test-support/draft-pages.js";
import {
  SAVING_KINDS as KINDS,
  type SavingKind,
} from "./test-support/saving-pages.js";
import { tourOf } from "./test-support/tour-of.js";
import { openTourFile } from "./tour-session.js";
import {
  canStep,
  documentObjects,
  manifestToWrite,
  nextStep,
  tourDocumentActions,
  tourDocumentReducer,
  tourFieldChanges,
} from "./tour-document.js";

/** The rebuild of a page's saves waits for this, by the open tour's file:
 *  the steps made meanwhile come while the save builds. */
const builds = vi.hoisted(() => new WeakMap<object, Promise<void>>());

vi.mock("./finish-rebuild.js", async (original) => {
  const real = await original<typeof finishRebuild>();
  return {
    ...real,
    rebuildFinishedTour: async (
      input: Parameters<typeof real.rebuildFinishedTour>[0],
    ) => {
      await builds.get(input.tour);
      return real.rebuildFinishedTour(input);
    },
  };
});

// --- the tours --------------------------------------------------------------

/** The tour a run opens: whether station st-a has a story with an item, and
 *  whether the file names the tour's own id (without one the draft moves to
 *  another key with the first save). */
interface Start {
  readonly story: boolean;
  /** The file lists files that no item uses (`LISTED`). */
  readonly unused?: boolean;
  readonly named: boolean;
}

/** Files that lie in an opened tour with no item using them. */
const LISTED: readonly TourAsset[] = [
  STATUE,
  {
    id: "view",
    path: "content/view.png",
    kind: "image",
    width: 4,
    height: 3,
  },
];

/** Two stations with a pin each and a third pin at the first. */
function startTour({ story, named, unused }: Start): TourManifest {
  let state = tourDocumentReducer(
    undefined,
    tourDocumentActions.opened({
      manifest: tourOf([pin("a"), pin("b", "pin b", 48.5202)]),
    }),
  );
  const take = (action: UnknownAction) => {
    state = tourDocumentReducer(state, action);
  };
  take(
    tourDocumentActions.placed({
      object: { ...pin("c", "pin c", 48.52005), station: "st-a" },
      what: "",
    }),
  );
  if (story) {
    take(
      tourDocumentActions.storyAdded({
        stationId: "st-a",
        id: "tale",
        title: "The tale",
        what: "",
      }),
    );
    take(
      tourDocumentActions.childMoved({
        id: "c",
        to: { place: "story", story: "tale", index: 0 },
        what: "",
      }),
    );
  }
  const { tourId: _none, ...written } = manifestToWrite(state)!;
  const tour = unused
    ? { ...written, assets: [...written.assets, ...LISTED] }
    : written;
  return manifestAsRead(named ? { ...tour, tourId: "tour-1" } : tour);
}

// --- the steps --------------------------------------------------------------

const KINDS_OF_STEP = [
  "add an item",
  "add an item at a new station",
  "add a long text",
  "add an item from a file",
  "bring in a file",
  "add an item with a listed file",
  "delete an item",
  "delete an item of a story",
  "move an item",
  "move an item to another station",
  "change an item's text",
  "change a story item's text",
  "move an item into a story",
  "move an item out of a story",
  "add a story",
  "rename a story",
  "delete a story",
  "add a station",
  "delete a station",
  "move a station",
  "rename a station",
  "reorder the stations",
  "undo",
  "redo",
] as const;
type StepKind = (typeof KINDS_OF_STEP)[number];

/** A step on whatever stands in the tour when it is made: `pick` and `to`
 *  choose among what is there. */
interface Step {
  readonly kind: StepKind;
  readonly pick: number;
  readonly to: number;
}

/** The field an item's own words stand in. */
const textField = ({ kind }: { readonly kind: string }): "caption" | "title" =>
  kind === "shortText" || kind === "picture" ? "caption" : "title";

/** The kind of file each kind of item is made from. */
const MADE_FROM: Record<(typeof FILE_KINDS)[number], TourAsset["kind"]> = {
  picture: "image",
  video: "video",
  audio: "audio",
  model: "model",
};

/** The file brought in for a step. */
interface BroughtIn {
  readonly kind: (typeof FILE_KINDS)[number];
  readonly asset: TourAsset;
}

const at = <T>(list: readonly T[], n: number): T | undefined =>
  list.length === 0 ? undefined : list[n % list.length];

/** The poster a phone brought in with a video: every item of the video shows
 *  it, as the page's own do. */
const posterOf = (
  { written, addedAssets }: ReturnType<DraftPage["state"]>,
  { id }: TourAsset,
): TourAsset | undefined =>
  [...addedAssets, ...(written?.assets ?? [])].find(
    (a) => a.id === `${id}-poster`,
  );

/** `step` as an action on the tour the page holds, or null where nothing
 *  there can take it; `n` makes new ids and texts unlike all others. */
function actionOf(
  { kind, pick, to }: Step,
  page: DraftPage,
  n: number,
  file: BroughtIn | null,
): UnknownAction | null {
  const state = page.state();
  const stations = page.written()?.stations ?? [];
  const objects = documentObjects(state).map((o) => o.object);
  const stories = stations.flatMap((s) =>
    tourStories(s).map((story) => ({ station: s, story })),
  );
  const told = stories.flatMap(({ station, story }) =>
    story.children.map((item) => ({ station, item })),
  );
  const object = at(objects, pick);
  const item = at(told, pick);
  const station = at(stations, pick);
  const story = at(stories, pick)?.story;
  const what = kind;
  const text = `text ${String(n)}`;
  const id = `n${String(n)}`;
  switch (kind) {
    case "add an item":
      return station === undefined
        ? null
        : tourDocumentActions.placed({
            object: {
              ...pin(id, text, station.geo.lat + 0.00002 * (to + 1)),
              station: station.id,
            },
            what,
          });
    case "add an item at a new station":
      return tourDocumentActions.placed({
        object: pin(id, text, 48.53 + 0.002 * n),
        what,
        newStationId: `s${String(n)}`,
      });
    case "add a long text":
      return station === undefined
        ? null
        : tourDocumentActions.placed({
            object: {
              id,
              kind: "longText",
              view: "reading",
              title: text,
              body: text,
              geo: { ...station.geo, lat: station.geo.lat + 0.00002 },
              station: station.id,
            },
            what,
          });
    case "add an item from a file":
      return station === undefined || file === null
        ? null
        : tourDocumentActions.placed({
            object: itemFromFile(
              file.kind,
              file.asset,
              id,
              station,
              posterOf(state, file.asset),
            ),
            what,
          });
    // No step of the tour: the file waits for an item.
    case "bring in a file":
      return null;
    // The files a page offers: those the tour lists as it stands.
    case "add an item with a listed file": {
      const listed = at(state.written?.assets ?? [], to);
      const made = FILE_KINDS.find((k) => MADE_FROM[k] === listed?.kind);
      return listed === undefined || station === undefined || !made
        ? null
        : tourDocumentActions.placed({
            object: itemFromFile(
              made,
              listed,
              id,
              station,
              posterOf(state, listed),
            ),
            what,
          });
    }
    case "delete an item":
      return object === undefined
        ? null
        : tourDocumentActions.deleted({ id: object.id, what });
    case "delete an item of a story":
      return item === undefined
        ? null
        : tourDocumentActions.storyChildDeleted({ child: item.item.id, what });
    case "move an item":
      return object === undefined
        ? null
        : tourDocumentActions.moved({
            object: {
              ...object,
              geo: { ...object.geo, lat: object.geo.lat + 0.00001 * (to + 1) },
            },
            what,
          });
    case "move an item to another station": {
      const target = at(
        stations.filter((s) => s.id !== object?.station),
        to,
      );
      return object === undefined || target === undefined
        ? null
        : tourDocumentActions.childMoved({
            id: object.id,
            to: { place: "station", station: target.id },
            what,
          });
    }
    case "change an item's text":
      return object === undefined
        ? null
        : tourDocumentActions.edited({
            object: {
              ...object,
              // One in four back to the words the file opened with.
              [textField(object)]: to === 0 ? `pin ${object.id}` : text,
            },
            what,
          });
    case "change a story item's text":
      return item === undefined
        ? null
        : tourDocumentActions.stationEdited({
            stationId: item.station.id,
            edit: {
              storyText: {
                block: item.item.id,
                field: textField(item.item),
                value: text,
              },
            },
            what,
          });
    case "move an item into a story": {
      const target = at(stories, to)?.story;
      return object === undefined || target === undefined
        ? null
        : tourDocumentActions.childMoved({
            id: object.id,
            to: { place: "story", story: target.id, index: 0 },
            what,
          });
    }
    case "move an item out of a story":
      return item === undefined
        ? null
        : tourDocumentActions.childMoved({
            id: item.item.id,
            to: { place: "free" },
            what,
          });
    case "add a story":
      return station === undefined
        ? null
        : tourDocumentActions.storyAdded({
            stationId: station.id,
            id: `tale${String(n)}`,
            title: text,
            what,
          });
    case "rename a story":
      return story === undefined
        ? null
        : tourDocumentActions.storyRenamed({
            story: story.id,
            title: text,
            what,
          });
    case "delete a story":
      return story === undefined
        ? null
        : tourDocumentActions.storyDeleted({ story: story.id, what });
    case "add a station":
      return tourDocumentActions.stationAdded({
        at: { lat: 48.6 + 0.002 * n, lon: 9.05, alt: 340 },
        stationId: `s${String(n)}`,
        what,
      });
    case "delete a station":
      return station === undefined
        ? null
        : tourDocumentActions.stationDeleted({ stationId: station.id, what });
    case "move a station":
      return station === undefined
        ? null
        : tourDocumentActions.stationMoved({
            stationId: station.id,
            geo: { ...station.geo, lat: station.geo.lat + 0.0001 * (to + 1) },
            what,
          });
    case "rename a station":
      return station === undefined
        ? null
        : tourDocumentActions.stationEdited({
            stationId: station.id,
            edit: { title: text },
            what,
          });
    case "reorder the stations": {
      const order = stations.map((s) => s.id);
      return order.length < 2
        ? null
        : tourDocumentActions.stationsReordered({
            order: [...order.slice(1), order[0]!],
            what,
          });
    }
    // The page refuses both while a save runs.
    case "undo":
    case "redo":
      return canStep(state) && nextStep(state, kind) !== undefined
        ? kind === "undo"
          ? tourDocumentActions.undone()
          : tourDocumentActions.redone()
        : null;
  }
}

// --- what is compared -------------------------------------------------------

/** A tour as it is compared, one line for each station (in their order), each
 *  story (in its station's order) and each item (free ones have no order; one
 *  in two places has two lines), without the tour's id, which an open mints.
 *  An untitled station that held an item once and holds nothing now
 *  (`emptied`) is left out: a save drops one, the page keeps one added by hand
 *  until then. Throws when no save can write the tour. */
function linesOf(
  tour: TourManifest | null,
  emptied: ReadonlySet<string> = new Set(),
): string[] {
  if (tour === null) return [];
  serializeTourManifest(tour);
  const line = (what: string, content: unknown) =>
    `${what} ${JSON.stringify(content, rounded)}`;
  const kept = tour.stations.filter(
    (s) => s.children.length > 0 || s.title !== undefined || !emptied.has(s.id),
  );
  return kept.flatMap(({ children, geo, ...station }, i) => {
    const stories = tourStories({ children });
    const isStory = new Set<unknown>(stories);
    return [
      line(`station ${String(i)}`, { ...station, geo: inMetres(geo) }),
      ...stories.flatMap(({ children: told, ...story }, k) => [
        line(`story ${String(k)} of ${station.id}`, story),
        ...told.map((c, at) => line(`item in ${story.id} ${String(at)}`, c)),
      ]),
      ...children
        .filter((c) => !isStory.has(c))
        .map((c) => line(`item in ${station.id}`, c))
        .sort(),
    ];
  });
}

const inMetres = <G extends { lat: number; lon: number }>(geo: G): G => ({
  ...geo,
  lat: geo.lat * 111_000,
  lon: geo.lon * 73_000,
});

/** Numbers to a millimetre: an item read back through its station's frame
 *  moves by less; keys in one order, whoever wrote them. */
function rounded(_key: string, value: unknown): unknown {
  if (typeof value === "number") return Math.round(value * 1e3) / 1e3 + 0;
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)),
  );
}

// --- one run ----------------------------------------------------------------

/** Every item of a tour by its id, with its text: once for each place. */
function textsOf(tour: TourManifest | null): Map<string, string[]> {
  const texts = new Map<string, string[]>();
  for (const station of tour?.stations ?? []) {
    const stories = tourStories(station);
    const isStory = new Set<unknown>(stories);
    for (const item of [
      ...station.children.filter((c) => !isStory.has(c)),
      ...stories.flatMap((story) => story.children),
    ]) {
      const own: {
        readonly id: string;
        readonly caption?: string;
        readonly title?: string;
      } = item;
      const text = own[textField(item)] ?? "";
      texts.set(item.id, [...(texts.get(item.id) ?? []), text]);
    }
  }
  return texts;
}

/** What `tour` has of the items that none of `states` had so: an item gone
 *  that stood in all of them, one in two places, or a text none of them had. */
function straysOf(
  tour: TourManifest | null,
  states: readonly (TourManifest | null)[],
): string[] {
  const got = textsOf(tour);
  const were = states.map(textsOf);
  const ids = new Set([got, ...were].flatMap((t) => [...t.keys()]));
  return [...ids].flatMap((id) => {
    const now = got.get(id)?.join(" and ");
    return were.some((t) => t.get(id)?.join(" and ") === now)
      ? []
      : [`${id}: ${now ?? "gone"}`];
  });
}

type Phase = "before a save" | "while it builds" | "after it";

interface Run {
  readonly start: Start;
  readonly before: readonly Step[];
  readonly during: readonly Step[];
  readonly after: readonly Step[];
  /** A second save, with its steps while it builds and after it. */
  readonly again: {
    readonly during: readonly Step[];
    readonly after: readonly Step[];
  } | null;
}

/** The page refuses these while a save runs. */
const STEPS_BACK: ReadonlySet<StepKind> = new Set(["undo", "redo"]);

/** How often each kind of step changed a tour, by phase. */
const counts = new Map<StepKind, Record<Phase, number>>(
  KINDS_OF_STEP.map((kind) => [
    kind,
    { "before a save": 0, "while it builds": 0, "after it": 0 },
  ]),
);

type Disk = MemoryDraftStores["spaces"];

const copyOf = (disk: Disk): Disk =>
  new Map([...disk].map(([key, files]) => [key, new Map(files)]));

/** The ids of the files the page's tour has, used by an item or not. */
const filesOf = (page: DraftPage): ReadonlySet<string> => {
  const { written, addedAssets } = page.state();
  return new Set([...(written?.assets ?? []), ...addedAssets].map((a) => a.id));
};

/** The tour a Restore gives over `disk` once `file` is opened there. */
async function restoredFrom(
  kind: SavingKind,
  disk: Disk,
  file: SavedFile,
): Promise<{
  tour: TourManifest | null;
  offered: boolean;
  files: ReadonlySet<string>;
}> {
  const browser = memoryDraftStores();
  for (const [key, files] of copyOf(disk)) browser.spaces.set(key, files);
  const { page } = await kind.open(browser, file);
  const offered = page.offer() !== "";
  if (offered) await page.restore();
  const tour = page.written();
  const files = filesOf(page);
  page.close();
  return { tour, offered, files };
}

/** The files `saved` lists and holds no bytes of. */
async function filesLacking({ file, tour }: SavedFile): Promise<string[]> {
  const read = await openTourFile(file);
  const names = new Set(read.entries.map((e) => e.filename));
  await read.close();
  return tour.assets.map((a) => a.path).filter((path) => !names.has(path));
}

/** What a closed tab changed in the tour the page showed. */
interface Loss {
  readonly when: string;
  readonly gone: readonly string[];
  readonly instead: readonly string[];
}

function lossOf(
  when: string,
  shown: readonly string[],
  tour: TourManifest | null,
  emptied: ReadonlySet<string>,
): Loss | null {
  const now = linesOf(tour, emptied);
  return now.join() === shown.join()
    ? null
    : {
        when,
        gone: shown.filter((l) => !now.includes(l)),
        instead: now.filter((l) => !shown.includes(l)),
      };
}

/** The first moment at which a closed tab brings back another tour than the
 *  page showed; null when there is none. */
async function firstLoss(
  kind: SavingKind,
  { start, before, during, after, again }: Run,
  exact = false,
): Promise<Loss | null> {
  const tour = startTour(start);
  const opened: SavedFile = { file: await tourFile(tour), tour };
  const browser = memoryDraftStores();
  const { page, save } = await kind.open(browser, opened);
  /** Every file brought in so far. */
  const brought = new Set<string>();
  /** Every station that held an item so far. */
  const held = new Set<string>();
  const seen = () => {
    for (const s of page.written()?.stations ?? []) {
      if (s.children.length > 0) held.add(s.id);
    }
  };
  seen();
  /** The files the next open may read, by what they are. */
  let files: (readonly [string, SavedFile])[] = [["the opened file", opened]];
  const lost = async (
    when: string,
    disk: Disk,
    among = files,
  ): Promise<Loss | null> => {
    const shown = linesOf(page.written(), held);
    const got = await Promise.all(
      among.map(async ([name, file]) => ({
        name,
        file,
        ...(await restoredFrom(kind, disk, file)),
      })),
    );
    const loose = [...brought].filter(() => kind.keepsLoose);
    for (const { name, file, tour: restored, offered, files } of got) {
      const loss = lossOf(`${when}, then ${name}`, shown, restored, held);
      if (loss !== null) return loss;
      const gone = loose.filter((id) => !files.has(id));
      if (gone.length > 0) {
        return { when: `${when}, then ${name}: files`, gone, instead: [] };
      }
      const inFile = new Set(file.tour.assets.map((a) => a.id));
      const same =
        linesOf(file.tour).join() === linesOf(page.written()).join() &&
        loose.every((id) => inFile.has(id));
      if (offered && same) {
        return {
          when: `${when}, then ${name}: an offer of what it has`,
          gone: [],
          instead: [],
        };
      }
    }
    return null;
  };
  let first = true;
  /** The tour at the running save's start and after each step since. */
  let states: (TourManifest | null)[] = [];
  let saves = 0;
  let n = 0;
  /** The step made: of its kind or, where nothing there can take that one, of
   *  the next kind that changes the tour (an exact run: of its kind alone). */
  const made = async (step: Step): Promise<StepKind | undefined> => {
    const from = KINDS_OF_STEP.indexOf(step.kind);
    const kinds = [
      ...KINDS_OF_STEP.slice(from),
      ...KINDS_OF_STEP.slice(0, from),
    ];
    for (const kind of exact ? [step.kind] : kinds) {
      let file: BroughtIn | null = null;
      if (kind === "add an item from a file" || kind === "bring in a file") {
        const what = at(FILE_KINDS, step.to)!;
        file = { kind: what, asset: await page.bring(what) };
        brought.add(file.asset.id);
        if (kind === "bring in a file") return kind;
      }
      const action = actionOf({ ...step, kind }, page, n, file);
      if (action === null) continue;
      const was = page.state().revision;
      await page.act(action);
      if (page.state().revision !== was) return kind;
    }
    return undefined;
  };
  const take = async (steps: readonly Step[], phase: Phase) => {
    for (const step of steps) {
      n += 1;
      const kind = await made(step);
      if (kind === undefined) {
        if (exact) throw new Error(`"${step.kind}" changed nothing`);
        continue;
      }
      seen();
      states.push(page.written());
      counts.get(kind)![phase] += 1;
      const found = await lost(
        `${phase}: ${kind} (step ${String(n)})`,
        browser.spaces,
      );
      if (found !== null) return found;
    }
    return null;
  };
  const saved = async (meantime: readonly Step[], later: readonly Step[]) => {
    if (kind.needsWork && !hasWork(page)) return null;
    let land = (): void => undefined;
    builds.set(
      page.session,
      new Promise((resolve) => {
        land = resolve;
      }),
    );
    let handedAt = 0;
    const disks: Disk[] = [];
    const saving = save(() => {
      handedAt = disks.length;
    });
    saving.catch(() => undefined);
    states = [page.written()];
    const meanwhile = await take(meantime, "while it builds");
    // The disk before each write of the landing: the file is not handed
    // over before the document has it.
    browser.beforeChange = () => {
      disks.push(copyOf(browser.spaces));
    };
    const shown = linesOf(page.written(), held);
    land();
    const file = await saving;
    await flush(browser);
    browser.beforeChange = null;
    if (meanwhile !== null) return meanwhile;
    const own = lossOf(
      "on the page as the save lands",
      shown,
      page.written(),
      held,
    );
    if (own !== null) return own;
    const lacks = await filesLacking(file);
    if (lacks.length > 0) {
      return { when: "in the saved file", gone: lacks, instead: [] };
    }
    if (!kind.inPlace) {
      for (const [i, disk] of disks.entries()) {
        const found = await lost(
          `after ${String(i)} write(s) of the landed save`,
          disk,
          files,
        );
        if (found !== null) return found;
      }
    }
    // The file is there while the draft still moves to it or is measured
    // anew. What lands one file at a time may come back half done, but no
    // item is lost, doubled or older than this save.
    for (const [i, disk] of disks.entries()) {
      if (i < handedAt) continue;
      const { tour } = await restoredFrom(kind, disk, file);
      const instead = straysOf(tour, states);
      if (instead.length > 0) {
        const when = `after ${String(i)} write(s) of the landed save, then its file`;
        return { when, gone: [], instead };
      }
    }
    // Every download stays with the creator. The one that gave the tour its id
    // moved the draft to another key: the opened file keeps what it had there,
    // and follows no longer.
    if (kind.inPlace || (first && !start.named)) files = [];
    first = false;
    files = [...files, [`the file of save ${String((saves += 1))}`, file]];
    return (
      (await lost("right after the save", browser.spaces)) ??
      (await take(later, "after it"))
    );
  };
  const found =
    (await take(before, "before a save")) ??
    (await saved(during, after)) ??
    (again === null ? null : await saved(again.during, again.after));
  page.close();
  return found;
}

/** Whether the phone offers its Finish: something is unsaved. */
function hasWork(page: DraftPage): boolean {
  const state = page.state();
  return (
    state.placed.length + state.deleted.length > 0 ||
    tourFieldChanges(state) > 0
  );
}

// --- the runs ---------------------------------------------------------------

const stepArb: fc.Arbitrary<Step> = fc.record({
  // The ones that need an earlier step of their own are drawn more often.
  kind: fc.constantFrom(
    ...KINDS_OF_STEP,
    "undo",
    "redo",
    "redo",
    "add an item with a listed file",
    "add an item with a listed file",
    "change a story item's text",
  ),
  pick: fc.nat(4),
  to: fc.nat(3),
});
const steps = (max: number) => fc.array(stepArb, { maxLength: max });

const runArb: fc.Arbitrary<Run> = fc.record({
  start: fc.record({
    story: fc.boolean(),
    named: fc.boolean(),
    unused: fc.boolean(),
  }),
  before: steps(4),
  during: fc.array(stepArb, { minLength: 1, maxLength: 4 }),
  after: steps(3),
  again: fc.option(fc.record({ during: steps(3), after: steps(2) }), {
    nil: null,
    freq: 2,
  }),
});

/** A sequence once lost, as its steps before a save, while it builds and
 *  after it, then the same for a second save. The items of a tour stand in the
 *  file's order, new ones after them: a, b (and c in the story) or a, c, b. */
const KNOWN: readonly (readonly [string, Run])[] = [
  ...FILE_KINDS.map(
    (kind, i) =>
      [
        `a new ${kind} with its file before a save, another while it builds and after it`,
        run(
          { story: false, named: i % 2 === 0 },
          [`add an item from a file 0 ${String(i)}`],
          [`add an item from a file 1 ${String(i)}`],
          [`add an item from a file 0 ${String(i)}`],
        ),
      ] as const,
  ),
  [
    "an item of the file's story deleted while the save builds",
    run(
      { story: true, named: true },
      ["change an item's text 0 1"],
      ["delete an item of a story"],
    ),
  ],
  [
    "a file no item uses, brought in before a save and while it builds",
    run(
      { story: false, named: false },
      ["bring in a file 0 2", "add an item"],
      ["bring in a file 0 3"],
      ["delete an item"],
    ),
  ],
  [
    "a new picture taken away by an undo after the save that wrote it",
    run(
      { story: false, named: true },
      ["add an item from a file"],
      [],
      ["undo", "redo"],
    ),
  ],
  [
    "a new item in the file's story, taken out while the save builds and given a new text",
    run(
      { story: true, named: true },
      ["add an item", "move an item into a story 2"],
      ["move an item out of a story", "change an item's text 2 1"],
    ),
  ],
  [
    "an item taken out of the file's story, put back while the save builds",
    run(
      { story: true, named: true },
      ["move an item out of a story"],
      ["move an item into a story 2"],
    ),
  ],
  [
    "a new item deleted while the save builds",
    run({ story: true, named: true }, ["add an item"], ["delete an item 2"]),
  ],
  [
    "a new item moved into a story while the save builds, deleted there later",
    run(
      { story: true, named: true },
      ["add an item"],
      ["move an item into a story 2"],
      ["delete an item of a story"],
    ),
  ],
  [
    "a new station deleted while the save builds",
    run(
      { story: false, named: true },
      ["add an item at a new station"],
      ["delete a station 2"],
    ),
  ],
  [
    "a new story deleted while the save builds",
    run({ story: false, named: true }, ["add a story"], ["delete a story"]),
  ],
  [
    "an item edited, and edited again while the save builds",
    run(
      { story: false, named: true },
      ["change an item's text 0 1"],
      ["change an item's text 0 1"],
    ),
  ],
  [
    "an item back at its saved text by an undo after the save",
    run(
      { story: false, named: true },
      ["change an item's text 0 1"],
      [],
      ["change an item's text 0 1", "undo"],
    ),
  ],
  [
    "a station that a save dropped, back by an undo",
    run({ story: false, named: true }, ["delete an item 2"], [], ["undo"]),
  ],
  [
    "a station moved while the save builds, moved back by an undo",
    run({ story: false, named: true }, [], ["move a station 1"], ["undo"]),
  ],
  [
    "an item moved with its station before the save, moved again after it",
    run(
      { story: false, named: true },
      ["move a station 1", "add an item", "undo"],
      [],
      ["move an item 2"],
    ),
  ],
  [
    "a saved story deleted before the next save, the first save's file opened",
    run(
      { story: false, named: true },
      ["add a story"],
      [],
      ["delete a story"],
      { during: [], after: ["rename a station 1"] },
    ),
  ],
  [
    "a station added between two others while the save builds",
    run(
      { story: false, named: true },
      [],
      [
        "reorder the stations",
        "add an item at a new station",
        "reorder the stations",
      ],
    ),
  ],
  [
    "an item with a file nothing used, added while the save builds",
    run(
      { story: false, named: true, unused: true },
      ["add an item"],
      ["add an item with a listed file"],
      ["rename a station 1"],
      { during: ["add an item with a listed file 1"], after: ["undo"] },
    ),
  ],
  [
    "an untitled station added, and nothing else",
    run({ story: false, named: true }, ["add a station"], []),
  ],
];

/** A run from steps written as their kind, then `pick` and `to` (0 each when
 *  left out). */
function run(
  start: Start,
  before: readonly string[],
  during: readonly string[],
  after: readonly string[] = [],
  again: { during: readonly string[]; after: readonly string[] } | null = null,
): Run {
  const read = (lines: readonly string[]): Step[] =>
    lines.map((text) => {
      const [, kind, pick = "0", to = "0"] =
        /^(\D+?)(?: (\d+))?(?: (\d+))?$/.exec(text) ?? [];
      const known = KINDS_OF_STEP.find((k) => k === kind);
      if (known === undefined) throw new Error(`no such step: ${text}`);
      return { kind: known, pick: Number(pick), to: Number(to) };
    });
  return {
    start,
    before: read(before),
    during: read(during),
    after: read(after),
    again:
      again === null
        ? null
        : { during: read(again.during), after: read(again.after) },
  };
}

const RUNS = Number(process.env["DRAFT_SAVE_RUNS"] ?? 7);
const SEED = Number(process.env["DRAFT_SAVE_SEED"] ?? 1);
const SHARDS = [0, 1, 2, 3];
const RUNS_TIMEOUT_MS = Math.max(120_000, RUNS * 10_000);

/** The runs of every page by their names, each made once (`runOnce`). */
const runsMade = new Map<string, Promise<string | undefined>>();

/** `make`'s run on `page`, and what it lost in words: its own test and the
 *  count of the steps made both wait for the one run, whichever of the two
 *  comes first. */
function runOnce(
  page: string,
  name: string,
  make: () => Promise<string | undefined>,
): Promise<string | undefined> {
  const key = `${page}: ${name}`;
  const run = runsMade.get(key) ?? make();
  runsMade.set(key, run);
  return run;
}

const knownRun = (
  [page, kind]: (typeof KINDS)[number],
  [title, known]: (typeof KNOWN)[number],
): Promise<string | undefined> =>
  runOnce(page, title, async () => {
    const loss = await firstLoss(kind, known, true);
    return loss === null ? undefined : JSON.stringify(loss, null, 2);
  });

const randomRuns = (
  [page, kind]: (typeof KINDS)[number],
  shard: number,
): Promise<string | undefined> =>
  runOnce(page, `part ${String(shard)}`, async () => {
    const at = KINDS.findIndex(([other]) => other === page);
    const details = await fc.check(
      fc.asyncProperty(runArb, async (run) => {
        const loss = await firstLoss(kind, run);
        if (loss !== null) throw new Error(JSON.stringify(loss, null, 2));
      }),
      { numRuns: RUNS, seed: SEED * 100 + at * 10 + shard },
    );
    return fc.defaultReportMessage(details);
  });

describe.each(KINDS)("%s: a tab closed around a save", (...page) => {
  // Why: each of these brought back a wrong tour once; the random runs below
  // reach most of them only in some seeds.
  it.concurrent.each(KNOWN)(
    "%s",
    async (...known) => {
      expect(await knownRun(page, known)).toBeUndefined();
    },
    60_000,
  );

  // Why: the known sequences were each found alone. A repair that fits only
  // them leaves the next one open.
  it.concurrent.each(SHARDS)(
    "random steps bring back the tour the page showed last (part %i)",
    async (shard) => {
      expect(await randomRuns(page, shard)).toBeUndefined();
    },
    RUNS_TIMEOUT_MS,
  );
});

// Why: a full disk while a save lands must not go unsaid, nor turn a save that
// worked into a failed one; and the next step makes up for the settings.
describe.each(KINDS)("%s: a save that lands on a full disk", (_name, kind) => {
  it("says that no backup is kept, counts, and backs the rest up with the next step", async () => {
    const tour = startTour({ story: false, named: true });
    const opened: SavedFile = { file: await tourFile(tour), tour };
    const browser = memoryDraftStores();
    const { page, save } = await kind.open(browser, opened);
    const act = tourDocumentActions;
    await page.act(
      act.storyAdded({ stationId: "st-a", id: "tale", title: "T", what: "" }),
    );
    let land = (): void => undefined;
    builds.set(
      page.session,
      new Promise((resolve) => {
        land = resolve;
      }),
    );
    const saving = save(() => undefined);
    await page.act(act.storyDeleted({ story: "tale", what: "" }));
    expect(page.saidNotKept()).toBe(false);
    browser.failPutsOf = /^settings$/;
    land();
    const file = await saving;
    browser.failPutsOf = null;
    expect(page.saidNotKept()).toBe(true);
    expect(page.state().save.error).toBeNull();
    expect(tourStories(file.tour.stations[0]!)).toHaveLength(1);
    await page.act(act.edited({ object: pin("b", "The well"), what: "" }));
    const shown = linesOf(page.written());
    const { tour: restored } = await restoredFrom(kind, browser.spaces, file);
    expect(linesOf(restored)).toEqual(shown);
    page.close();
  });
});

describe.each(KINDS)("%s: a full disk around a save", (_name, kind) => {
  // Why: an item moved into a story stands in the settings record alone. When
  // that record cannot be written, the note that the free item is gone must not
  // be written either, or the item the saved file holds is in neither place.
  // Without an id in the file the save moves the desktop's draft to another
  // key, and the settings are refused there too.
  it.each([
    ["whose file has an id", true],
    ["whose file has no id yet", false],
  ])(
    "an item of a tour %s, moved into a story while the save builds, is never lost, and stays deleted once deleted there",
    async (_what, named) => {
      const tour = startTour({ story: false, named });
      const opened: SavedFile = { file: await tourFile(tour), tour };
      const browser = memoryDraftStores();
      const { page, save } = await kind.open(browser, opened);
      const act = tourDocumentActions;
      const placesOf = (shown: TourManifest | null): string[] =>
        textsOf(shown).get("x") ?? [];
      await page.act(
        act.storyAdded({ stationId: "st-a", id: "tale", title: "T", what: "" }),
      );
      await page.act(
        act.placed({
          object: { ...pin("x", "new", 48.52002), station: "st-a" },
          what: "",
        }),
      );
      let land = (): void => undefined;
      builds.set(
        page.session,
        new Promise((resolve) => {
          land = resolve;
        }),
      );
      const saving = save(() => undefined);
      browser.failPutsOf = /^settings$/;
      await page.act(
        act.childMoved({
          id: "x",
          to: { place: "story", story: "tale", index: 0 },
          what: "",
        }),
      );
      land();
      const file = await saving;
      await flush(browser);
      browser.failPutsOf = null;
      expect(page.saidNotKept()).toBe(true);
      const cut = await restoredFrom(kind, browser.spaces, file);
      expect(placesOf(cut.tour)).toEqual(["new"]);
      // The disk has room again: the next step writes the story, and the item
      // deleted there comes back in neither place.
      await page.act(act.storyChildDeleted({ child: "x", what: "" }));
      const after = await restoredFrom(kind, browser.spaces, file);
      expect(placesOf(after.tour)).toEqual([]);
      page.close();
    },
  );
});

// Why: every kind that can be added has a record of its own and four have a
// file besides; the random steps add only some of them, and none fails a save.
describe("the phone page: an item of each kind around a Finish", () => {
  const FILES: readonly string[] = FILE_KINDS;

  /** The phone's page with its save held: `end` lets it go on, or fail. */
  async function heldFinish() {
    const tour = startTour({ story: false, named: true });
    const opened: SavedFile = { file: await tourFile(tour), tour };
    const browser = memoryDraftStores();
    const page = await openPhone(browser, { saved: opened });
    let end = (_failure?: Error): void => undefined;
    builds.set(
      page.session,
      new Promise((resolve, reject) => {
        end = (failure) => {
          if (failure === undefined) resolve();
          else reject(failure);
        };
      }),
    );
    return {
      opened,
      browser,
      page,
      end: (failure?: Error) => {
        end(failure);
      },
    };
  }

  /** The item and its file are what a Restore over `file` gives, and the
   *  file's bytes go into the next save. */
  async function comesBack(
    browser: MemoryDraftStores,
    file: SavedFile,
    id: string,
    withFile: boolean,
  ): Promise<void> {
    const next = await openPhone(browser, { saved: file });
    expect(next.offer()).not.toBe("");
    await next.restore();
    expect([...textsOf(next.written()).keys()]).toContain(id);
    const { addedAssets } = next.state();
    expect(addedAssets.length > 0).toBe(withFile);
    const saved = await next.finish();
    const { entries } = await openTourFile(saved.file);
    const sizes = new Map(entries.map((e) => [e.filename, e.size]));
    for (const { path } of addedAssets) {
      expect(sizes.get(path), path).toBeGreaterThan(0);
    }
    next.close();
  }

  it.each(ADDED_KINDS)(
    "a new %s and its file outlive a Finish that fails",
    async (kind) => {
      const { opened, browser, page, end } = await heldFinish();
      const id = await page.add(kind);
      void page.finish();
      end(new Error("disk full"));
      await vi.waitFor(() => {
        expect(page.state().save.error).toContain("disk full");
      });
      await flush(browser);
      page.close();
      await comesBack(browser, opened, id, FILES.includes(kind));
    },
    60_000,
  );

  // Why: the page takes no item while the Finish builds, but a file whose
  // picker answers then is taken; and whatever does reach the tour in that
  // time is in no finished file, so the draft alone has it.
  it.each(ADDED_KINDS)(
    "a new %s is refused by the page while the Finish builds; one that reached the tour, and its file, come back beside the finished file",
    async (kind) => {
      const { browser, page, end } = await heldFinish();
      await page.add("sign");
      const saving = page.finish();
      const refused = await page.add(kind);
      expect([...textsOf(page.written()).keys()]).not.toContain(refused);
      const { addedAssets, written } = page.state();
      const station = written!.stations[0]!;
      const item = unplacedItem(
        kind,
        "late",
        addedAssets.find((a) => !a.id.endsWith("-poster")) ?? null,
        addedAssets.find((a) => a.id.endsWith("-poster")),
      );
      await page.act(
        tourDocumentActions.placed({
          object: { ...item, geo: station.geo, station: station.id },
          what: "",
        }),
      );
      end();
      const file = await saving;
      await flush(browser);
      expect([...textsOf(file.tour).keys()]).not.toContain("late");
      page.close();
      await comesBack(browser, file, "late", FILES.includes(kind));
    },
    60_000,
  );
});

// Why: a generator whose steps mostly change nothing would pass on any draft.
// It waits for the runs itself, so that it also holds when it is run alone; a
// loss they find is their own tests' to say.
it(
  "the runs above make every kind of step while a save builds, and undo and redo around it",
  async () => {
    await Promise.allSettled(
      KINDS.flatMap((page) => [
        ...KNOWN.map((known) => knownRun(page, known)),
        ...SHARDS.map((shard) => randomRuns(page, shard)),
      ]),
    );
    const never = [...counts].flatMap(([kind, by]) => {
      const made = STEPS_BACK.has(kind)
        ? by["before a save"] + by["after it"]
        : by["while it builds"];
      return made > 0 ? [] : [kind];
    });
    expect(never).toEqual([]);
  },
  RUNS_TIMEOUT_MS,
);
