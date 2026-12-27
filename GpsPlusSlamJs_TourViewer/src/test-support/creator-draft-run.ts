/**
 * A phone page over the fake disk, and what a creator would find of it at the
 * next open: the one bed of the tests of edits made around "Delete it"
 * (`creator-draft-claims.test.ts` for the orders somebody thought of,
 * `creator-draft-claims.property.test.ts` for any order). `newRun` takes
 * steps one by one and names what the draft may hold after each. Test-only.
 */
import fc from "fast-check";
import { expect } from "vitest";
import type {
  TourManifest,
  TourObject,
  TourPin,
} from "gps-plus-slam-app-framework/ar/tour-manifest";

import { draftKeyForTour } from "../authoring-draft.js";
import { wireCreatorDraft } from "../creator-draft.js";
import { draftObjectWrites } from "../draft-actions.js";
import {
  CODES_KEY,
  CODES_REJECTED,
  draftEntryOf,
  META_KEY,
  metaRejectedIds,
  objectKey,
  SETTINGS_KEY,
  SETTINGS_REJECTED,
  writeDraftDeletion,
} from "../draft-persistence.js";
import {
  memoryDraftOps,
  memoryDraftStores,
  type MemoryDraftStores,
} from "./memory-draft-stores.js";
import { captionOf, tourOf } from "./tour-of.js";
import {
  createTourViewerSession,
  createTourViewerStore,
} from "../tour-viewer-session.js";
import { createVisitLog } from "../visit-log.js";

export const TOUR = "local-file:00000000000000000000000000000001";
export const OTHER = "local-file:00000000000000000000000000000002";
export const SAVED = "local-file:tour:0123456789abcdef0123456789abcdef";

/** The printed size each tour's creator set, in cm as the field holds it. */
const SIZE_CM: Readonly<Record<string, string>> = {
  [TOUR]: "31",
  [OTHER]: "55",
};

/** No single case may hang: far above what one takes, far below the runner's
 *  own patience with a whole file. */
export const LIMIT_MS = 10_000;

// --- The page --------------------------------------------------------------

type Draft = ReturnType<typeof wireCreatorDraft>;
export interface Code {
  readonly id: string;
  readonly json: string;
}

export const code = (id: string): Code => ({ id, json: `{"code":"${id}"}` });

export function pin(id: string, caption: string): TourPin {
  return {
    id,
    kind: "shortText",
    view: "pin",
    caption,
    createdAtIso: "2026-10-20T00:00:00.000Z",
    geo: { lat: 48.52, lon: 9.05, alt: 340, rotation: [0, 0, 0, 1] },
  };
}

export function photo(id: string, caption: string): TourObject {
  return {
    id,
    kind: "picture",
    view: "plane",
    image: id,
    widthM: 1,
    caption,
    imageAsset: {
      id,
      path: `content/${id}.jpg`,
      kind: "image",
      width: 4,
      height: 3,
    },
    createdAtIso: "2026-10-20T00:00:00.000Z",
    geo: { lat: 48.5201, lon: 9.05, alt: 340, rotation: [0, 0, 0, 1] },
  };
}

export const jpeg = (text: string) => new Blob([text], { type: "image/jpeg" });

/** The file both tours open from: one object of its own, no draft in it. */
export const FILE = tourOf([pin("hosted", "hosted")]);

function element() {
  const listeners: [type: string, listener: () => void][] = [];
  const fire = (type: string): void => {
    for (const [of, listener] of listeners) if (of === type) listener();
  };
  const field = {
    hidden: true,
    disabled: false,
    textContent: "",
    value: "",
    addEventListener: (type: string, listener: () => void) => {
      listeners.push([type, listener]);
    },
    click: () => fire("click"),
    /** What a person types, the text before it gone. A `value` set without
     *  this is the page's own doing, which tells no listener. */
    type: (text: string) => {
      field.value = text;
      fire("input");
    },
  };
  return field;
}

/** Turns of the event loop without any work on the disk. */
const QUIET_TURNS = 100;
/** Turns after which a disk that still works is taken to be in a loop. */
const MOST_TURNS = 20_000;

/**
 * Until the disk has stopped changing, counted in turns of the event loop:
 * this fake disk waits for promises and blobs only. The shared `settle` waits
 * with timers as well, for work not done here (a digest, a real file), and
 * each costs 15 ms on Windows: with the hundreds of waits here, minutes.
 */
export async function flush(): Promise<void> {
  let seen = memoryDraftOps();
  let quiet = 0;
  for (let turn = 0; quiet < QUIET_TURNS; turn += 1) {
    if (turn > MOST_TURNS) throw new Error("the disk never came to rest");
    await new Promise((resolve) => setImmediate(resolve));
    const now = memoryDraftOps();
    quiet = now === seen ? quiet + 1 : 0;
    seen = now;
  }
}

/** One page: it can open one tour after another, as the real one does. */
export function newPage(disk: Pick<MemoryDraftStores, "open">) {
  const ctx = createTourViewerSession(createTourViewerStore());
  const dom = {
    sizeInput: element(),
    draftOffer: element(),
    draftOfferText: element(),
    draftRestore: element(),
    draftDismiss: element(),
    draftDiscard: element(),
  };
  /** The page keeps every code it measured or got back, as the real one
   *  does until a hosted file holds it. */
  const codes = {
    inHand: null as Code | null,
    kept: new Map<string, Code>(),
    restored: [] as Code[],
  };
  const draft: Draft = wireCreatorDraft({
    ctx,
    dom: dom as never,
    openDraftStore: disk.open,
    visitLog: createVisitLog(),
    codes: {
      inHand: () => codes.inHand,
      restoreInHand: () => false,
      restoreLevels: (levels: readonly Code[]) => {
        codes.restored.push(...levels);
        for (const level of levels) codes.kept.set(level.id, level);
      },
      notHosted: () => [...codes.kept.values()],
    },
    wizard: { revealStep: () => undefined },
    sessionLive: () => false,
    syncPreviews: () => undefined,
    render: () => undefined,
  });
  // As the page wires it: every change of the document is written, and what
  // a Restore puts there is one.
  ctx.tourDocument.follow({
    ...draftObjectWrites(draft),
    saveSettings: (settings) => draft.saveSettings(settings),
    settingsUnsaved: () => draft.settingsUnsaved(),
    saveCodes: (record) => draft.saveCodes(record),
  });
  const close = (): void => {
    draft.reset();
    ctx.tourDocument.close();
    codes.inHand = null;
    codes.kept.clear();
    // The field now belongs to whatever comes next. A late write that reads
    // it would give the closed tour a foreign size.
    dom.sizeInput.value = "99";
  };
  return {
    ctx,
    dom,
    draft,
    codes,
    close,
    /** `sizeCm` is what the size field shows by then; the default is the
     *  tour's own size, as if the creator had set it. */
    open: (
      url: string,
      file: TourManifest = FILE,
      sizeCm: string = SIZE_CM[url.trim()] ?? "20",
    ): void => {
      close();
      dom.sizeInput.value = sizeCm;
      ctx.tourDocument.open(file);
      draft.present(url);
    },
    offers: () => !dom.draftOffer.hidden,
    /** The page takes edits: nothing is being read, asked or deleted. */
    takesEdits: () => draft.readyForAr(),
    saveCode: (id: string): Promise<boolean> => {
      codes.inHand = code(id);
      codes.kept.set(id, codes.inHand);
      return draft.saveCodes({
        level: codes.inHand,
        levels: [...codes.kept.values()],
      });
    },
    saveTitle: (title: string): Promise<boolean> =>
      draft.saveSettings({ needsNoGps: false, details: { title } }),
  };
}
export type Page = ReturnType<typeof newPage>;

// --- The disk --------------------------------------------------------------

export function filesOf(disk: MemoryDraftStores, url: string) {
  return disk.spaces.get(draftKeyForTour(url)) ?? new Map<string, never>();
}

/** What the tests read in a draft's meta. */
export interface Meta {
  tourUrl: string;
  sizeM: number;
  rejected?: string[];
}

export function metaOf(disk: MemoryDraftStores, url: string): Meta {
  return JSON.parse(filesOf(disk, url).get(META_KEY) as string) as Meta;
}

/** What a creator finds in the tour after taking the offer. */
export interface Found {
  /** Each object's text, by id, the file's own object among them. */
  objects: Record<string, string | undefined>;
  deleted: readonly string[];
  title: string | undefined;
  codes: string[];
  photo: string | null;
}

/** Nothing but the file itself. */
export const NOTHING: Found = {
  objects: { hosted: "hosted" },
  deleted: [],
  title: undefined,
  codes: [],
  photo: null,
};

/**
 * The tour as a new page finds it, on a copy of the disk. The first open is
 * left unanswered: what an open does on its own must not change the offer.
 */
export async function nextOpen(
  disk: MemoryDraftStores,
  url = TOUR,
  file = FILE,
): Promise<Found> {
  const page = newPage(copyOf(disk));
  page.open(url, file);
  await flush();
  page.open(url, file);
  await flush();
  return found(page);
}

/**
 * The same with ONE open. An open states the meta itself, so files left
 * without one are found by the second open: only this shows that the first
 * offered nothing.
 */
export async function firstOpen(
  disk: MemoryDraftStores,
  url = TOUR,
): Promise<Found> {
  const page = newPage(copyOf(disk));
  page.open(url);
  await flush();
  return found(page);
}

export function copyOf(disk: MemoryDraftStores): MemoryDraftStores {
  const copy = memoryDraftStores();
  for (const [key, files] of disk.spaces) copy.spaces.set(key, new Map(files));
  return copy;
}

/** What `page` holds once its offer, if there is one, is taken. */
export async function found(page: Page): Promise<Found> {
  if (page.offers()) page.dom.draftRestore.click();
  const picture = page.ctx.tourDocument.pictureOf("ph");
  return {
    objects: Object.fromEntries(
      page.ctx.tourDocument
        .objects()
        .map(({ object }) => [object.id, captionOf(object)]),
    ),
    deleted: page.ctx.tourDocument.deleted(),
    title: page.ctx.tourDocument.state().details.title,
    codes: page.codes.restored.map((c) => c.id).sort(),
    photo: picture === undefined ? null : await picture.text(),
  };
}

const workOf = (whose: string): Found => ({
  objects: {
    hosted: `hosted ${whose}`,
    a: `a ${whose}`,
    b: `b ${whose}`,
    ph: `ph ${whose}`,
  },
  deleted: [],
  title: titleOf(whose),
  codes: [whose],
  photo: `JPEG ${whose}`,
});
const titleOf = (whose: string): string =>
  `${whose[0]!.toUpperCase()}${whose.slice(1)} title`;
export const OLD_WORK: Found = workOf("old");
/** What the saved file's own draft holds, where a test tells the two apart. */
export const SAVED_WORK: Found = workOf("saved");

/** Leaves a draft with one of everything on the disk, written by a page. */
async function leaveDraft(
  disk: MemoryDraftStores,
  url: string,
  whose = "old",
): Promise<void> {
  const page = newPage(disk);
  page.open(url);
  await flush();
  const { draft } = page;
  await Promise.all([
    draft.writeObject(pin("hosted", `hosted ${whose}`)),
    draft.writeObject(pin("a", `a ${whose}`)),
    draft.writeObject(pin("b", `b ${whose}`)),
    draft.writeObject(photo("ph", `ph ${whose}`), jpeg(`JPEG ${whose}`)),
    page.saveTitle(titleOf(whose)),
    page.saveCode(whose),
    draft.saveMeta(),
  ]);
  page.close();
  await flush();
}

/** What `leaveDraft` leaves, written once per tour and copied from then on. */
const leftDrafts = new Map<string, ReadonlyMap<string, string | Blob>>();

export async function diskWithDraft(
  ...urls: string[]
): Promise<MemoryDraftStores> {
  const disk = memoryDraftStores();
  for (const url of urls.length === 0 ? [TOUR] : urls) {
    if (!leftDrafts.has(url)) {
      const first = memoryDraftStores();
      await leaveDraft(first, url);
      leftDrafts.set(url, filesOf(first, url));
    }
    disk.spaces.set(draftKeyForTour(url), new Map(leftDrafts.get(url)));
  }
  return disk;
}

/** `SAVED_WORK`'s files, written once. */
let savedDraft: ReadonlyMap<string, string | Blob> | null = null;

/** The opened tour's draft, and another one that is already in the folder of
 *  the file a Finish will save. */
export async function diskWithTwoDrafts(): Promise<MemoryDraftStores> {
  const disk = await diskWithDraft();
  if (savedDraft === null) {
    const first = memoryDraftStores();
    await leaveDraft(first, SAVED, "saved");
    savedDraft = filesOf(first, SAVED);
  }
  disk.spaces.set(draftKeyForTour(SAVED), new Map(savedDraft));
  return disk;
}

/** Everything but the meta: the sweeps and the edits behind them. */
export const NOT_META = /^(?!meta$)/;

/** The objects' records only: a tour opened again can finish its read. */
export const OBJECTS = new RegExp(`^${objectKey("")}`);

export function holdAllButMeta(disk: MemoryDraftStores): void {
  disk.holdRemovesOf = NOT_META;
  disk.holdPutsOf = NOT_META;
}

/** Opens the tour and answers "Delete it". */
export async function openAndDelete(page: Page, url = TOUR): Promise<void> {
  page.open(url);
  await flush();
  expect(page.offers()).toBe(true);
  page.dom.draftDiscard.click();
  await flush();
  expect(page.offers()).toBe(false);
}

/** As above, but the deletion itself (one meta write) landed and all the
 *  sweeping is held, so each edit made now waits behind a sweep. */
export async function deleteWithSweepHeld(
  disk: MemoryDraftStores,
  page: Page,
  url = TOUR,
): Promise<void> {
  page.open(url);
  await flush();
  expect(page.offers()).toBe(true);
  holdAllButMeta(disk);
  page.dom.draftDiscard.click();
  await flush();
  expect(page.offers()).toBe(false);
}

/** `promise`, or a failure that says which wait never ended. */
export async function within<T>(promise: Promise<T>, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${what} never ended`));
    }, LIMIT_MS / 2);
  });
  try {
    return await Promise.race([promise, late]);
  } finally {
    clearTimeout(timer);
  }
}

export function expectMetaKept(disk: MemoryDraftStores, url = TOUR): void {
  expect(metaOf(disk, url)).toMatchObject({
    tourUrl: url,
    sizeM: Number(SIZE_CM[url]) / 100,
  });
}

// --- The kinds of edit -----------------------------------------------------

interface Kind {
  /** Makes the edit; settles with what the draft says about it. */
  edit: (page: Page) => Promise<boolean>;
  /** What the edit alone leaves of the deleted draft. */
  left: Partial<Found>;
}

export const KINDS: Record<string, Kind> = {
  "an object": {
    edit: ({ draft }) => draft.writeObject(pin("a", "a new")),
    left: { objects: { ...NOTHING.objects, a: "a new" } },
  },
  "a photo": {
    edit: ({ draft }) =>
      draft.writeObject(photo("ph", "ph new"), jpeg("JPEG new")),
    left: { objects: { ...NOTHING.objects, ph: "ph new" }, photo: "JPEG new" },
  },
  "a deletion": {
    edit: ({ draft }) =>
      draft.write("hosted", (store) => writeDraftDeletion(store, "hosted")),
    left: { objects: {}, deleted: ["hosted"] },
  },
  "the settings": {
    edit: (page) => page.saveTitle("New title"),
    left: { title: "New title" },
  },
  "the codes": {
    edit: (page) => page.saveCode("new"),
    left: { codes: ["new"] },
  },
};
export const KIND_NAMES = Object.keys(KINDS);

export const leftBy = (name: string): Found => ({
  ...NOTHING,
  ...KINDS[name]!.left,
});

export const EVERY_EDIT_LEFT: Found = {
  objects: { a: "a new", ph: "ph new" },
  deleted: ["hosted"],
  title: "New title",
  codes: ["new"],
  photo: "JPEG new",
};

export const editAll = async (page: Page): Promise<boolean> =>
  (await Promise.all(KIND_NAMES.map((name) => KINDS[name]!.edit(page)))).every(
    Boolean,
  );

// --- Any order -------------------------------------------------------------

/** What is watched: three objects of the draft (one with a picture), the
 *  file's own object, the settings and the codes. */
const THINGS = ["a", "b", "ph", "hosted", "title", "code"] as const;
type Thing = (typeof THINGS)[number];
/** Those of which there is one version at a time; the codes are a set. */
const SINGLES = ["a", "b", "ph", "hosted", "title"] as const;
type Single = (typeof SINGLES)[number];

/** Which files of a folder a hold or a fault takes: writes, removals. Only a
 *  read of the listing can fail. */
const FILES = {
  everything: [/./, /./],
  "the meta": [/^meta$/, null],
  "the objects": [OBJECTS, OBJECTS],
  "all but the meta": [NOT_META, NOT_META],
  "the codes": [/^codes$/, /^codes$/],
  "the listing": [/^the listing$/, null],
} as const;
type What = keyof typeof FILES;

type Step =
  | { do: "open"; url: string }
  | { do: "close" }
  | { do: "answer"; with: "delete" | "dismiss" | "restore" }
  | { do: "edit"; thing: Thing; removes: boolean }
  | { do: "move" }
  | { do: "hold"; what: What }
  | { do: "release"; lands: boolean }
  | {
      do: "fail";
      op: "reads" | "writes";
      what: What;
      times: number;
      after: number;
    }
  | { do: "mend" }
  | { do: "wait" };

const anyFiles = fc.constantFrom(...(Object.keys(FILES) as What[]));
const steps = {
  open: fc.record({
    do: fc.constant("open" as const),
    url: fc.constantFrom(TOUR, TOUR, OTHER, SAVED),
  }),
  answer: fc.record({
    do: fc.constant("answer" as const),
    with: fc.constantFrom(
      "delete" as const,
      "delete" as const,
      "dismiss" as const,
      "restore" as const,
    ),
  }),
  edit: fc.record({
    do: fc.constant("edit" as const),
    thing: fc.constantFrom(...THINGS),
    removes: fc.boolean(),
  }),
  hold: fc.record({ do: fc.constant("hold" as const), what: anyFiles }),
  release: fc.record({
    do: fc.constant("release" as const),
    lands: fc.constantFrom(true, true, true, false),
  }),
  fail: fc.record({
    do: fc.constant("fail" as const),
    op: fc.constantFrom("reads" as const, "writes" as const),
    what: anyFiles,
    times: fc.constantFrom(1, 1, Infinity),
    after: fc.constantFrom(0, 0, 0, 1, 2),
  }),
};
const anyStep: fc.Arbitrary<Step> = fc.oneof(
  { weight: 4, arbitrary: steps.open },
  { weight: 1, arbitrary: fc.constant<Step>({ do: "close" }) },
  { weight: 5, arbitrary: steps.answer },
  { weight: 8, arbitrary: steps.edit },
  { weight: 2, arbitrary: fc.constant<Step>({ do: "move" }) },
  { weight: 2, arbitrary: steps.hold },
  { weight: 3, arbitrary: steps.release },
  { weight: 2, arbitrary: steps.fail },
  { weight: 2, arbitrary: fc.constant<Step>({ do: "mend" }) },
  { weight: 1, arbitrary: fc.constant<Step>({ do: "wait" }) },
);

/** An open whose reads fail, and what the creator does with it: steps that
 *  rarely follow each other by chance. */
const badOpen: fc.Arbitrary<Step[]> = fc
  .tuple(steps.fail, steps.open, steps.answer, steps.edit)
  .map(([fail, open, answer, edit]) => [
    { ...fail, op: "reads" },
    open,
    { do: "wait" },
    answer,
    edit,
    { do: "release", lands: true },
  ]);
/** A move that fails, and an edit after it. */
const badMove: fc.Arbitrary<Step[]> = fc
  .tuple(steps.fail, steps.edit)
  .map(([fail, edit]) => [fail, { do: "move" }, { do: "wait" }, edit]);
export const anySteps: fc.Arbitrary<Step[]> = fc
  .array(
    fc.oneof(
      { weight: 30, arbitrary: anyStep.map((step) => [step]) },
      { weight: 2, arbitrary: badOpen },
      { weight: 1, arbitrary: badMove },
    ),
    { minLength: 6, maxLength: 20 },
  )
  .map((parts) => parts.flat());

export interface Fault {
  of: RegExp;
  times: number;
  after?: number;
}

/** `disk` failing the next `times` reads or writes of the files `of`, once
 *  `after` of them went well. */
export function failing(disk: Pick<MemoryDraftStores, "open">) {
  const none: Fault = { of: /./, times: 0 };
  const faults = { reads: { ...none }, writes: { ...none } };
  const opened: { used: boolean }[] = [];
  /** The entries of each folder that a read failed for, and the whole records
   *  that landed there, in order. */
  const log: {
    what: "unread" | "landed";
    folder: string;
    entry: string;
    /** The place in `opened` of the folder it went through. */
    through: number;
  }[] = [];
  const fails = (op: keyof typeof faults, key: string): boolean => {
    const fault = faults[op];
    if (fault.times === 0 || !fault.of.test(key)) return false;
    if ((fault.after ?? 0) > 0) {
      fault.after = fault.after! - 1;
      return false;
    }
    fault.times -= 1;
    return true;
  };
  const read = <T>(
    key: string,
    get: () => Promise<T>,
    failed: () => void,
  ): Promise<T> => {
    if (!fails("reads", key)) return get();
    failed();
    return Promise.reject(
      new DOMException("the read failed", "NotReadableError"),
    );
  };
  return {
    faults,
    mend: () => {
      faults.reads.times = 0;
      faults.writes.times = 0;
    },
    /** Every folder opened, in order, and whether it was read or written. */
    opened,
    log,
    open: async (key: string) => {
      const store = await disk.open(key);
      const one = { used: false };
      const through = opened.push(one) - 1;
      /** The whole record read last: a read of the meta after it asks whether
       *  the record is rejected, and costs it when it fails. */
      let whole: string | undefined;
      const readFile = <T>(k: string, get: () => Promise<T>): Promise<T> => {
        const costs =
          k === META_KEY
            ? whole
            : k.startsWith("base:")
              ? undefined
              : draftEntryOf(k);
        whole = k === SETTINGS_KEY || k === CODES_KEY ? costs : undefined;
        return read(k, get, () => {
          if (costs !== undefined)
            log.push({ what: "unread", folder: key, entry: costs, through });
        });
      };
      const used = <T>(run: () => Promise<T>): Promise<T> => {
        one.used = true;
        return run();
      };
      return {
        ...store,
        getText: (k: string) => used(() => readFile(k, () => store.getText(k))),
        getBlob: (k: string) => used(() => readFile(k, () => store.getBlob(k))),
        keys: () =>
          used(() =>
            read(
              "the listing",
              () => store.keys(),
              () => undefined,
            ),
          ),
        put: (k: string, data: unknown) =>
          used(async () => {
            if (fails("writes", k)) return false;
            const landed = await store.put(k, data as string);
            if (landed && (k === SETTINGS_KEY || k === CODES_KEY))
              log.push({
                what: "landed",
                folder: key,
                entry: draftEntryOf(k)!,
                through,
              });
            return landed;
          }),
      };
    },
  };
}

/**
 * `disk`, watching for a change of a file the page had not seen: one that
 * takes the place of a record it neither read since the tour was opened nor
 * wrote. The creator was never offered what goes, and no later open can show
 * it. A move brings the other folder's version of a record, so a file that is
 * the same there may take the place of one, but for the codes, which a move
 * adds to; and what stands there too is not gone (a move that broke off leaves
 * such copies).
 *
 * In a folder a move leads to, only the two whole records are watched. What is
 * watched must not be marked as deleted unseen either: "Delete it" is no word
 * about a record that nobody was offered.
 *
 * An object that landed while its folder had no meta is no version of a draft:
 * no open offers it, and the page told its edit as failed.
 */
function watching(disk: MemoryDraftStores) {
  const WHOLE = [SETTINGS_KEY, CODES_KEY];
  const RECORD = /^(object|deleted):/;
  /** What each open knows of each file: its text when last read or written. */
  const known = new Map<string, unknown>();
  const unseen: string[] = [];
  /** The texts of the objects that landed in a folder without a meta. */
  const loose = new Map<string, unknown>();
  let open = { nr: 0, folder: "" };
  return {
    /** What went without having been seen. */
    unseen,
    /** The page opens `url`: it knows nothing yet. */
    opens: (url: string) => {
      open = { nr: open.nr + 1, folder: draftKeyForTour(url) };
    },
    open: async (folder: string) => {
      const { nr } = open;
      const own = open.folder === folder;
      const store = await disk.open(folder);
      const textOf = (key: string) => disk.spaces.get(folder)?.get(key);
      const at = (key: string) => `${folder} ${key}`;
      const name = (key: string) => `${nr} ${at(key)}`;
      const know = (key: string) => known.set(name(key), textOf(key));
      const isUnseen = (key: string): boolean => {
        const watched =
          WHOLE.includes(key) ||
          (own && RECORD.test(key) && loose.get(at(key)) !== textOf(key));
        const text = textOf(key);
        return watched && text !== undefined && known.get(name(key)) !== text;
      };
      /** Whether another folder has the same entry with the text `text` tells
       *  for one of its files: the version that goes is not the last one, or
       *  a move brought the one that takes its place. */
      const isElsewhere = (
        key: string,
        text: (file: string) => unknown,
      ): boolean =>
        [...disk.spaces].some(
          ([other, files]) =>
            other !== folder &&
            [...files].some(
              ([k, there]) =>
                draftEntryOf(k) === draftEntryOf(key) && text(k) === there,
            ),
        );
      return {
        ...store,
        getText: async (key: string) => {
          const text = await store.getText(key);
          know(key);
          return text;
        },
        keys: async () => {
          const keys = await store.keys();
          // A deletion says all it has to say by being there.
          for (const key of keys) if (key.startsWith("deleted:")) know(key);
          return keys;
        },
        put: async (key: string, data: string | Blob) => {
          const brought = (k: string) => (k === key ? data : textOf(k));
          if (
            isUnseen(key) &&
            (key === CODES_KEY || !isElsewhere(key, brought)) &&
            !isElsewhere(key, textOf)
          ) {
            unseen.push(`${folder}: ${key} was replaced unseen`);
          }
          const rejects = (): Promise<string[]> =>
            key === META_KEY ? metaRejectedIds(store) : Promise.resolve([]);
          const before = await rejects();
          const landed = await store.put(key, data);
          const after = await rejects();
          for (const file of disk.spaces.get(folder)?.keys() ?? []) {
            const id = draftEntryOf(file);
            if (
              id !== undefined &&
              after.includes(id) &&
              !before.includes(id) &&
              isUnseen(file) &&
              !isElsewhere(file, textOf)
            ) {
              unseen.push(`${folder}: ${file} was deleted unseen`);
            }
          }
          if (landed) known.set(name(key), data);
          if (landed && textOf(META_KEY) === undefined)
            loose.set(at(key), data);
          return landed;
        },
        remove: async (key: string) => {
          const id = draftEntryOf(key);
          if (isUnseen(key) && !isElsewhere(key, textOf)) {
            const rejected = await metaRejectedIds(store);
            if (id === undefined || !rejected.includes(id)) {
              unseen.push(`${folder}: ${key} was removed unseen`);
            }
          }
          await store.remove(key);
        },
      };
    },
  };
}

/** What happened to the drafts, in the order the page was asked for it, and
 *  what the page said about it: true (done), false (not done), or null
 *  (nothing said: still running, or the tour closed before the answer). */
type Told = { said: boolean | null };
type Event =
  /** `unread`: the entries of the draft whose read failed. */
  | { kind: "opened"; url: string; unread: Set<string> }
  | ({ kind: "edit"; url: string; thing: Thing; text: string } & Told)
  /** `foreign`: the whole records of the folder that no move of this visit
   *  had replaced by then, where one broke off: the other draft's own. */
  | ({ kind: "deleted"; url: string; foreign: ReadonlySet<string> } & Told)
  | ({ kind: "moved"; from: string; to: string } & Told);

/** What the next open may show of a thing. Undefined: nothing but the file's
 *  own. More than one only where nobody was told how it ended. */
type May = ReadonlySet<string | undefined>;
interface Codes {
  /** Every code that may be there. */
  may: ReadonlySet<string>;
  /** The codes that must be: all of one of these. More than one only where
   *  nobody was told how it ended. */
  must: readonly ReadonlySet<string>[];
}
interface Folder {
  things: Record<Single, May>;
  codes: Codes;
}

/** The entry of the draft that holds `thing`. */
const entryOf = (thing: Single): string =>
  thing === "title" ? SETTINGS_REJECTED : thing;

const ABSENT: May = new Set([undefined]);
const NO_CODE: ReadonlySet<string> = new Set();
const REMOVED = "(removed)";

function eachSingle(may: (thing: Single) => May): Record<Single, May> {
  return Object.fromEntries(SINGLES.map((t) => [t, may(t)])) as Record<
    Single,
    May
  >;
}
const EMPTY: Folder = {
  things: eachSingle(() => ABSENT),
  codes: { may: NO_CODE, must: [NO_CODE] },
};
const draftOf = (whose: string): Folder => ({
  things: {
    a: new Set([`a ${whose}`]),
    b: new Set([`b ${whose}`]),
    ph: new Set([`ph ${whose}`]),
    hosted: new Set([`hosted ${whose}`]),
    title: new Set([titleOf(whose)]),
  },
  codes: { may: new Set([whose]), must: [new Set([whose])] },
});

/** `over` where it has the thing, else what `under` has. */
function laidOver(over: May, under: May): May {
  if (!over.has(undefined)) return over;
  return new Set([...[...over].filter((v) => v !== undefined), ...under]);
}

/** Each of `sets` once. */
function unlike(
  sets: readonly ReadonlySet<string>[],
): readonly ReadonlySet<string>[] {
  return [
    ...new Map(sets.map((s) => [[...s].sort().join(), s] as const)).values(),
  ];
}

/** `before` once the page's codes `pages` were written; `said` as told. */
function codesWritten(
  before: Codes,
  pages: ReadonlySet<string>,
  said: boolean | null,
): Codes {
  return {
    may: new Set([...before.may, ...pages]),
    must:
      said === true
        ? unlike(before.must.map((all) => new Set([...all, ...pages])))
        : before.must,
  };
}

/** `before` once the draft was deleted by a page that holds `pages`: its
 *  own stay, and so do the ones that are not among the `offered`. While they
 *  are written the draft's codes may be offered again, beside them. In a
 *  record that is still the other draft's own (`foreign`) a version of an
 *  offered code may stay as well. */
function codesDeleted(
  before: Codes,
  pages: ReadonlySet<string>,
  offered: ReadonlySet<string>,
  foreign: boolean,
  said: boolean | null,
): Codes {
  const stays = (id: string): boolean => pages.has(id) || !offered.has(id);
  const left = before.must.map((all) => new Set([...all].filter(stays)));
  if (said !== true) {
    return { may: before.may, must: unlike([...before.must, ...left]) };
  }
  const beside = foreign || pages.size > 0 || [...before.may].some(stays);
  return { may: beside ? before.may : NO_CODE, must: unlike(left) };
}

/** What a move of `from` beside `to` leaves: the codes of both. The ones that
 *  were there are never the price of a move, however it ends. */
function codesMoved(from: Codes, to: Codes, said: boolean | null): Codes {
  const both = to.must.flatMap((there) =>
    from.must.map((all) => new Set([...there, ...all])),
  );
  return {
    may: new Set([...from.may, ...to.may]),
    must: unlike(said === true ? both : [...to.must, ...both]),
  };
}

/** What each folder may hold after `events`, by the rules a creator is told:
 *  what was said to be saved is there, what was said to be deleted is not,
 *  and what was said to have failed changed nothing but itself. */
function mayHold(
  start: ReadonlyMap<string, Folder>,
  events: readonly Event[],
): Map<string, Folder> {
  const folders = new Map(start);
  const at = (url: string): Folder => folders.get(url) ?? EMPTY;
  /** What the open tour's offer was made from, once its draft moved. */
  let offered: Folder | null = null;
  let read = EMPTY;
  /** The entries of it that did not read, so that the offer lacks them. */
  let unread: ReadonlySet<string> = new Set();
  /** The codes measured since the tour was opened: each write has them all. */
  let pages = new Set<string>();
  for (const e of events) {
    if (e.kind === "opened") {
      read = at(e.url);
      ({ unread } = e);
      offered = null;
      pages = new Set();
    } else if (e.kind === "edit") {
      const { things, codes } = at(e.url);
      if (e.thing === "code") {
        pages = new Set([...pages, e.text]);
        folders.set(e.url, {
          things,
          codes: codesWritten(codes, pages, e.said),
        });
        continue;
      }
      const before = e.said === true ? [] : [...things[e.thing]];
      folders.set(e.url, {
        things: { ...things, [e.thing]: new Set([...before, e.text]) },
        codes,
      });
    } else if (e.kind === "deleted") {
      if (e.said === false) continue;
      const before = at(e.url);
      const from = offered;
      const things = eachSingle((t) => {
        const had = before.things[t];
        const maybe: May = new Set([...had, undefined]);
        if (e.said === null) return maybe;
        // What the page could not read, or did not bring along, is not what
        // was offered.
        if (unread.has(entryOf(t))) return had;
        if (t === "title" && e.foreign.has(SETTINGS_REJECTED)) return had;
        // A move brought the draft beside one nobody was offered: only what
        // was offered is deleted.
        if (from === null || !from.things[t].has(undefined)) return ABSENT;
        return from.things[t].size > 1 ? maybe : had;
      });
      folders.set(e.url, {
        things,
        codes: codesDeleted(
          before.codes,
          pages,
          unread.has(CODES_REJECTED) ? NO_CODE : (from ?? before).codes.may,
          e.foreign.has(CODES_REJECTED),
          e.said,
        ),
      });
    } else {
      const from = at(e.from);
      const to = at(e.to);
      offered ??= read;
      // One that broke off leaves each thing as the one or the other had it.
      const landed = eachSingle((t) => laidOver(from.things[t], to.things[t]));
      folders.set(e.to, {
        things:
          e.said === true
            ? landed
            : eachSingle((t) => new Set([...landed[t], ...to.things[t]])),
        codes: codesMoved(from.codes, to.codes, e.said),
      });
    }
  }
  return folders;
}

/** The titles that may be refused although nothing failed: the draft moved
 *  beside settings nobody was offered, which one new title would replace. */
function settingsKeptBack(
  start: ReadonlyMap<string, Folder>,
  events: readonly Event[],
): Set<Event> {
  const kept = new Set<Event>();
  let beside = false;
  events.forEach((e, i) => {
    if (e.kind === "opened") beside = false;
    if (e.kind === "moved") {
      const before = mayHold(start, events.slice(0, i));
      const title = (url: string): May =>
        (before.get(url) ?? EMPTY).things.title;
      beside =
        title(e.from).has(undefined) &&
        [...title(e.to)].some((v) => v !== undefined);
    }
    if (e.kind === "edit" && e.thing === "title" && beside) kept.add(e);
  });
  return kept;
}

/** One page on a disk that may hold back or fail, and the log of what the
 *  creator did there and was told. With `two`, the file a Finish saves has a
 *  draft of its own already. */
export async function newRun(two: boolean) {
  const disk = await (two ? diskWithTwoDrafts() : diskWithDraft());
  disk.snapshotBlobs = true;
  const start = new Map([[TOUR, draftOf("old")]]);
  if (two) start.set(SAVED, draftOf("saved"));
  const watched = watching(disk);
  const broken = failing(watched);
  const page = newPage(broken);
  const events: Event[] = [];
  const running: Promise<unknown>[] = [];
  let count = 0;
  let calm = true;
  let open: string | null = null;
  /** What waits for the page's answer, of the open tour. */
  let deletion: Extract<Event, { kind: "deleted" }> | null = null;
  let typed: string[] = [];
  let move: {
    /** The folders opened before it. */
    opened: number;
    result: boolean | null;
    ended: Promise<unknown>;
  } | null = null;
  /** The entries of the open tour's draft that did not read, while it is
   *  still read, and how many folders had been opened before it. */
  let reading: { unread: Set<string>; from: number; folder: string } | null =
    null;
  /** Where the disk's log stood when the open tour's draft moved. */
  let movedAt: number | null = null;
  /** Whether it is unknown which folder the page writes to. */
  let unclear = false;

  const waits = () => page.ctx.store.draftGate.holding();

  /** Lets the page go on and logs what it did meanwhile. */
  async function goOn(): Promise<void> {
    await flush();
    if (open === null) return;
    if (reading !== null) {
      const { unread, from, folder } = reading;
      for (const e of broken.log) {
        if (e.what === "unread" && e.folder === folder && e.through >= from)
          unread.add(e.entry);
      }
      if (page.ctx.store.getState().tourDraft.status !== "reading")
        reading = null;
    }
    if (deletion !== null && !page.dom.draftDiscard.disabled) {
      deletion.said = !page.offers();
      // One tapped before the move is about the draft where it was.
      if (deletion.url === SAVED) deletion.foreign = foreignRecords();
      deletion = null;
    }
    // An edit of the document that waited lands once the draft is decided.
    if (!waits()) {
      for (const text of typed) log("hosted", text, null);
      typed = [];
    }
    const target = move === null ? undefined : broken.opened[move.opened];
    if (move === null || target === undefined) return;
    // The page writes into the saved file's folder from here on, unless it
    // gave the move up before: it could not read what to bring along. A move
    // that broke off later says that the settings are not saved, but so does
    // any settings write that failed: nobody can tell which it was.
    const now = move;
    move = null;
    if (now.result === false && !target.used) {
      if (!page.draft.settingsUnsaved()) return;
      unclear = true;
    }
    const moved: Event = {
      kind: "moved",
      from: open,
      to: SAVED,
      said: now.result,
    };
    events.push(moved);
    running.push(
      now.ended.then(() => {
        moved.said = now.result;
      }),
    );
    open = SAVED;
  }

  /** The whole records of the saved file's folder that the move did not
   *  replace, so far. */
  function foreignRecords(): Set<string> {
    if (movedAt === null) return new Set();
    const landed = broken.log
      .slice(movedAt)
      .filter((e) => e.what === "landed" && e.folder === draftKeyForTour(SAVED))
      .map((e) => e.entry);
    return new Set(
      [SETTINGS_REJECTED, CODES_REJECTED].filter((id) => !landed.includes(id)),
    );
  }

  function log(
    thing: Thing,
    text: string,
    said: boolean | null,
  ): Extract<Event, { kind: "edit" }> {
    const event = { kind: "edit" as const, url: open!, thing, text, said };
    events.push(event);
    return event;
  }

  function edit(thing: Thing, removes: boolean): void {
    count += 1;
    const text = thing === "hosted" && removes ? REMOVED : `${thing}-${count}`;
    // A code is no edit of the document: it is measured with the question
    // open. Before the draft is read, the open writes it.
    const measured =
      thing === "code" &&
      page.ctx.store.getState().tourDraft.status !== "reading";
    if (!page.takesEdits() && !measured) {
      // The creator can still type: it waits for the answer.
      if (thing !== "hosted" || removes || !waits()) return;
      page.ctx.tourDocument.edit(pin("hosted", text), "the text");
      typed.push(text);
      return;
    }
    const event = log(thing, text, null);
    const { draft } = page;
    const write =
      thing === "title"
        ? page.saveTitle(text)
        : thing === "code"
          ? page.saveCode(text)
          : text === REMOVED
            ? draft.write("hosted", (s) => writeDraftDeletion(s, "hosted"))
            : thing === "ph"
              ? draft.writeObject(photo("ph", text), jpeg(`JPEG ${text}`))
              : draft.writeObject(pin(thing, text));
    running.push(
      write.then((ok) => {
        event.said = ok;
      }),
    );
  }

  function answer(how: "delete" | "dismiss" | "restore"): void {
    if (!page.offers() || page.dom.draftDiscard.disabled) return;
    if (how === "delete") {
      deletion = {
        kind: "deleted",
        url: open!,
        said: null,
        foreign: new Set(),
      };
      events.push(deletion);
      page.dom.draftDiscard.click();
      return;
    }
    typed = [];
    if (how === "restore") page.dom.draftRestore.click();
    else page.dom.draftDismiss.click();
  }

  function leave(): void {
    deletion = null;
    typed = [];
    move = null;
    movedAt = null;
    reading = null;
  }

  async function take(step: Step): Promise<void> {
    if (step.do === "open") {
      leave();
      open = step.url;
      watched.opens(step.url);
      const unread = new Set<string>();
      events.push({ kind: "opened", url: step.url, unread });
      reading = {
        unread,
        // The page that closed may still read there, through its own.
        from: broken.opened.length,
        folder: draftKeyForTour(step.url),
      };
      page.open(step.url);
      await goOn();
    } else if (step.do === "close") {
      leave();
      open = null;
      page.close();
    } else if (step.do === "answer") {
      if (open === null) return;
      answer(step.with);
      if (step.with === "delete") await goOn();
    } else if (step.do === "edit") {
      if (open !== null) edit(step.thing, step.removes);
    } else if (step.do === "move") {
      if (open === null || open === SAVED || move !== null) return;
      movedAt = broken.log.length;
      const now = {
        opened: broken.opened.length,
        result: null as boolean | null,
        ended: page.draft.follow(SAVED).then((ok) => {
          now.result = ok;
        }),
      };
      move = now;
      running.push(now.ended);
      await goOn();
    } else if (step.do === "hold") {
      [disk.holdPutsOf, disk.holdRemovesOf] = FILES[step.what];
    } else if (step.do === "fail") {
      calm = false;
      broken.faults[step.op] = {
        of: FILES[step.what][0],
        times: step.times,
        after: step.after,
      };
    } else if (step.do === "mend") {
      broken.mend();
    } else {
      if (step.do === "release") {
        if (!step.lands) calm = false;
        disk.releasePuts(step.lands);
      }
      await goOn();
    }
  }

  /** What is wrong with `url` as a new page finds it. */
  async function wrongWith(url: string, may: Folder): Promise<string[]> {
    const wrong: string[] = [];
    const left = await nextOpen(disk, url);
    const { objects, deleted, title, codes } = left;
    const got: Record<Single, string | undefined> = {
      a: objects["a"],
      b: objects["b"],
      ph: objects["ph"],
      hosted: deleted.includes("hosted")
        ? REMOVED
        : objects["hosted"] === "hosted"
          ? undefined
          : objects["hosted"],
      title,
    };
    for (const thing of SINGLES) {
      const allowed = may.things[thing];
      if (allowed.has(got[thing])) continue;
      wrong.push(
        `${url}: ${thing} is ${got[thing]}, not ${[...allowed].join(" or ")}`,
      );
    }
    const whole = may.codes.must.map((all) => [...all]);
    if (!whole.some((all) => all.every((id) => codes.includes(id)))) {
      wrong.push(
        `${url}: the codes are ${codes.join("+")}, not ${whole.map((all) => all.join("+")).join(" or ")}`,
      );
    }
    for (const id of codes.filter((c) => !may.codes.may.has(c))) {
      wrong.push(`${url}: the deleted code ${id} is back`);
    }
    const caption = objects["ph"];
    if (
      may.things.ph.size === 1 &&
      caption !== undefined &&
      left.photo !== `JPEG ${caption.replace(/^ph /, "")}`
    ) {
      wrong.push(`${url}: ${caption} has the picture ${String(left.photo)}`);
    }
    if (filesOf(disk, url).has(META_KEY)) {
      const meta = metaOf(disk, url);
      const sizes = url === SAVED ? ["31", "55", "20"] : [SIZE_CM[url]];
      if (
        meta.tourUrl !== url ||
        !sizes.some((cm) => meta.sizeM === Number(cm) / 100)
      ) {
        wrong.push(`${url}: the meta is ${JSON.stringify(meta)}`);
      }
    }
    return wrong;
  }

  return {
    take,
    /** What is not as it should be, once everything has run out, or as the
     *  tab closes where it stands. */
    end: async (torn: boolean): Promise<string[]> => {
      if (!torn) {
        broken.mend();
        disk.releasePuts();
        await goOn();
        await within(Promise.all(running), "a write");
        page.close();
        await flush();
      }
      const wrong = [...watched.unseen];
      if (unclear) return wrong;
      if (calm && !torn) {
        const kept = settingsKeptBack(start, events);
        for (const e of events) {
          if (e.kind === "opened" || (kept.has(e) && e.said === false)) {
            continue;
          }
          if (e.said === false) wrong.push(`${e.kind} said not done`);
          // The document's own write tells the page only; nothing failed.
          if (e.kind === "edit") e.said = true;
        }
      }
      const may = mayHold(start, events);
      for (const [url, draft] of may)
        wrong.push(...(await wrongWith(url, draft)));
      return wrong;
    },
    /** How often each kind of event came about, for the test's own proof. */
    seen: () =>
      events.map((e) =>
        e.kind === "opened" ? e.kind : `${e.kind} ${String(e.said)}`,
      ),
  };
}
