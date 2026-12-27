/**
 * Edits made after "Delete it", in every order the page can bring about.
 *
 * Why these tests matter: "Delete it" does not wait for the old files to go.
 * It writes their ids into the draft's meta as rejected and sweeps later. An
 * edit of such an id must take it off that list first. Written without that,
 * the edit is on the disk and hidden at the next open, and then swept: the
 * creator's work is lost with nothing said. Taken off too early or too often,
 * the thing the creator deleted comes back. Both can happen while the tour is
 * closed, opened again, exchanged for another one or saved, since a write may
 * run long after the tap that caused it.
 *
 * Only the exported functions of `creator-draft.ts` and the fake disk are
 * used. What a creator gets is read as a creator reads it: a new page opens
 * the tour on a copy of the disk and takes the offer.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type {
  TourManifest,
  TourObject,
  TourPin,
} from "gps-plus-slam-app-framework/ar/tour-manifest";

import { draftKeyForTour } from "./authoring-draft.js";
import { wireCreatorDraft } from "./creator-draft.js";
import { draftObjectWrites } from "./draft-actions.js";
import {
  CODES_KEY,
  CODES_REJECTED,
  draftEntryOf,
  META_KEY,
  metaRejectedIds,
  objectKey,
  readDraft,
  SETTINGS_KEY,
  SETTINGS_REJECTED,
  writeDraftDeletion,
  writeDraftObject,
  writeDraftVisit,
  removeDraftObject,
} from "./draft-persistence.js";
import {
  memoryDraftOps,
  memoryDraftStores,
  type MemoryDraftStores,
} from "./test-support/memory-draft-stores.js";
import { captionOf, tourOf } from "./test-support/tour-of.js";
import {
  createTourViewerSession,
  createTourViewerStore,
} from "./tour-viewer-session.js";
import { DRAFT_PART_UNREAD } from "./tour-document-draft.js";
import { createVisitLog } from "./visit-log.js";

const TOUR = "local-file:00000000000000000000000000000001";
const OTHER = "local-file:00000000000000000000000000000002";
const SAVED = "local-file:tour:0123456789abcdef0123456789abcdef";

/** The printed size each tour's creator set, in cm as the field holds it. */
const SIZE_CM: Readonly<Record<string, string>> = {
  [TOUR]: "31",
  [OTHER]: "55",
};

/** No single case may hang: far above what one takes, far below the runner's
 *  own patience with a whole file. */
const LIMIT_MS = 10_000;

// --- The page --------------------------------------------------------------

type Draft = ReturnType<typeof wireCreatorDraft>;
interface Code {
  readonly id: string;
  readonly json: string;
}

const code = (id: string): Code => ({ id, json: `{"code":"${id}"}` });

function pin(id: string, caption: string): TourPin {
  return {
    id,
    kind: "shortText",
    view: "pin",
    caption,
    createdAtIso: "2026-10-20T00:00:00.000Z",
    geo: { lat: 48.52, lon: 9.05, alt: 340, rotation: [0, 0, 0, 1] },
  };
}

function photo(id: string, caption: string): TourObject {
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

const jpeg = (text: string) => new Blob([text], { type: "image/jpeg" });

/** The file both tours open from: one object of its own, no draft in it. */
const FILE = tourOf([pin("hosted", "hosted")]);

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
async function flush(): Promise<void> {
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
function newPage(disk: Pick<MemoryDraftStores, "open">) {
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
type Page = ReturnType<typeof newPage>;

// --- The disk --------------------------------------------------------------

function filesOf(disk: MemoryDraftStores, url: string) {
  return disk.spaces.get(draftKeyForTour(url)) ?? new Map<string, never>();
}

/** What the tests read in a draft's meta. */
interface Meta {
  tourUrl: string;
  sizeM: number;
  rejected?: string[];
}

function metaOf(disk: MemoryDraftStores, url: string): Meta {
  return JSON.parse(filesOf(disk, url).get(META_KEY) as string) as Meta;
}

/** What a creator finds in the tour after taking the offer. */
interface Found {
  /** Each object's text, by id, the file's own object among them. */
  objects: Record<string, string | undefined>;
  deleted: readonly string[];
  title: string | undefined;
  codes: string[];
  photo: string | null;
}

/** Nothing but the file itself. */
const NOTHING: Found = {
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
async function nextOpen(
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
async function firstOpen(disk: MemoryDraftStores, url = TOUR): Promise<Found> {
  const page = newPage(copyOf(disk));
  page.open(url);
  await flush();
  return found(page);
}

function copyOf(disk: MemoryDraftStores): MemoryDraftStores {
  const copy = memoryDraftStores();
  for (const [key, files] of disk.spaces) copy.spaces.set(key, new Map(files));
  return copy;
}

/** What `page` holds once its offer, if there is one, is taken. */
async function found(page: Page): Promise<Found> {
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
const OLD_WORK: Found = workOf("old");
/** What the saved file's own draft holds, where a test tells the two apart. */
const SAVED_WORK: Found = workOf("saved");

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

async function diskWithDraft(...urls: string[]): Promise<MemoryDraftStores> {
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
async function diskWithTwoDrafts(): Promise<MemoryDraftStores> {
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
const NOT_META = /^(?!meta$)/;

/** The objects' records only: a tour opened again can finish its read. */
const OBJECTS = new RegExp(`^${objectKey("")}`);

function holdAllButMeta(disk: MemoryDraftStores): void {
  disk.holdRemovesOf = NOT_META;
  disk.holdPutsOf = NOT_META;
}

/** Opens the tour and answers "Delete it". */
async function openAndDelete(page: Page, url = TOUR): Promise<void> {
  page.open(url);
  await flush();
  expect(page.offers()).toBe(true);
  page.dom.draftDiscard.click();
  await flush();
  expect(page.offers()).toBe(false);
}

/** As above, but the deletion itself (one meta write) landed and all the
 *  sweeping is held, so each edit made now waits behind a sweep. */
async function deleteWithSweepHeld(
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
async function within<T>(promise: Promise<T>, what: string): Promise<T> {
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

function expectMetaKept(disk: MemoryDraftStores, url = TOUR): void {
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

const KINDS: Record<string, Kind> = {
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
const KIND_NAMES = Object.keys(KINDS);

const leftBy = (name: string): Found => ({ ...NOTHING, ...KINDS[name]!.left });

const EVERY_EDIT_LEFT: Found = {
  objects: { a: "a new", ph: "ph new" },
  deleted: ["hosted"],
  title: "New title",
  codes: ["new"],
  photo: "JPEG new",
};

const editAll = async (page: Page): Promise<boolean> =>
  (await Promise.all(KIND_NAMES.map((name) => KINDS[name]!.edit(page)))).every(
    Boolean,
  );

// --- The tests -------------------------------------------------------------

describe("the fixture", () => {
  // Why this matters: every test below rests on these two. A draft that never
  // held one of the parts would let its loss or return go unseen.
  it("leaves a draft with one of everything, and Delete it takes all of it", async () => {
    const disk = await diskWithDraft();
    expect(await nextOpen(disk)).toEqual(OLD_WORK);
    expectMetaKept(disk);
    const page = newPage(disk);
    await openAndDelete(page);
    expect(await nextOpen(disk)).toEqual(NOTHING);
    expectMetaKept(disk);
  });

  // Why this matters: the tests below hold the sweep to make an edit wait. If
  // an edit did not wait there, they would test the easy order only.
  it.each(KIND_NAMES)("holds back %s behind the sweep", async (name) => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    await deleteWithSweepHeld(disk, page);
    let done = false;
    const edit = KINDS[name]!.edit(page).then((ok) => {
      done = true;
      return ok;
    });
    await flush();
    expect(done).toBe(false);
    disk.releasePuts();
    expect(await within(edit, "the edit")).toBe(true);
  });
});

/** What the page does between the edit and the write it caused. */
const BETWEEN: Record<
  string,
  (page: Page, disk: MemoryDraftStores) => Promise<void> | void
> = {
  "the page stays": () => undefined,
  "the tour closes": (page) => {
    page.close();
  },
  "the tour closes and opens again": async (page) => {
    page.close();
    page.open(TOUR);
    await flush();
  },
  "the tour opens again and its first meta write waits too": async (
    page,
    disk,
  ) => {
    disk.holdPutsOf = /./;
    page.open(TOUR);
    await flush();
  },
  "the tour opens again and closes again": async (page) => {
    page.open(TOUR);
    await flush();
    page.close();
  },
  "another tour opens": async (page) => {
    page.open(OTHER);
    await flush();
  },
  "another tour opens and this one again": async (page) => {
    page.open(OTHER);
    await flush();
    page.open(TOUR);
    await flush();
  },
  "the other tour opens, closes, and this one opens twice": async (page) => {
    page.open(OTHER);
    page.close();
    page.open(TOUR);
    await flush();
    page.open(TOUR);
    await flush();
  },
};

describe("an edit made after Delete it, whose write still waits", () => {
  // Why this matters: the claim must follow the write to wherever the tour's
  // files are by then. Each row is a tap a creator makes within a second or
  // two on a slow phone.
  describe.each(Object.keys(BETWEEN))("%s", (between) => {
    it.each([...KIND_NAMES, "everything at once"])(
      "keeps %s, and nothing else",
      async (name) => {
        const disk = await diskWithDraft();
        const page = newPage(disk);
        await deleteWithSweepHeld(disk, page);
        const one = KINDS[name];
        const edit = one === undefined ? editAll(page) : one.edit(page);
        await BETWEEN[between]!(page, disk);
        disk.releasePuts();
        expect(await within(edit, "the edit")).toBe(true);
        await flush();
        page.close();
        await flush();

        expect(await nextOpen(disk)).toEqual(
          one === undefined ? EVERY_EDIT_LEFT : leftBy(name),
        );
        expectMetaKept(disk);
      },
      LIMIT_MS,
    );
  });

  // Why this matters: here the reopened page has read the draft while the
  // edit still waited, so its own list rejects the edited thing. Its sweep
  // and its later meta writes must not take the edit after all.
  describe.each([
    "the tour closes and opens again",
    "the tour opens again and closes again",
    "another tour opens and this one again",
    "the other tour opens, closes, and this one opens twice",
  ])("%s, and the new page has read its draft", (between) => {
    it.each(["an object", "a photo", "a deletion"])(
      "keeps %s, and nothing else",
      async (name) => {
        const disk = await diskWithDraft();
        const page = newPage(disk);
        page.open(TOUR);
        await flush();
        disk.holdRemovesOf = OBJECTS;
        page.dom.draftDiscard.click();
        await flush();
        let done = false;
        const edit = KINDS[name]!.edit(page).then((ok) => {
          done = true;
          return ok;
        });
        await BETWEEN[between]!(page, disk);
        await flush();
        expect(done).toBe(false);
        disk.releasePuts();
        expect(await within(edit, "the edit")).toBe(true);
        await flush();
        expect(await nextOpen(disk)).toEqual(leftBy(name));
        await page.draft.saveMeta();
        page.close();
        await flush();
        expect(await nextOpen(disk)).toEqual(leftBy(name));
        expectMetaKept(disk);
      },
      LIMIT_MS,
    );
  });

  // Why this matters: a mint and a Finish write the meta too, and nobody
  // waits for them. One that was called before the edit's claim and runs
  // after it must not put the old list back.
  it.each([
    ["the page stays", false],
    ["the tour closed", true],
  ])(
    "keeps an object when an older meta write runs after its claim: %s",
    async (_what, closes) => {
      const disk = await diskWithDraft();
      const page = newPage(disk);
      page.open(TOUR);
      await flush();
      disk.holdRemovesOf = OBJECTS;
      page.dom.draftDiscard.click();
      await flush();
      const edit = KINDS["an object"]!.edit(page);
      let letMeta = (): void => undefined;
      const metaWaits = new Promise<void>((resolve) => {
        letMeta = resolve;
      });
      disk.beforePut = (key) =>
        key === META_KEY ? metaWaits : Promise.resolve();
      const metas = [
        page.draft.saveMeta(),
        page.draft.saveMeta(),
        page.draft.saveMeta(),
      ];
      if (closes) page.close();
      // The edit gets as far as its claim, behind the first meta write.
      disk.releasePuts();
      await flush();
      letMeta();
      expect(await within(edit, "the edit")).toBe(true);
      await within(Promise.all(metas), "the meta writes");
      await flush();
      expect(await nextOpen(disk)).toEqual(leftBy("an object"));
      expectMetaKept(disk);
    },
    LIMIT_MS,
  );

  // Why this matters: the second edit finds its id already claimed by the
  // first one's write. It must land, and it must land last.
  it.each([false, true])(
    "keeps the last of several edits of one thing (opened again: %s)",
    async (again) => {
      const disk = await diskWithDraft();
      const page = newPage(disk);
      await deleteWithSweepHeld(disk, page);
      const edits = [1, 2, 3].flatMap((n) => [
        page.draft.writeObject(pin("a", `a ${String(n)}`)),
        page.saveTitle(`Title ${String(n)}`),
        page.saveCode(`code-${String(n)}`),
      ]);
      page.close();
      if (again) page.open(TOUR);
      await flush();
      disk.releasePuts();
      const landed = await within(Promise.all(edits), "the edits");
      expect(landed.every(Boolean)).toBe(true);
      await flush();
      expect(await nextOpen(disk)).toEqual({
        ...NOTHING,
        objects: { ...NOTHING.objects, a: "a 3" },
        title: "Title 3",
        codes: ["code-1", "code-2", "code-3"],
      });
      expectMetaKept(disk);
    },
    LIMIT_MS,
  );

  // Why this matters: an edit of the reopened page is newer than the closed
  // one's that still waits, and must not be overwritten by it.
  it(
    "lets the reopened page's edit win over the closed page's",
    async () => {
      const disk = await diskWithDraft();
      const page = newPage(disk);
      page.open(TOUR);
      await flush();
      disk.holdRemovesOf = OBJECTS;
      page.dom.draftDiscard.click();
      await flush();
      let olderDone = false;
      const older = page.draft.writeObject(pin("a", "a older")).then((ok) => {
        olderDone = true;
        return ok;
      });
      page.open(TOUR);
      await flush();
      expect(page.takesEdits(), "the read waits for the older write").toBe(
        false,
      );
      const newer = page.draft.writeObject(pin("a", "a newer"));
      const next = page.draft.writeObject(pin("b", "b newer"));
      await flush();
      expect(olderDone).toBe(false);
      disk.releasePuts();
      expect(
        await within(Promise.all([older, newer, next]), "the edits"),
      ).toEqual([true, true, true]);
      await flush();
      expect(await nextOpen(disk)).toEqual({
        ...NOTHING,
        objects: { ...NOTHING.objects, a: "a newer", b: "b newer" },
      });
      expectMetaKept(disk);
    },
    LIMIT_MS,
  );
});

describe("two tours in turn", () => {
  // Why this matters: the lists of rejected ids are per tour, while ids and
  // the settings and codes entries are the same words in both. A claim for
  // one tour must neither free nor hide the other's.
  it.each([
    ["the first opens again before the writes run", true],
    ["both are closed when the writes run", false],
  ])(
    "keeps each tour's own edits: %s",
    async (_what, again) => {
      const disk = await diskWithDraft(TOUR, OTHER);
      const page = newPage(disk);
      await deleteWithSweepHeld(disk, page, TOUR);
      const edits = [
        page.draft.writeObject(pin("a", "a of the first")),
        page.saveTitle("First"),
      ];
      // Both tours' sweeps wait now.
      await deleteWithSweepHeld(disk, page, OTHER);
      edits.push(
        page.draft.writeObject(pin("b", "b of the other")),
        page.saveCode("other"),
      );
      page.close();
      if (again) page.open(TOUR);
      await flush();
      disk.releasePuts();
      expect(
        (await within(Promise.all(edits), "the edits")).every(Boolean),
      ).toBe(true);
      await flush();

      expect(await nextOpen(disk, TOUR)).toEqual({
        ...NOTHING,
        objects: { ...NOTHING.objects, a: "a of the first" },
        title: "First",
      });
      expect(await nextOpen(disk, OTHER)).toEqual({
        ...NOTHING,
        objects: { ...NOTHING.objects, b: "b of the other" },
        codes: ["other"],
      });
      expectMetaKept(disk, TOUR);
      expectMetaKept(disk, OTHER);
    },
    LIMIT_MS,
  );

  it(
    "leaves the other tour's draft whole when the first is deleted and edited",
    async () => {
      const disk = await diskWithDraft(TOUR, OTHER);
      const page = newPage(disk);
      await deleteWithSweepHeld(disk, page, TOUR);
      const edit = editAll(page);
      page.open(OTHER);
      disk.releasePuts();
      expect(await within(edit, "the edits")).toBe(true);
      await flush();
      page.dom.draftDismiss.click();
      await flush();
      expect(await nextOpen(disk, OTHER)).toEqual(OLD_WORK);
      expect(await nextOpen(disk, TOUR)).toEqual(EVERY_EDIT_LEFT);
      expectMetaKept(disk, TOUR);
      expectMetaKept(disk, OTHER);
    },
    LIMIT_MS,
  );
});

describe("a second Delete it", () => {
  // Why this matters: the first claim took the id off the list. The second
  // deletion must put it back on, or the creator deletes the same thing for
  // ever.
  it.each([...KIND_NAMES, "everything at once"])(
    "takes %s, edited after the first one",
    async (name) => {
      const disk = await diskWithDraft();
      const page = newPage(disk);
      await openAndDelete(page);
      const one = KINDS[name];
      expect(await (one === undefined ? editAll(page) : one.edit(page))).toBe(
        true,
      );
      await openAndDelete(page);
      expect(await nextOpen(disk)).toEqual(NOTHING);
      page.close();
      await flush();
      expect(await nextOpen(disk)).toEqual(NOTHING);
      expectMetaKept(disk);
    },
    LIMIT_MS,
  );

  it.each(KIND_NAMES)(
    "frees %s again for the edit after it, also once closed",
    async (name) => {
      const disk = await diskWithDraft();
      const page = newPage(disk);
      await openAndDelete(page);
      expect(await page.draft.writeObject(pin("b", "b between"))).toBe(true);
      expect(await KINDS[name]!.edit(page)).toBe(true);
      await deleteWithSweepHeld(disk, page);
      const edit = KINDS[name]!.edit(page);
      page.close();
      disk.releasePuts();
      expect(await within(edit, "the edit")).toBe(true);
      await flush();
      expect(await nextOpen(disk)).toEqual(leftBy(name));
      expectMetaKept(disk);
    },
    LIMIT_MS,
  );

  it(
    "holds through three rounds of deleting and editing the same things",
    async () => {
      const disk = await diskWithDraft();
      const page = newPage(disk);
      for (let round = 0; round < 3; round += 1) {
        await openAndDelete(page);
        expect(await nextOpen(disk)).toEqual(NOTHING);
        expect(await within(editAll(page), "the edits")).toBe(true);
        await flush();
        expect(await nextOpen(disk)).toEqual(EVERY_EDIT_LEFT);
      }
      expectMetaKept(disk);
    },
    LIMIT_MS * 2,
  );
});

describe("a Delete it that fails", () => {
  // Why this matters: the page says "it is still there". It must be, all of
  // it, and an edit made after that must not be mixed up with a deletion that
  // never happened.
  it("leaves the whole draft and its offer", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    disk.failMetaPuts = 1;
    page.dom.draftDiscard.click();
    await flush();
    expect(page.offers()).toBe(true);
    expect(await nextOpen(disk)).toEqual(OLD_WORK);
    page.close();
    await flush();
    expect(await nextOpen(disk)).toEqual(OLD_WORK);
    expectMetaKept(disk);
  });

  it.each([...KIND_NAMES, "everything at once"])(
    "keeps the rest beside %s, edited after it",
    async (name) => {
      const disk = await diskWithDraft();
      const page = newPage(disk);
      page.open(TOUR);
      await flush();
      disk.failMetaPuts = 1;
      page.dom.draftDiscard.click();
      await flush();
      // "Not now": the old draft stays, so its codes stay beside a new one.
      page.dom.draftDismiss.click();
      const one = KINDS[name];
      const edit = one === undefined ? editAll(page) : one.edit(page);
      page.close();
      expect(await within(edit, "the edit")).toBe(true);
      await flush();

      const left = one === undefined ? EVERY_EDIT_LEFT : one.left;
      const objects: Found["objects"] = {
        ...OLD_WORK.objects,
        ...left.objects,
      };
      if (left.objects !== undefined && left.objects["hosted"] !== undefined) {
        objects["hosted"] = "hosted old";
      }
      if (left.deleted?.includes("hosted") === true) delete objects["hosted"];
      expect(await nextOpen(disk)).toEqual({
        ...OLD_WORK,
        ...left,
        objects,
        codes: left.codes === undefined ? ["old"] : ["new", "old"],
      });
      expectMetaKept(disk);
    },
    LIMIT_MS,
  );

  it("leaves the whole draft when it fails after the tour closed", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    disk.holdPuts = true;
    page.dom.draftDiscard.click();
    await flush();
    page.close();
    disk.releasePuts(false);
    await flush();
    expect(await nextOpen(disk)).toEqual(OLD_WORK);
    expectMetaKept(disk);
  });

  it("takes the whole draft at the second try", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    disk.failMetaPuts = 1;
    page.dom.draftDiscard.click();
    await flush();
    page.dom.draftDiscard.click();
    await flush();
    expect(page.offers()).toBe(false);
    expect(await nextOpen(disk)).toEqual(NOTHING);
    expect(await KINDS["an object"]!.edit(page)).toBe(true);
    expect(await nextOpen(disk)).toEqual(leftBy("an object"));
    expectMetaKept(disk);
  });
});

describe("a claim whose meta write fails", () => {
  // Why this matters: the edit is on the disk but its id is still rejected,
  // so the next open hides it. The page may only stay silent when the work is
  // safe, so it must not call that saved, and the next edit must repair it.
  it.each(KIND_NAMES)(
    "never calls %s saved while it is hidden, and saves the next",
    async (name) => {
      const disk = await diskWithDraft();
      const page = newPage(disk);
      await openAndDelete(page);
      disk.failPutsOf = /^meta$/;
      const saved = await within(KINDS[name]!.edit(page), "the edit");
      const found = JSON.stringify(await nextOpen(disk));
      disk.failPutsOf = null;
      const offered = found === JSON.stringify(leftBy(name));
      expect({ saved, offered }).not.toEqual({ saved: true, offered: false });
      expect(await within(KINDS[name]!.edit(page), "the edit")).toBe(true);
      await flush();
      expect(await nextOpen(disk)).toEqual(leftBy(name));
      expectMetaKept(disk);
    },
    LIMIT_MS,
  );
});

describe("a Finish between the edit and its write", () => {
  // Why this matters: the save moves the draft to the saved tour's own key.
  // The old lists move along; an edit that waited must be in the new place
  // and not hidden there, and nothing deleted may come along with it.
  it.each([...KIND_NAMES, "everything at once"])(
    "keeps %s in the saved tour's draft, and nothing else",
    async (name) => {
      const disk = await diskWithDraft();
      const page = newPage(disk);
      await deleteWithSweepHeld(disk, page);
      const one = KINDS[name];
      const edit = one === undefined ? editAll(page) : one.edit(page);
      const moved = page.draft.follow(SAVED);
      await flush();
      disk.releasePuts();
      expect(await within(edit, "the edit")).toBe(true);
      expect(await within(moved, "the move")).toBe(true);
      await flush();
      page.close();
      await flush();
      expect(await nextOpen(disk, SAVED)).toEqual(
        one === undefined ? EVERY_EDIT_LEFT : leftBy(name),
      );
      expect(metaOf(disk, SAVED)).toMatchObject({
        tourUrl: SAVED,
        sizeM: 0.31,
      });
    },
    LIMIT_MS,
  );

  it.each([...KIND_NAMES, "everything at once"])(
    "keeps %s edited while the move runs",
    async (name) => {
      const disk = await diskWithDraft();
      const page = newPage(disk);
      await deleteWithSweepHeld(disk, page);
      const moved = page.draft.follow(SAVED);
      await flush();
      const one = KINDS[name];
      const edit = one === undefined ? editAll(page) : one.edit(page);
      disk.releasePuts();
      expect(await within(edit, "the edit")).toBe(true);
      expect(await within(moved, "the move")).toBe(true);
      await flush();
      expect(await nextOpen(disk, SAVED)).toEqual(
        one === undefined ? EVERY_EDIT_LEFT : leftBy(name),
      );
    },
    LIMIT_MS,
  );

  it(
    "keeps the edit when the tour closes during the move",
    async () => {
      const disk = await diskWithDraft();
      const page = newPage(disk);
      await deleteWithSweepHeld(disk, page);
      const edit = editAll(page);
      disk.holdOpenOf.add(draftKeyForTour(SAVED));
      const moved = page.draft.follow(SAVED);
      await flush();
      page.close();
      disk.releaseOpens();
      disk.releasePuts();
      await within(moved, "the move");
      expect(await within(edit, "the edits")).toBe(true);
      await flush();
      // The move never started, so the draft is where it was.
      expect(await nextOpen(disk, TOUR)).toEqual(EVERY_EDIT_LEFT);
      expectMetaKept(disk);
    },
    LIMIT_MS,
  );
});

describe("a Finish after the tour closed", () => {
  // Why this matters: a save may end when its tour is no longer the open one.
  // It must not move or mark a draft that is not its own.
  it("touches no draft while no tour is open", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    await deleteWithSweepHeld(disk, page);
    const edit = editAll(page);
    page.close();
    page.draft.finished(["a"], tourOf([pin("a", "a new")]));
    const moved = page.draft.follow(SAVED);
    await flush();
    disk.releasePuts();
    expect(await within(edit, "the edits")).toBe(true);
    expect(await within(moved, "the move")).toBe(true);
    await flush();
    expect(filesOf(disk, SAVED).size).toBe(0);
    expect(await nextOpen(disk)).toEqual(EVERY_EDIT_LEFT);
    expectMetaKept(disk);
  });

  it("moves a tour that was opened again, once its claims ran", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    await deleteWithSweepHeld(disk, page);
    const edit = editAll(page);
    page.open(TOUR);
    await flush();
    disk.releasePuts();
    expect(await within(edit, "the edits")).toBe(true);
    await flush();
    if (page.offers()) page.dom.draftRestore.click();
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    await flush();
    expect(await nextOpen(disk, SAVED)).toEqual(EVERY_EDIT_LEFT);
  });

  // Why this matters: work that is in the saved file must not be offered as
  // unsaved, and what was deleted before it must not take its place.
  it("offers nothing that the saved file holds", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    await openAndDelete(page);
    expect(await KINDS["an object"]!.edit(page)).toBe(true);
    const saved = tourOf([pin("hosted", "hosted"), pin("a", "a new")]);
    page.draft.finished(["a"], saved);
    await flush();
    page.close();
    expect(await nextOpen(disk, TOUR, saved)).toEqual({
      ...NOTHING,
      objects: { hosted: "hosted", a: "a new" },
    });
  });
});

describe("the tour's address and printed size", () => {
  // Why this matters: a claim rewrites the whole meta. The address is written
  // as the tour gave it, blanks included, and the size is the creator's own
  // measurement, which no later page can guess.
  it("survive a claim after the close, blanks and all", async () => {
    const padded = `  ${TOUR} `;
    const disk = await diskWithDraft(padded);
    const page = newPage(disk);
    await deleteWithSweepHeld(disk, page, padded);
    const edit = editAll(page);
    page.close();
    disk.releasePuts();
    expect(await within(edit, "the edits")).toBe(true);
    await flush();
    expect(metaOf(disk, TOUR)).toMatchObject({ tourUrl: padded, sizeM: 0.31 });
    expect(await nextOpen(disk, padded)).toEqual(EVERY_EDIT_LEFT);
  });
});

/** The closed page's edit runs while the reopened page reads or moves the
 *  draft with the list it had before the edit. */
describe("an edit of the closed page that lands while the reopened one works", () => {
  // Why this matters: the reopened page has read the list of rejected ids
  // before the claim changed it. Applied as read, that list hides the edit
  // the creator was told is saved, and the sweep removes it.
  it(
    "is kept when the reopened page is still reading its draft",
    async () => {
      const disk = await diskWithDraft();
      let letRead = (): void => undefined;
      const reading = new Promise<void>((resolve) => {
        letRead = resolve;
      });
      let slow = false;
      const page = newPage({
        open: async (key) => {
          const store = await disk.open(key);
          if (!slow || store === undefined) return store;
          return {
            ...store,
            keys: async () => {
              const keys = await store.keys();
              await reading;
              return keys;
            },
          };
        },
      });
      page.open(TOUR);
      await flush();
      disk.holdRemovesOf = OBJECTS;
      page.dom.draftDiscard.click();
      await flush();
      const edit = KINDS["an object"]!.edit(page);
      slow = true;
      page.open(TOUR);
      await flush();
      disk.releasePuts();
      const saved = await within(edit, "the edit");
      await flush();
      letRead();
      await flush();
      const found = await nextOpen(disk);
      expect({ saved, found }).toEqual({
        saved: true,
        found: leftBy("an object"),
      });
    },
    LIMIT_MS,
  );

  // Why this matters: a Finish moves the reopened page's list to the saved
  // tour's key. The list must follow the claim made meanwhile by the write
  // of the closed page, or the saved tour's draft rejects that edit.
  it(
    "is kept when the reopened page began to move its draft",
    async () => {
      const disk = await diskWithDraft();
      const page = newPage(disk);
      page.open(TOUR);
      await flush();
      disk.holdRemovesOf = OBJECTS;
      page.dom.draftDiscard.click();
      await flush();
      const edit = KINDS["an object"]!.edit(page);
      page.open(TOUR);
      await flush();
      const moved = page.draft.follow(SAVED);
      await flush();
      disk.releasePuts();
      const saved = await within(edit, "the edit");
      await within(moved, "the move");
      await flush();
      const found = await nextOpen(disk, SAVED);
      expect({ saved, found }).toEqual({
        saved: true,
        found: leftBy("an object"),
      });
    },
    LIMIT_MS,
  );
});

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
const anySteps: fc.Arbitrary<Step[]> = fc
  .array(
    fc.oneof(
      { weight: 30, arbitrary: anyStep.map((step) => [step]) },
      { weight: 2, arbitrary: badOpen },
      { weight: 1, arbitrary: badMove },
    ),
    { minLength: 6, maxLength: 20 },
  )
  .map((parts) => parts.flat());

interface Fault {
  of: RegExp;
  times: number;
  after?: number;
}

/** `disk` failing the next `times` reads or writes of the files `of`, once
 *  `after` of them went well. */
function failing(disk: Pick<MemoryDraftStores, "open">) {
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
async function newRun(two: boolean) {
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

/** Reads of the meta that fail, as a browser's file read may at any time. */
function failingMetaReads(disk: MemoryDraftStores) {
  const reads = { failing: 0 };
  return {
    reads,
    open: async (key: string) => {
      const store = await disk.open(key);
      return {
        ...store,
        getText: async (k: string) => {
          if (k === META_KEY && reads.failing > 0) {
            reads.failing -= 1;
            throw new DOMException("the read failed", "NotReadableError");
          }
          return store.getText(k);
        },
      };
    },
  };
}

describe("an open whose reads of the meta fail", () => {
  /** The first two: the look for an older format's draft, and the lists. */
  const FIRST = 2;

  // Why this matters: the open ended before the page had a place to write
  // to, and a page without one takes every edit for saved. The creator works
  // on for an hour, is told nothing, and the next open offers none of it.
  it.each([
    ["the first of them", FIRST],
    ["every one", Infinity],
  ])(
    "still backs up what is edited after it: %s",
    async (_which, failing) => {
      const disk = await diskWithDraft();
      const broken = failingMetaReads(disk);
      const page = newPage(broken);
      broken.reads.failing = failing;
      page.open(TOUR);
      await flush();
      broken.reads.failing = 0;
      if (page.offers()) page.dom.draftRestore.click();
      await flush();
      expect(page.takesEdits()).toBe(true);
      expect(await page.draft.writeObject(pin("own", "own new"))).toBe(true);
      await flush();
      expect(await nextOpen(disk)).toEqual({
        ...OLD_WORK,
        objects: { ...OLD_WORK.objects, own: "own new" },
      });
    },
    LIMIT_MS,
  );

  /** "Delete it" landed, then the tab died before the old files went. */
  async function deletedButNotSwept(): Promise<MemoryDraftStores> {
    const disk = await diskWithDraft();
    await deleteWithSweepHeld(disk, newPage(disk));
    return copyOf(disk);
  }

  async function openedWithoutTheMeta(disk: MemoryDraftStores) {
    const broken = failingMetaReads(disk);
    const page = newPage(broken);
    broken.reads.failing = Infinity;
    page.open(TOUR);
    await flush();
    return { page, broken };
  }

  // Why this matters: the page does not know that the disk rejects the id. An
  // edit written without a look at the disk is called saved, hidden by the
  // next open and then removed by it.
  it.each(KIND_NAMES)(
    "takes %s off the disk's list before it writes it",
    async (name) => {
      const disk = await deletedButNotSwept();
      const { page, broken } = await openedWithoutTheMeta(disk);
      broken.reads.failing = 0;
      expect(await within(KINDS[name]!.edit(page), "the edit")).toBe(true);
      await flush();
      expect(await nextOpen(disk)).toEqual(leftBy(name));
      expectMetaKept(disk);
    },
    LIMIT_MS,
  );

  // Why this matters: an edit whose list could not be read may be hidden by
  // it. It is written all the same, and the creator must hear that it may not
  // be safe; the next edit repairs it.
  it.each(KIND_NAMES)(
    "does not call %s saved while the list cannot be read",
    async (name) => {
      const disk = await deletedButNotSwept();
      const { page, broken } = await openedWithoutTheMeta(disk);
      expect(await within(KINDS[name]!.edit(page), "the edit")).toBe(false);
      broken.reads.failing = 0;
      expect(await within(KINDS[name]!.edit(page), "the edit")).toBe(true);
      await flush();
      expect(await nextOpen(disk)).toEqual(leftBy(name));
    },
    LIMIT_MS,
  );

  // Why this matters: a code or a poster size states the meta. Stated from
  // lists the page never read, it would bring the deleted draft back; and
  // over a list it cannot read it must not write at all.
  it("states no meta that forgets what was deleted", async () => {
    const disk = await deletedButNotSwept();
    const { page, broken } = await openedWithoutTheMeta(disk);
    expect(await page.draft.saveMeta()).toBe(false);
    expect(await nextOpen(disk)).toEqual(NOTHING);
    broken.reads.failing = 0;
    expect(await page.draft.saveMeta()).toBe(true);
    await flush();
    expect(await nextOpen(disk)).toEqual(NOTHING);
  });

  // Why this matters: a Finish copies the deleted files along, and the saved
  // tour's list must reject them there too. While that list cannot be read
  // the draft stays where it is, and the creator hears that it did.
  it("moves no deleted draft to the saved tour", async () => {
    const disk = await deletedButNotSwept();
    const { page, broken } = await openedWithoutTheMeta(disk);
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(false);
    expect(filesOf(disk, SAVED).size).toBe(0);
    broken.reads.failing = 0;
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    await flush();
    expect(await nextOpen(disk, SAVED)).toEqual(NOTHING);
  });
});

/** Another tab's "Delete it", or its edit of a deleted object. */
async function otherTab(
  disk: MemoryDraftStores,
  change: { rejects?: string; takesBack?: string },
  url = TOUR,
): Promise<void> {
  const store = await disk.open(draftKeyForTour(url));
  const meta = JSON.parse((await store.getText(META_KEY))!) as Meta;
  const { rejects, takesBack } = change;
  await store.put(
    META_KEY,
    JSON.stringify({
      ...meta,
      rejected: [
        ...(meta.rejected ?? []).filter((id) => id !== takesBack),
        ...(rejects === undefined ? [] : [rejects]),
      ],
    }),
  );
}

/** A pin's record as a page writes it, whatever the disk holds back for
 *  the closed page's writes. */
async function otherTabWrites(
  disk: MemoryDraftStores,
  id: string,
  caption: string,
  url = TOUR,
): Promise<void> {
  const own = memoryDraftStores();
  const store = await own.open(draftKeyForTour(url));
  await writeDraftObject(store, pin(id, caption));
  for (const [key, file] of filesOf(own, url)) {
    disk.spaces.get(draftKeyForTour(url))!.set(key, file);
  }
}

describe("a write of a closed tour that another tab opened meanwhile", () => {
  // Why this matters: the closed page's list is older than the disk's. Its
  // claim of one id, written from that list, brought back what the other tab
  // had deleted since.
  it("keeps what the other tab deleted deleted", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    await deleteWithSweepHeld(disk, page);
    const edits = [
      KINDS["an object"]!.edit(page),
      KINDS["the settings"]!.edit(page),
    ];
    page.close();
    await otherTabWrites(disk, "c", "c of the other tab");
    await otherTab(disk, { rejects: "c" });
    disk.releasePuts();
    expect(await within(Promise.all(edits), "the edits")).toEqual([true, true]);
    await flush();
    expect(await nextOpen(disk)).toEqual({
      ...leftBy("an object"),
      title: "New title",
    });
    expectMetaKept(disk);
  });

  // Why this matters: the same for a claim that began while the tour was open
  // and rewrites the list after the close: it looked at the disk before the
  // other tab changed it, or not at all.
  it("keeps it deleted when the claim was already running", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    await openAndDelete(page);
    holdAllButMeta(disk);
    const edit = KINDS["an object"]!.edit(page);
    await flush();
    page.close();
    await otherTabWrites(disk, "c", "c of the other tab");
    await otherTab(disk, { rejects: "c" });
    disk.releasePuts();
    expect(await within(edit, "the edit")).toBe(true);
    await flush();
    expect(await nextOpen(disk)).toEqual(leftBy("an object"));
  });

  // Why this matters: a claim removes the old files and then reads the meta.
  // Ended by a read that fails, it left neither the old object nor the edit
  // on the disk. The edit is written, and not called saved.
  it("writes the edit when the claim cannot read the list", async () => {
    const disk = await diskWithDraft();
    const broken = failingMetaReads(disk);
    const page = newPage(broken);
    await openAndDelete(page);
    holdAllButMeta(disk);
    const edit = KINDS["an object"]!.edit(page);
    await flush();
    page.close();
    broken.reads.failing = Infinity;
    disk.releasePuts();
    expect(await within(edit, "the edit")).toBe(false);
    await flush();
    expect(filesOf(disk, TOUR).get(objectKey("a"))).toContain("a new");
    expect(await nextOpen(disk)).toEqual(NOTHING);
  });

  // Why this matters: the other direction. The other tab edited an object
  // after the deletion; the closed page's older list would reject it again,
  // and the next open would remove the edit.
  it("keeps what the other tab edited", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    disk.holdRemovesOf = new RegExp(`^${objectKey("a")}$`);
    page.dom.draftDiscard.click();
    await flush();
    const edit = KINDS["an object"]!.edit(page);
    page.close();
    await otherTab(disk, { takesBack: "b" });
    await otherTabWrites(disk, "b", "b of the other tab");
    disk.releasePuts();
    expect(await within(edit, "the edit")).toBe(true);
    await flush();
    expect(await nextOpen(disk)).toEqual({
      ...NOTHING,
      objects: { ...NOTHING.objects, a: "a new", b: "b of the other tab" },
    });
  });

  // Why this matters: the closed page's list names nothing, so its write went
  // out unclaimed: called saved, hidden by the other tab's deletion, and
  // removed at the next open.
  it("claims an id only the disk rejects", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    page.dom.draftRestore.click();
    await flush();
    disk.holdPutsOf = OBJECTS;
    const first = page.draft.writeObject(pin("a", "a first"));
    const second = page.draft.writeObject(pin("a", "a second"));
    page.close();
    await flush();
    await otherTab(disk, { rejects: "a" });
    disk.releasePuts();
    expect(await within(Promise.all([first, second]), "the edits")).toEqual([
      true,
      true,
    ]);
    await flush();
    expect(await nextOpen(disk)).toEqual({
      ...OLD_WORK,
      objects: { ...OLD_WORK.objects, a: "a second" },
    });
    expectMetaKept(disk);
  });
});

describe("a tour opened again after another tab deleted from its draft", () => {
  // Why this matters: the page still has the list of its last open. When the
  // new open cannot read the disk's, that older list says nothing of what the
  // other tab deleted, and an edit of it would be hidden and then removed.
  it("claims the id although this open could not read the list", async () => {
    const disk = await diskWithDraft();
    const broken = failingMetaReads(disk);
    const page = newPage(broken);
    page.open(TOUR);
    await flush();
    page.close();
    await otherTab(disk, { rejects: "a" });
    broken.reads.failing = Infinity;
    page.open(TOUR);
    await flush();
    broken.reads.failing = 0;
    expect(await within(KINDS["an object"]!.edit(page), "the edit")).toBe(true);
    await flush();
    expect(await nextOpen(disk)).toEqual({
      ...OLD_WORK,
      objects: { ...OLD_WORK.objects, a: "a new" },
    });
  });
});

describe("a Finish whose saved file opens before its draft is copied", () => {
  /** A Finish whose copy waits at the objects; the draft was restored. */
  async function finishing() {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    page.dom.draftRestore.click();
    await flush();
    disk.holdPutsOf = OBJECTS;
    const moved = page.draft.follow(SAVED);
    await flush();
    return { disk, page, moved };
  }

  // Why this matters: the copy left the files without a meta, and a draft
  // without one is no draft. The creator opened the file just saved and was
  // offered none of the work that was not in it.
  it("offers the work in that same open", async () => {
    const { disk, page, moved } = await finishing();
    page.open(SAVED);
    page.codes.restored = [];
    await flush();
    disk.releasePuts();
    await within(moved, "the move");
    await flush();
    expect(page.offers()).toBe(true);
    expect(await found(page)).toEqual(OLD_WORK);
  });

  // Why this matters: the same with the tour only closed. The size is the
  // moved tour's: the field shows the next one's by the time the copy ends,
  // and a code solved with a wrong size puts everything in the wrong place.
  it.each([
    ["no tour", undefined],
    ["another tour", OTHER],
  ])(
    "offers it at the next open, with %s open meanwhile",
    async (_w, other) => {
      const { disk, page, moved } = await finishing();
      page.close();
      if (other !== undefined) page.open(other);
      await flush();
      disk.releasePuts();
      await within(moved, "the move");
      await flush();
      expect(await firstOpen(disk, SAVED)).toEqual(OLD_WORK);
      expect(metaOf(disk, SAVED)).toMatchObject({
        tourUrl: SAVED,
        sizeM: 0.31,
      });
      if (other !== undefined) expectMetaKept(disk, other);
    },
  );

  // Why this matters: a deletion that did not land was reported as failed. The
  // saved tour's list must not carry it out after all.
  it("does not carry out a Delete it that failed", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    disk.holdPutsOf = /^meta$/;
    page.dom.draftDiscard.click();
    await flush();
    const moved = page.draft.follow(SAVED);
    await flush();
    disk.releasePuts(false);
    await within(moved, "the move");
    await flush();
    expect(await firstOpen(disk, SAVED)).toEqual(OLD_WORK);
    await page.draft.saveMeta();
    expect(await firstOpen(disk, SAVED)).toEqual(OLD_WORK);
  });

  // Why this matters: the same with the tap after the save, while the copy
  // still waits for an older write. The saved tour's first meta is written
  // before the deletion's own, and must not contain it.
  it("does not carry out one tapped during the move that then fails", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    disk.holdPuts = true;
    const code = page.saveCode("old");
    const moved = page.draft.follow(SAVED);
    await flush();
    page.dom.draftDiscard.click();
    await flush();
    disk.releasePuts();
    disk.holdPutsOf = /^meta$/;
    await flush();
    disk.releasePuts();
    disk.failPutsOf = /^meta$/;
    expect(await within(code, "the code")).toBe(true);
    expect(await within(moved, "the move")).toBe(true);
    await flush();
    expect(page.offers(), "the deletion failed").toBe(true);
    expect(await firstOpen(disk, SAVED)).toEqual(OLD_WORK);
  });
});

/** `disk` with the reads of what `reads.of` names failing or waiting. */
function brokenReads(disk: MemoryDraftStores) {
  const reads = {
    of: /./,
    failing: false,
    waiting: null as Promise<void> | null,
  };
  const read = async <T>(k: string, get: () => Promise<T>): Promise<T> => {
    if (!reads.of.test(k)) return get();
    if (reads.failing) {
      throw new DOMException("the read failed", "NotReadableError");
    }
    const got = await get();
    await reads.waiting;
    return got;
  };
  return {
    reads,
    open: async (key: string) => {
      const store = await disk.open(key);
      return {
        ...store,
        getText: (k: string) => read(k, () => store.getText(k)),
        getBlob: (k: string) => read(k, () => store.getBlob(k)),
      };
    },
  };
}

/** A wait, and what ends it. */
function gateway() {
  let open = (): void => undefined;
  const shut = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { shut, open: () => open() };
}

/** `disk` refusing the next `refuse.times` writes that reject object a. */
function refusingDeletion(disk: MemoryDraftStores) {
  const refuse = { times: 0 };
  return {
    refuse,
    open: async (key: string) => {
      const store = await disk.open(key);
      return {
        ...store,
        put: async (k: string, data: unknown) => {
          const rejects =
            k === META_KEY &&
            (JSON.parse(data as string) as Meta).rejected?.includes("a");
          if (refuse.times > 0 && rejects === true) {
            refuse.times -= 1;
            return false;
          }
          return store.put(k, data as string);
        },
      };
    },
  };
}

describe("a Delete it tapped during a move that could not be written", () => {
  // Why this matters: the creator reads that the draft is still there and
  // will be offered again. Whatever the page writes next, a poster's size or
  // the save's own meta, must not carry the deletion out after all.
  it.each([
    ["once", 1],
    ["for good", Infinity],
  ])("stays undone when the disk refused it %s", async (_how, times) => {
    const disk = await diskWithDraft();
    const refusing = refusingDeletion(disk);
    const page = newPage(refusing);
    page.open(TOUR);
    await flush();
    disk.holdPuts = true;
    const saved = page.saveCode("old");
    const moved = page.draft.follow(SAVED);
    await flush();
    refusing.refuse.times = times;
    page.dom.draftDiscard.click();
    await flush();
    disk.releasePuts();
    expect(await within(Promise.all([saved, moved]), "the move")).toEqual([
      true,
      true,
    ]);
    await flush();
    expect(page.offers(), "the draft is still offered").toBe(true);
    refusing.refuse.times = 0;
    expect(await page.draft.saveMeta()).toBe(true);
    await flush();
    expect(await firstOpen(disk, SAVED)).toEqual(OLD_WORK);
  });
});

describe("a poster size stated while the reopened draft is not read", () => {
  /** How the reopen's read ends, or that it has not yet. */
  const READS = ["failed", "is still running"] as const;

  async function reopened(
    disk: MemoryDraftStores,
    page: Page,
    broken: ReturnType<typeof brokenReads>,
    how: (typeof READS)[number],
  ): Promise<() => Promise<void>> {
    const gate = gateway();
    broken.reads.of = how === "failed" ? /^meta$/ : OBJECTS;
    if (how === "failed") broken.reads.failing = true;
    else broken.reads.waiting = gate.shut;
    page.open(TOUR);
    await flush();
    broken.reads.failing = false;
    broken.reads.waiting = null;
    return async () => {
      gate.open();
      await flush();
    };
  }

  // Why this matters: the page still knows what it deleted at its last visit.
  // Another tab has edited one of those since, and stated from the old list
  // the meta hides that edit, and the next open removes it.
  it.each(READS)("keeps what another tab edited: the read %s", async (how) => {
    const disk = await diskWithDraft();
    const broken = brokenReads(disk);
    const page = newPage(broken);
    await openAndDelete(page);
    page.close();
    await flush();
    await otherTab(disk, { takesBack: "a" });
    await otherTabWrites(disk, "a", "a of the other tab");
    const letRead = await reopened(disk, page, broken, how);
    const saved = page.draft.saveMeta();
    await letRead();
    expect(await within(saved, "the size")).toBe(true);
    await flush();
    expect(await nextOpen(disk)).toEqual({
      ...NOTHING,
      objects: { ...NOTHING.objects, a: "a of the other tab" },
    });
  });

  // Why this matters: the other direction. The old list does not have what
  // the other tab deleted, and stated from it the meta brings that back.
  it.each(READS)("keeps what another tab deleted: the read %s", async (how) => {
    const disk = await diskWithDraft();
    const broken = brokenReads(disk);
    const page = newPage(broken);
    page.open(TOUR);
    await flush();
    page.close();
    await otherTab(disk, { rejects: "b" });
    const letRead = await reopened(disk, page, broken, how);
    const saved = page.draft.saveMeta();
    await letRead();
    expect(await within(saved, "the size")).toBe(true);
    await flush();
    const { b: _gone, ...left } = OLD_WORK.objects;
    expect(await nextOpen(disk)).toEqual({ ...OLD_WORK, objects: left });
  });
});

describe("an edit after an open that could not read the draft", () => {
  // Why this matters: the settings and the codes are one record each, and a
  // write replaces the whole of it. Nobody offered the creator the old one,
  // so one new setting must not cost the title and one new code the others.
  it("replaces no record that nobody was offered", async () => {
    const disk = await diskWithDraft();
    const broken = brokenReads(disk);
    const page = newPage(broken);
    broken.reads.failing = true;
    page.open(TOUR);
    await flush();
    const { placementNote } = page.ctx;
    broken.reads.failing = false;
    // Not saved, and the creator is told: the old record is still the one.
    expect(await page.draft.saveSettings({ needsNoGps: true })).toBe(false);
    expect(await page.saveCode("new")).toBe(true);
    await flush();
    expect(await nextOpen(disk)).toEqual({
      ...OLD_WORK,
      codes: ["new", "old"],
    });
    expect(placementNote).toContain(DRAFT_PART_UNREAD);
  });

  // Why this matters: the same while the disk still fails. What cannot be
  // read may be there, so it is not written over, and that is not "saved".
  it("writes over nothing it still cannot read", async () => {
    const disk = await diskWithDraft();
    const broken = brokenReads(disk);
    const page = newPage(broken);
    broken.reads.failing = true;
    page.open(TOUR);
    await flush();
    expect(await page.saveTitle("New title")).toBe(false);
    expect(await page.saveCode("new")).toBe(false);
    await flush();
    expect(await nextOpen(disk)).toEqual(OLD_WORK);
  });
});

describe("codes that did not read when the tour was opened", () => {
  // Why this matters: a code is measured by standing at the poster again.
  // The offer said nothing of this one, since its read had failed, so taking
  // the offer brings it back nowhere. The next measured code replaces the
  // whole record, and the one nobody was told about must still be in it.
  it("are still there after a Restore and the next measured code", async () => {
    const disk = await diskWithDraft();
    const broken = failing(disk);
    const page = newPage(broken);
    broken.faults.reads = { of: /^codes$/, times: 1 };
    page.open(TOUR);
    await flush();
    expect(page.ctx.placementNote).toContain(DRAFT_PART_UNREAD);
    expect((await found(page)).codes, "not offered").toEqual([]);
    await flush();
    expect(await page.saveCode("new")).toBe(true);
    page.close();
    await flush();
    expect(await nextOpen(disk)).toEqual({
      ...OLD_WORK,
      codes: ["new", "old"],
    });
  });

  // Why this matters: the same, with a code measured before the answer. Its
  // write finds the old codes readable and takes them along; the Restore that
  // follows must not count them as brought back.
  it("are still there when a code was measured before the Restore", async () => {
    const disk = await diskWithDraft();
    const broken = failing(disk);
    const page = newPage(broken);
    broken.faults.reads = { of: /^codes$/, times: Infinity };
    page.open(TOUR);
    await flush();
    broken.mend();
    expect(await page.saveCode("new")).toBe(true);
    expect((await found(page)).codes, "not offered").toEqual([]);
    await flush();
    expect(await page.saveCode("newer")).toBe(true);
    page.close();
    await flush();
    expect(await nextOpen(disk)).toEqual({
      ...OLD_WORK,
      codes: ["new", "newer", "old"],
    });
  });

  // Why this matters: a code can be measured while the question waits, and
  // its write can still be queued when Restore is tapped. The codes file is
  // written whole, so that write must name the draft's codes too: the tab may
  // close before the next one.
  it("stay beside a code whose write is still queued at the Restore", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    disk.holdPutsOf = /^meta$/;
    void page.draft.saveMeta();
    const saved = page.saveCode("new");
    await flush();
    page.dom.draftRestore.click();
    disk.releasePuts();
    expect(await within(saved, "the code")).toBe(true);
    expect((await nextOpen(disk)).codes).toEqual(["new", "old"]);
  });
});

describe("a code measured again while the draft's own is undecided", () => {
  const drafted = { id: "old", json: '{"code":"drafted"}' };
  /** A draft with that code, opened; the first `times` reads of it fail. */
  async function openedWithDrafted(times: number) {
    const disk = await diskWithDraft();
    filesOf(disk, TOUR).set(
      CODES_KEY,
      JSON.stringify({ level: drafted, levels: [drafted] }),
    );
    const broken = failing(disk);
    const page = newPage(broken);
    broken.faults.reads = { of: /^codes$/, times };
    page.open(TOUR);
    await flush();
    const levels = (url: string) =>
      (
        JSON.parse(filesOf(disk, url).get(CODES_KEY) as string) as {
          levels: Code[];
        }
      ).levels;
    return { levels, page, broken };
  }

  // Why this matters: the draft's measurement was not offered, or not answered.
  // An undo takes the page's newer one back, and then the draft's is the only
  // one there is: it must be offered at the next open, whether or not the
  // open could read it.
  it.each([
    ["read", 0],
    ["did not read", 1],
  ])("leaves the draft's once undone: it %s", async (_how, times) => {
    const { levels, page } = await openedWithDrafted(times);
    expect(await page.saveCode("old")).toBe(true);
    expect(levels(TOUR)).toEqual([code("old")]);
    page.codes.kept.clear();
    expect(await page.saveCode("new")).toBe(true);
    expect(levels(TOUR)).toEqual([code("new"), drafted]);
  });

  // Why this matters: a Finish moves the unread version along, and in the new
  // folder it must not pass for an older one the draft was moved beside.
  it("leaves the draft's once undone: it moved before it was read", async () => {
    const { levels, page, broken } = await openedWithDrafted(Infinity);
    expect(await page.saveCode("old"), "it still does not read").toBe(false);
    broken.mend();
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    expect(await page.saveCode("old")).toBe(true);
    expect(levels(SAVED)).toEqual([code("old")]);
    page.codes.kept.clear();
    expect(await page.saveCode("new")).toBe(true);
    expect(levels(SAVED)).toEqual([code("new"), drafted]);
  });
});

describe("a move that breaks off, into a folder with a draft of its own", () => {
  // Why this matters: the saved file was opened before and has work of its
  // own waiting. The move may replace it by the moved version, but where that
  // version never arrives, the creator must not be left with neither.
  it("leaves the other draft its version of what cannot be read", async () => {
    const disk = await diskWithTwoDrafts();
    const broken = failing(disk);
    const page = newPage(broken);
    page.open(TOUR);
    await flush();
    broken.faults.reads = { of: /^(object:a|photo:ph)$/, times: 2 };
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(false);
    await flush();
    expect(await firstOpen(disk, SAVED)).toEqual({
      ...OLD_WORK,
      objects: { ...OLD_WORK.objects, a: "a saved", ph: "ph saved" },
      photo: "JPEG saved",
      codes: ["old", "saved"],
    });
  });

  it("leaves the other draft as it was when the disk is full", async () => {
    const disk = await diskWithTwoDrafts();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    disk.failPutsOf = NOT_META;
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(false);
    await flush();
    expect(await firstOpen(disk, SAVED)).toEqual(SAVED_WORK);
  });

  // Why this matters: a new picture's bytes land before its record. When the
  // record then fails, the page says so and the bytes alone are left; they are
  // no version that could take the place of the other draft's.
  it("leaves the other draft its photo when only bytes came along", async () => {
    const disk = await diskWithTwoDrafts();
    const page = newPage(disk);
    page.open(OTHER);
    await flush();
    disk.failPutsOf = OBJECTS;
    expect(
      await page.draft.writeObject(photo("ph", "new"), jpeg("JPEG new")),
    ).toBe(false);
    disk.failPutsOf = null;
    expect([...filesOf(disk, OTHER).keys()]).toContain("photo:ph");
    await within(page.draft.follow(SAVED), "the move");
    expect(await firstOpen(disk, SAVED)).toEqual(SAVED_WORK);
  });

  // Why this matters: the tab can close between any two changes. The files of
  // both drafts are of different kinds: a pin where the other has a photo, and
  // an object where the other has its deletion.
  it("leaves one of the two versions wherever the tab closes", async () => {
    const start = await diskWithTwoDrafts();
    await otherTabWrites(start, "ph", "ph saved", SAVED);
    const saved = await start.open(draftKeyForTour(SAVED));
    await writeDraftDeletion(saved, "hosted");
    const outcomes = new Set<string>();
    let whole = false;
    for (let changes = 0; !whole; changes += 1) {
      expect(changes, "a move that never ends").toBeLessThan(60);
      const disk = copyOf(start);
      const page = newPage(disk);
      page.open(TOUR);
      await flush();
      disk.crashAfter = changes;
      whole = await within(page.draft.follow(SAVED), "the move");
      await flush();
      disk.crashAfter = null;
      const after = await firstOpen(disk, SAVED);
      const { a, b, ph, hosted } = after.objects;
      const where = `closed after ${changes} changes`;
      expect(["a old", "a saved"], where).toContain(a);
      expect(["b old", "b saved"], where).toContain(b);
      expect(["ph old", "ph saved"], where).toContain(ph);
      const bare = ph === "ph old" && after.photo !== "JPEG old";
      expect(bare, where).toBe(false);
      expect(["Old title", "Saved title"], where).toContain(after.title);
      expect(["saved", "old,saved"], where).toContain(after.codes.join());
      const kept = after.deleted.includes("hosted") ? "deleted" : hosted;
      expect(["hosted old", "deleted"], where).toContain(kept);
      outcomes.add(JSON.stringify(after));
    }
    expect(outcomes.size, "it was closed midway").toBeGreaterThan(3);
  });

  // Why this matters: the settings and the codes are one record each. The
  // page never offered the ones it finds in the saved file's folder, so after
  // a move that did not get as far as them they are as unknown as before it.
  it.each([
    ["the files cannot be listed", { of: /^the listing$/, times: 1 }],
    ["the deletions cannot be read", { of: /^meta$/, times: 1, after: 1 }],
  ])("replaces no record nobody was offered: %s", async (_why, fault) => {
    const disk = await diskWithTwoDrafts();
    const broken = failing(disk);
    const page = newPage(broken);
    page.open(TOUR);
    await flush();
    page.dom.draftRestore.click();
    await flush();
    broken.faults.reads = { ...fault };
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(false);
    expect(await page.saveTitle("New title")).toBe(false);
    expect(await page.saveCode("new")).toBe(true);
    page.close();
    await flush();
    const after = await firstOpen(disk, SAVED);
    expect(after.title).toBe("Saved title");
    expect(after.codes).toEqual(expect.arrayContaining(["new", "saved"]));
  });
});

describe("whether the page's work is backed up", () => {
  // Why this matters: the question before the tab closes is asked only where
  // no backup holds the work. A write on its way is not one: a photo still
  // being written, or everything behind a write that never ends, went with
  // the tab and nobody was asked.
  it("is no while a write is on its way, and yes once it landed", async () => {
    const disk = memoryDraftStores();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    expect(page.draft.persists()).toBe(true);
    disk.holdPutsOf = /^photo:/;
    const picture = page.draft.writeObject(photo("ph", "ph"), jpeg("JPEG"));
    const behind = page.draft.writeObject(pin("a", "a"));
    expect(page.draft.persists(), "just asked for").toBe(false);
    await flush();
    expect(page.draft.persists(), "the photo does not end").toBe(false);
    disk.releasePuts();
    expect(await Promise.all([picture, behind])).toEqual([true, true]);
    await flush();
    expect(page.draft.persists()).toBe(true);
  });

  it("is no while the draft moves to the saved file's folder", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    page.dom.draftRestore.click();
    await flush();
    expect(page.draft.persists()).toBe(true);
    disk.holdPutsOf = OBJECTS;
    const moved = page.draft.follow(SAVED);
    await flush();
    expect(page.draft.persists()).toBe(false);
    disk.releasePuts();
    expect(await within(moved, "the move")).toBe(true);
    await flush();
    expect(page.draft.persists()).toBe(true);
  });
});

describe("an object whose draft version did not read", () => {
  /** What takes the place of the object's record, or removes it. */
  const CHANGES: Record<string, (page: Page) => Promise<unknown>> = {
    "an edit": ({ draft }) => draft.writeObject(pin("hosted", "hosted new")),
    "a deletion": ({ draft }) =>
      draft.write("hosted", (s) => writeDraftDeletion(s, "hosted")),
    "an undo": ({ draft }) => draft.forgetObject("hosted"),
  };

  async function openedUnread(of: RegExp, given?: MemoryDraftStores) {
    const disk = given ?? (await diskWithDraft());
    const broken = failing(disk);
    const page = newPage(broken);
    broken.faults.reads = { of, times: 1 };
    page.open(TOUR);
    await flush();
    expect(page.ctx.placementNote).toContain(DRAFT_PART_UNREAD);
    return { disk, page };
  }

  // Why this matters: the page shows the file's version of the object, and
  // the creator changes that one. The older change was never offered, so
  // nobody decided against it. It stays for the next open, and the new change
  // is not called saved.
  it.each(Object.keys(CHANGES))("is not replaced by %s", async (name) => {
    const { disk, page } = await openedUnread(/^object:hosted$/);
    page.dom.draftRestore.click();
    await flush();
    expect(await CHANGES[name]!(page)).not.toBe(true);
    page.close();
    await flush();
    expect(await nextOpen(disk)).toEqual(OLD_WORK);
  });

  it("is not replaced where only its picture did not read", async () => {
    const { disk, page } = await openedUnread(/^photo:ph$/);
    expect(await KINDS["a photo"]!.edit(page)).toBe(false);
    page.close();
    await flush();
    expect(await nextOpen(disk)).toEqual(OLD_WORK);
  });

  it("is not replaced after the draft moved with a Finish", async () => {
    const { disk, page } = await openedUnread(/^object:hosted$/);
    page.dom.draftRestore.click();
    await flush();
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    expect(await CHANGES["an edit"]!(page)).toBe(false);
    page.close();
    await flush();
    expect(await firstOpen(disk, SAVED)).toEqual(OLD_WORK);
  });

  // Why this matters: when the draft's list cannot be read, the page does not
  // even know which objects it holds. Whatever has a file may be such work;
  // an object without one is saved, as often as it is edited, and undone.
  it.each(Object.keys(CHANGES))(
    "is not replaced by %s when the whole draft did not read",
    async (name) => {
      const { disk, page } = await openedUnread(/^the listing$/);
      expect(page.offers()).toBe(false);
      expect(await CHANGES[name]!(page)).not.toBe(true);
      expect(await page.draft.writeObject(pin("own", "own 1"))).toBe(true);
      expect(await page.draft.writeObject(pin("own", "own 2"))).toBe(true);
      expect(await page.draft.writeObject(pin("undone", "undone"))).toBe(true);
      await page.draft.forgetObject("undone");
      page.close();
      await flush();
      expect(await nextOpen(disk)).toEqual({
        ...OLD_WORK,
        objects: { ...OLD_WORK.objects, own: "own 2" },
      });
    },
  );

  it("is not brought back over its deletion when the whole draft did not read", async () => {
    const disk = await diskWithDraft();
    const store = await disk.open(draftKeyForTour(TOUR));
    await writeDraftDeletion(store, "hosted");
    const before = await nextOpen(disk);
    expect(before.deleted).toEqual(["hosted"]);
    const { page } = await openedUnread(/^the listing$/, disk);
    expect(await CHANGES["an edit"]!(page)).toBe(false);
    page.close();
    await flush();
    expect(await nextOpen(disk)).toEqual(before);
  });

  // Why this matters: a file another tab removed since holds nothing.
  it("can be written again once its file is gone", async () => {
    const { disk, page } = await openedUnread(/^object:hosted$/);
    page.dom.draftRestore.click();
    await flush();
    const store = await disk.open(draftKeyForTour(TOUR));
    await removeDraftObject(store, "hosted");
    expect(await CHANGES["an edit"]!(page)).toBe(true);
    page.close();
    await flush();
    expect(await nextOpen(disk)).toEqual({
      ...OLD_WORK,
      objects: { ...OLD_WORK.objects, hosted: "hosted new" },
    });
  });

  // Why this matters: the question named the rest of the draft, and the page
  // said that a part could not be read. "Delete it" is no word about that
  // part: it stays, is not written over, and the next open offers it.
  it.each([
    ["an object", /^object:hosted$/, { hosted: "hosted old" }],
    ["a photo", /^photo:ph$/, { ph: "ph old" }],
  ])("is left by Delete it: %s", async (_what, of, objects) => {
    const { disk, page } = await openedUnread(of);
    page.dom.draftDiscard.click();
    await flush();
    expect(page.offers()).toBe(false);
    for (const id of Object.keys(objects)) {
      expect(await page.draft.writeObject(pin(id, "new"))).toBe(false);
    }
    page.close();
    await flush();
    const left = await nextOpen(disk);
    expect(left).toMatchObject({
      deleted: [],
      title: NOTHING.title,
      codes: [],
    });
    expect(left.objects).toEqual({ ...NOTHING.objects, ...objects });
    // It read this time, so it was offered, and can be deleted.
    await openAndDelete(newPage(disk));
    expect(await nextOpen(disk)).toEqual(NOTHING);
  });

  it("is left by Delete it: a visit", async () => {
    const disk = await diskWithDraft();
    const store = await disk.open(draftKeyForTour(TOUR));
    const visit = {
      visitId: "page-1",
      atMs: 1,
      gpsAccuracyM: 3,
      baselineM: 10,
      gps: [],
      fused: [],
      codes: [],
    };
    await writeDraftVisit(store, visit);
    const { page } = await openedUnread(/^visit:/, disk);
    page.dom.draftDiscard.click();
    await flush();
    page.close();
    await flush();
    expect((await readDraft(store))?.visits).toMatchObject([
      { visitId: "page-1" },
    ]);
  });

  it("is left by a Delete it tapped after its draft moved", async () => {
    const { disk, page } = await openedUnread(/^object:hosted$/);
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    page.dom.draftDiscard.click();
    await flush();
    page.close();
    await flush();
    expect((await firstOpen(disk, SAVED)).objects).toEqual({
      ...NOTHING.objects,
      hosted: "hosted old",
    });
  });
});

describe("the printed size of a draft nobody decided on", () => {
  /** A page that shows its own default size, not the draft's. */
  async function openedWithDefault(faults?: RegExp) {
    const disk = await diskWithDraft();
    const broken = failing(disk);
    if (faults !== undefined) broken.faults.reads = { of: faults, times: 1 };
    const page = newPage(broken);
    page.open(TOUR, FILE, "16");
    await flush();
    expect(page.offers()).toBe(faults === undefined);
    return { disk, page };
  }

  // Why this matters: the field shows the page's default until a Restore. If
  // the open writes that into the draft, "Not now" and a reload offer the
  // work with the wrong poster size, and every pose is scaled by it.
  it("stays what it was after an open that was left unanswered", async () => {
    const { disk, page } = await openedWithDefault();
    page.dom.draftDismiss.click();
    await flush();
    expect(metaOf(disk, TOUR).sizeM).toBe(0.31);
  });

  // Why this matters: a code measured, and a Finish, record the size too, and
  // the creator can do both with the question still open.
  it.each([
    ["the offer waits", undefined],
    ["the draft did not read", /^the listing$/],
  ])("stays what it was through a Finish while %s", async (_which, faults) => {
    const { disk, page } = await openedWithDefault(faults);
    expect(await page.draft.saveMeta()).toBe(true);
    expect(metaOf(disk, TOUR).sizeM).toBe(0.31);
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    expect(metaOf(disk, SAVED).sizeM).toBe(0.31);
  });

  // Why this matters: what "Delete it" leaves was never offered, and the next
  // open offers it with the size its meta states. The page's default would
  // scale every pose of it.
  it.each([
    ["the codes", /^codes$/],
    ["the settings", /^settings$/],
    ["an object", /^object:hosted$/],
  ])("stays what it was when Delete it leaves %s", async (_what, of) => {
    const disk = await diskWithDraft();
    const broken = failing(disk);
    broken.faults.reads = { of, times: 1 };
    const page = newPage(broken);
    page.open(TOUR, FILE, "16");
    await flush();
    page.dom.draftDiscard.click();
    await flush();
    expect(page.offers()).toBe(false);
    expect(metaOf(disk, TOUR).sizeM).toBe(0.31);
  });

  it("stays what it was when Delete it leaves the saved file's codes", async () => {
    const disk = await diskWithTwoDrafts();
    const page = newPage(disk);
    page.open(TOUR, FILE, "16");
    await flush();
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    page.dom.draftDiscard.click();
    await flush();
    expect(metaOf(disk, SAVED).sizeM).toBe(0.31);
  });

  // Why this matters: with the whole draft gone the stored size is a deleted
  // draft's. A record that the folder might have held, and does not, keeps
  // nothing.
  it.each([false, true])(
    "goes with a draft that Delete it leaves nothing of (moved: %s)",
    async (moves) => {
      const disk = await diskWithDraft();
      filesOf(disk, TOUR).delete(SETTINGS_KEY);
      const page = newPage(disk);
      page.open(TOUR, FILE, "16");
      await flush();
      const landed =
        !moves || (await within(page.draft.follow(SAVED), "the move"));
      expect(landed).toBe(true);
      page.dom.draftDiscard.click();
      await flush();
      const url = moves ? SAVED : TOUR;
      expect(metaOf(disk, url).sizeM).toBe(0.16);
      expect(await page.draft.saveMeta()).toBe(true);
      expect(metaOf(disk, url).sizeM).toBe(0.16);
    },
  );

  // Why this matters: a size the creator typed is theirs, whatever waits.
  it("gives way to a size typed since", async () => {
    const { disk, page } = await openedWithDefault();
    page.dom.sizeInput.type("17");
    expect(await page.draft.saveMeta()).toBe(true);
    expect(metaOf(disk, TOUR).sizeM).toBe(0.17);
    page.dom.sizeInput.type("18");
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    expect(metaOf(disk, SAVED).sizeM).toBe(0.18);
  });

  // Why this matters: the poster really is 16 cm, the field's first value. A
  // size typed away and back is a size typed: with the other one stored,
  // every pose solved at the next visit is scaled by it.
  it("gives way to the first size typed again, after another was stored", async () => {
    const { disk, page } = await openedWithDefault();
    page.dom.sizeInput.type("17");
    expect(await page.draft.saveMeta()).toBe(true);
    page.dom.sizeInput.type("16");
    expect(await page.draft.saveMeta()).toBe(true);
    expect(metaOf(disk, TOUR).sizeM).toBe(0.16);
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    expect(metaOf(disk, SAVED).sizeM).toBe(0.16);
  });

  it("gives way to the first size typed again, before a Finish", async () => {
    const { disk, page } = await openedWithDefault();
    page.dom.sizeInput.type("20");
    page.dom.sizeInput.type("16");
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    expect(metaOf(disk, SAVED).sizeM).toBe(0.16);
  });

  it("gives way to the first size typed again while the draft is read", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR, FILE, "16");
    page.dom.sizeInput.type("20");
    page.dom.sizeInput.type("16");
    await flush();
    expect(page.offers()).toBe(true);
    expect(metaOf(disk, TOUR).sizeM).toBe(0.16);
  });

  // Why this matters: a measured size the creator accepts is set by the page,
  // and the meta is written after it. Accepted twice, back to the first one,
  // it is as much their word as a typed one.
  it("gives way to a size the page was told to take, and to the next", async () => {
    const { disk, page } = await openedWithDefault();
    page.dom.sizeInput.value = "17";
    expect(await page.draft.saveMeta()).toBe(true);
    expect(metaOf(disk, TOUR).sizeM).toBe(0.17);
    page.dom.sizeInput.value = "16";
    expect(await page.draft.saveMeta()).toBe(true);
    expect(metaOf(disk, TOUR).sizeM).toBe(0.16);
  });

  // Why this matters: a field emptied, or half typed, states no size. The
  // page's default would stand in for it, and that is nobody's word.
  it.each(["", "0", "-"])("stays with the field at %j", async (text) => {
    const { disk, page } = await openedWithDefault();
    page.dom.sizeInput.type(text);
    expect(await page.draft.saveMeta()).toBe(true);
    expect(metaOf(disk, TOUR).sizeM).toBe(0.31);
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    expect(metaOf(disk, SAVED).sizeM).toBe(0.31);
  });

  // Why this matters: what was typed for one tour says nothing of the next.
  it("stays what it was where the size was typed for the tour before", async () => {
    const disk = await diskWithDraft(TOUR, OTHER);
    const page = newPage(disk);
    page.open(OTHER, FILE, "16");
    await flush();
    page.dom.sizeInput.type("17");
    page.open(TOUR, FILE, "17");
    await flush();
    expect(await page.draft.saveMeta()).toBe(true);
    expect(metaOf(disk, TOUR).sizeM).toBe(0.31);
  });

  // Why this matters: with the old work gone, the field is all there is.
  it("goes with a deletion", async () => {
    const { disk, page } = await openedWithDefault();
    page.dom.draftDiscard.click();
    await flush();
    expect(metaOf(disk, TOUR).sizeM).toBe(0.16);
  });
});

describe("the printed size once nothing is left to decide", () => {
  /** What the opened tour's folder and the saved file's say after a Finish. */
  async function sizesAfterFinish(disk: MemoryDraftStores, page: Page) {
    expect(await page.draft.saveMeta()).toBe(true);
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    return [metaOf(disk, TOUR).sizeM, metaOf(disk, SAVED).sizeM];
  }

  async function restoredAt31() {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR, FILE, "16");
    await flush();
    page.dom.draftRestore.click();
    await flush();
    expect(page.dom.sizeInput.value).toBe("31");
    return { disk, page };
  }

  // Why this matters: only the start of AR refuses a field without a size, so
  // a creator who emptied it can still finish at the desk. The page's default
  // stored then is a size nobody stated, and every pose of the next visit to
  // the 31 cm poster is scaled by it.
  it.each(["", "0", "-"])(
    "stays the restored one with the field at %j",
    async (text) => {
      const { disk, page } = await restoredAt31();
      page.dom.sizeInput.type(text);
      expect(await sizesAfterFinish(disk, page)).toEqual([0.31, 0.31]);
    },
  );

  // Why this matters: the move states the size on its own, so it must not
  // depend on a write of the meta just before it.
  it("stays the restored one through a move alone", async () => {
    const { disk, page } = await restoredAt31();
    page.dom.sizeInput.type("");
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    expect(metaOf(disk, SAVED).sizeM).toBe(0.31);
  });

  // Why this matters: the same loss with no older draft. The size recorded
  // with a measured code is the one its pose was solved at.
  it("stays the typed one that was recorded, with the field emptied", async () => {
    const disk = memoryDraftStores();
    const page = newPage(disk);
    page.open(TOUR, FILE, "16");
    await flush();
    expect(page.offers()).toBe(false);
    page.dom.sizeInput.type("17");
    expect(await page.draft.saveMeta()).toBe(true);
    page.dom.sizeInput.type("");
    expect(await sizesAfterFinish(disk, page)).toEqual([0.17, 0.17]);
  });

  // Why this matters: the kept size must not outlive the next one stated.
  it("gives way to the next size typed after the field was emptied", async () => {
    const { disk, page } = await restoredAt31();
    page.dom.sizeInput.type("");
    expect(await page.draft.saveMeta()).toBe(true);
    page.dom.sizeInput.type("16");
    expect(await sizesAfterFinish(disk, page)).toEqual([0.16, 0.16]);
  });
});

describe("an edit that lands after the tour was opened again", () => {
  // Why this matters: the reopened page reads the older text and offers it.
  // Its Restore writes what it restores, so a read that did not wait for the
  // edit puts the old text over the new one, which was reported saved.
  it("is what the reopened page restores", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    page.dom.draftRestore.click();
    await flush();
    disk.holdPutsOf = OBJECTS;
    const edit = KINDS["an object"]!.edit(page);
    page.close();
    page.open(TOUR);
    await flush();
    disk.releasePuts();
    expect(await within(edit, "the edit")).toBe(true);
    await flush();
    expect(page.offers()).toBe(true);
    page.dom.draftRestore.click();
    await flush();
    page.close();
    await flush();
    expect((await nextOpen(disk)).objects["a"]).toBe("a new");
  });

  // Why this matters: the same through a Finish: the edit is made while the
  // draft is being copied, and the creator opens the file just saved.
  it("is what the saved file restores after a Finish", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    page.dom.draftRestore.click();
    await flush();
    disk.holdPutsOf = OBJECTS;
    const moved = page.draft.follow(SAVED);
    await flush();
    const edit = KINDS["an object"]!.edit(page);
    page.open(SAVED);
    await flush();
    disk.releasePuts();
    await within(Promise.all([moved, edit]), "the move");
    await flush();
    expect(page.offers()).toBe(true);
    page.dom.draftRestore.click();
    await flush();
    page.close();
    await flush();
    expect((await nextOpen(disk, SAVED)).objects["a"]).toBe("a new");
  });
});

/** A file that has object a itself, and a draft that says nothing more. */
const WITH_A = tourOf([pin("hosted", "hosted"), pin("a", "a old")]);

async function diskWithSpentDraft(): Promise<MemoryDraftStores> {
  const disk = memoryDraftStores();
  const page = newPage(disk);
  page.open(TOUR, WITH_A);
  await flush();
  await page.draft.writeObject(pin("a", "a old"));
  await page.draft.saveMeta();
  page.close();
  await flush();
  return disk;
}

describe("a draft with nothing the file does not have", () => {
  // Why this matters: the reopened page finds the draft used up and removes
  // it. The edit that was still on its way is not used up: the file does not
  // have it, and removed with the rest it is gone without a word.
  it("keeps the edit that was on its way when it was opened", async () => {
    const disk = await diskWithSpentDraft();
    const page = newPage(disk);
    page.open(TOUR, WITH_A);
    await flush();
    await page.draft.writeObject(pin("a", "a old"));
    disk.holdPutsOf = OBJECTS;
    const edit = KINDS["an object"]!.edit(page);
    page.close();
    page.open(TOUR, WITH_A);
    await flush();
    disk.releasePuts();
    expect(await within(edit, "the edit")).toBe(true);
    await flush();
    expect((await nextOpen(disk, TOUR, WITH_A)).objects["a"]).toBe("a new");
  });

  // Why this matters: the save arrived while the draft was still being read.
  // Its end cleaned up in the saved tour's folder under the old address, and
  // the edit the creator made meanwhile was hidden there.
  it("keeps an edit made during its read when a save moves it", async () => {
    const disk = await diskWithSpentDraft();
    const broken = brokenReads(disk);
    const gate = gateway();
    broken.reads.of = OBJECTS;
    broken.reads.waiting = gate.shut;
    const page = newPage(broken);
    page.open(TOUR, WITH_A);
    await flush();
    page.ctx.tourDocument.edit(pin("a", "a new"), "the text");
    const moved = page.draft.follow(SAVED);
    await flush();
    gate.open();
    broken.reads.waiting = null;
    expect(await within(moved, "the move")).toBe(true);
    await flush();
    expect(page.takesEdits()).toBe(true);
    expect(metaOf(disk, SAVED).tourUrl).toBe(SAVED);
    expect((await nextOpen(disk, SAVED, WITH_A)).objects["a"]).toBe("a new");
  });
});

describe("a save that lands while the draft is still being opened", () => {
  // Why this matters: a code measured before the draft was open is written by
  // the open itself. When the save had moved the draft away by then, the code
  // went into the folder of the file the creator no longer opens.
  it.each(["the folder opens", "the draft is read"])(
    "takes the code measured before along: %s",
    async (still) => {
      const disk = await diskWithDraft();
      const broken = brokenReads(disk);
      const gate = gateway();
      const opening = still === "the folder opens";
      if (opening) disk.holdOpenOf.add(draftKeyForTour(TOUR));
      else {
        broken.reads.of = OBJECTS;
        broken.reads.waiting = gate.shut;
      }
      const page = newPage(broken);
      page.open(TOUR);
      expect(await page.saveCode("new")).toBe(true);
      await flush();
      const moved = page.draft.follow(SAVED);
      await flush();
      disk.releaseOpens();
      gate.open();
      broken.reads.waiting = null;
      expect(await within(moved, "the move")).toBe(true);
      await flush();
      expect(await nextOpen(disk, SAVED)).toEqual({
        ...OLD_WORK,
        codes: ["new", "old"],
      });
    },
  );
});

describe("a Finish while a Delete it is being written", () => {
  // Why this matters: the tour is the same one under the saved file's name.
  // An edit that waited for the answer must go on once the answer is given;
  // it and all that followed waited for good, and went with the tour.
  it("lets the waiting edit go on", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    page.ctx.tourDocument.edit(pin("hosted", "hosted new"), "the text");
    disk.holdPutsOf = /^meta$/;
    page.dom.draftDiscard.click();
    await flush();
    const moved = page.draft.follow(SAVED);
    await flush();
    disk.releasePuts();
    expect(await within(moved, "the move")).toBe(true);
    await flush();
    expect(page.ctx.store.draftGate.holding()).toBe(false);
    expect(page.takesEdits()).toBe(true);
    expect(await nextOpen(disk, SAVED)).toEqual({
      ...NOTHING,
      objects: { hosted: "hosted new" },
    });
  });
});

describe("a move between two folders that both hold codes", () => {
  const savedCodes = (disk: MemoryDraftStores) =>
    (
      JSON.parse(filesOf(disk, SAVED).get(CODES_KEY) as string) as {
        levels: Code[];
      }
    ).levels;
  /** The opened tour's draft moved beside another one, as a Finish does. */
  async function movedBeside(answer: "restored" | "undecided") {
    const disk = await diskWithTwoDrafts();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    if (answer === "restored") page.dom.draftRestore.click();
    await flush();
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    await flush();
    return { disk, page };
  }

  // Why this matters: a code is measured by standing at the poster again.
  // Both drafts hold one that no file has, and the codes are one record: the
  // moved one must not take the place of the one nobody was offered.
  it.each(["restored", "undecided"] as const)(
    "keeps the codes of both: the moved draft %s",
    async (answer) => {
      const { disk } = await movedBeside(answer);
      expect(await firstOpen(disk, SAVED)).toEqual({
        ...OLD_WORK,
        codes: ["old", "saved"],
      });
    },
  );

  // Why this matters: the page writes its codes as a whole record after the
  // move too, and it knows only those it measured or was offered.
  it.each(["restored", "undecided"] as const)(
    "keeps them through the next measured code: the moved draft %s",
    async (answer) => {
      const { disk, page } = await movedBeside(answer);
      expect(await page.saveCode("new")).toBe(true);
      page.close();
      await flush();
      expect((await firstOpen(disk, SAVED)).codes).toEqual([
        "new",
        "old",
        "saved",
      ]);
    },
  );

  // Why this matters: a Restore after the move brings back what the offer
  // named, and it named nothing of the other draft.
  it("keeps them through a Restore after the move", async () => {
    const { disk, page } = await movedBeside("undecided");
    expect((await found(page)).codes, "offered").toEqual(["old"]);
    await flush();
    expect(await page.saveCode("new")).toBe(true);
    page.close();
    await flush();
    expect((await firstOpen(disk, SAVED)).codes).toEqual([
      "new",
      "old",
      "saved",
    ]);
  });

  // Why this matters: a poster measured again has the same id. The moved
  // measurement is the one the creator worked with, and once the page no
  // longer keeps it (the hosted file holds it), the other one is stale.
  it("keeps the moved version of a code both have, for good", async () => {
    const disk = await diskWithTwoDrafts();
    const stale = { id: "old", json: '{"code":"stale"}' };
    filesOf(disk, SAVED).set(
      CODES_KEY,
      JSON.stringify({ level: stale, levels: [stale, code("saved")] }),
    );
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    page.dom.draftRestore.click();
    await flush();
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    expect(savedCodes(disk)).toEqual([code("old"), code("saved")]);
    page.codes.kept.clear();
    expect(await page.saveCode("new")).toBe(true);
    expect(savedCodes(disk)).toEqual([code("new"), code("saved")]);
  });

  const stale = { id: "old", json: '{"code":"stale"}' };
  /** The opened tour's draft, and one in the saved file's folder that holds
   *  an older version of the same code. */
  async function besideAStaleOne() {
    const disk = await diskWithTwoDrafts();
    filesOf(disk, SAVED).set(
      CODES_KEY,
      JSON.stringify({ level: stale, levels: [stale, code("saved")] }),
    );
    const broken = failing(disk);
    const page = newPage(broken);
    page.open(TOUR);
    await flush();
    return { disk, page, broken };
  }

  // Why this matters: the same where the codes of the move did not land. The
  // page's next write brings the two together then, and the version it wrote
  // over must not come back once the page no longer keeps that code.
  it.each([
    ["the read of the codes", "before", "reads", /^codes$/],
    ["the write of the codes", "before", "writes", /^codes$/],
    ["the listing", "before", "reads", /^the listing$/],
    ["the read of the codes", "after", "reads", /^codes$/],
  ] as const)(
    "keeps the page's version for good: %s fails, restored %s the move",
    async (_what, restored, op, of) => {
      const { disk, page, broken } = await besideAStaleOne();
      if (restored === "before") page.dom.draftRestore.click();
      await flush();
      broken.faults[op] = { of, times: 1 };
      expect(await within(page.draft.follow(SAVED), "the move")).toBe(false);
      expect(savedCodes(disk)).toEqual([stale, code("saved")]);
      if (restored === "after") page.dom.draftRestore.click();
      await flush();
      expect(await page.saveCode("new")).toBe(true);
      expect(savedCodes(disk)).toEqual([
        code("old"),
        code("new"),
        code("saved"),
      ]);
      page.codes.kept.clear();
      expect(await page.saveCode("newer")).toBe(true);
      expect(savedCodes(disk)).toEqual([code("newer"), code("saved")]);
    },
  );

  // Why this matters: a code first measured after such a move is no version
  // the draft moved with. The one in the saved file's folder was never
  // offered, and once the page's is undone it is the only one there is.
  it("keeps the other version of a code measured only after such a move", async () => {
    const { disk, page, broken } = await besideAStaleOne();
    page.dom.draftRestore.click();
    await flush();
    const other = { id: "saved", json: '{"code":"saved"}' };
    broken.faults.reads = { of: /^codes$/, times: 1 };
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(false);
    page.codes.kept.set("saved", { id: "saved", json: '{"code":"again"}' });
    expect(await page.saveCode("new")).toBe(true);
    expect(savedCodes(disk)).not.toContainEqual(other);
    page.codes.kept.delete("saved");
    expect(await page.saveCode("newer")).toBe(true);
    expect(savedCodes(disk)).toContainEqual(other);
  });

  // Why this matters: the same loss by another way. Codes that cannot be read
  // cannot be kept in a new record, so the old record has to stay.
  it("replaces no codes it cannot read, and says so", async () => {
    const disk = await diskWithTwoDrafts();
    // The saved file's record only: the opened tour's reads.
    let failsThere = true;
    const page = newPage({
      open: async (key) => {
        const store = await disk.open(key);
        return {
          ...store,
          getText: (k: string) =>
            failsThere && k === CODES_KEY && key === draftKeyForTour(SAVED)
              ? Promise.reject(new DOMException("no", "NotReadableError"))
              : store.getText(k),
        };
      },
    });
    page.open(TOUR);
    await flush();
    page.dom.draftRestore.click();
    await flush();
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(false);
    expect((await firstOpen(disk, SAVED)).codes).toEqual(["saved"]);
    expect(await page.saveCode("new")).toBe(false);
    failsThere = false;
    expect(await page.saveCode("newer")).toBe(true);
    page.close();
    await flush();
    expect((await firstOpen(disk, SAVED)).codes).toEqual([
      "new",
      "newer",
      "old",
      "saved",
    ]);
  });

  it("leaves the other draft its codes when the merged record does not land", async () => {
    const disk = await diskWithTwoDrafts();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    disk.failPutsOf = new RegExp(`^${CODES_KEY}$`);
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(false);
    disk.failPutsOf = null;
    expect((await firstOpen(disk, SAVED)).codes).toEqual(["saved"]);
    expect(await page.saveCode("new")).toBe(true);
    expect((await firstOpen(disk, SAVED)).codes).toEqual([
      "new",
      "old",
      "saved",
    ]);
  });

  // Why this matters: "Delete it" is about the version that was offered. The
  // move never brought the codes, so the saved file's own measurement of the
  // same poster is still there, and nobody was asked about it.
  it.each(["before", "after"])(
    "leaves the other version of a code to Delete it, with one measured %s it",
    async (when) => {
      const { disk, page, broken } = await besideAStaleOne();
      broken.faults.reads = { of: /^the listing$/, times: 1 };
      expect(await within(page.draft.follow(SAVED), "the move")).toBe(false);
      if (when === "before") page.codes.kept.set("new", code("new"));
      page.dom.draftDiscard.click();
      await flush();
      expect(page.offers()).toBe(false);
      expect(await page.saveCode("new")).toBe(true);
      expect(savedCodes(disk)).toEqual([code("new"), stale, code("saved")]);
    },
  );

  // Why this matters: the page's own newer measurement of that poster went
  // along with the move. The deletion is no word about it, so the older one
  // in the folder stays the older one.
  it("keeps the page's version of a code over the other one after Delete it", async () => {
    const { disk, page, broken } = await besideAStaleOne();
    const again = { id: "old", json: '{"code":"again"}' };
    page.codes.kept.set("old", again);
    broken.faults.reads = { of: /^the listing$/, times: 1 };
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(false);
    page.dom.draftDiscard.click();
    await flush();
    expect(savedCodes(disk)).toEqual([again, code("saved")]);
    page.codes.kept.clear();
    expect(await page.saveCode("new")).toBe(true);
    expect(savedCodes(disk)).toEqual([code("new"), code("saved")]);
  });

  // Why this matters: codes the creator deleted there, not swept yet, must
  // not come back because another draft moved in.
  it("does not bring back codes that were deleted there", async () => {
    const disk = await diskWithTwoDrafts();
    await otherTab(disk, { rejects: CODES_REJECTED }, SAVED);
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    expect((await firstOpen(disk, SAVED)).codes).toEqual(["old"]);
  });
});

describe("Delete it after a move beside another draft", () => {
  /** The opened tour's draft, not answered, beside the saved file's. */
  async function movedBeside(leaves?: string, fault?: Fault) {
    const disk = await diskWithTwoDrafts();
    if (leaves !== undefined) filesOf(disk, TOUR).delete(leaves);
    const broken = failing(disk);
    const page = newPage(broken);
    page.open(TOUR);
    await flush();
    if (fault !== undefined) broken.faults.reads = fault;
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(
      fault === undefined,
    );
    return { disk, page };
  }
  async function deleteIt(page: Page): Promise<void> {
    page.dom.draftDiscard.click();
    await flush();
    expect(page.offers()).toBe(false);
  }

  // Why this matters: the saved file was opened before and has a measured code
  // of its own waiting. The offer named the opened tour's draft only, so its
  // answer is no word about that code, and measuring it again means standing
  // at the poster again.
  it("leaves the saved file its own codes", async () => {
    const { disk, page } = await movedBeside();
    await deleteIt(page);
    page.close();
    await flush();
    expect(await firstOpen(disk, SAVED)).toEqual({
      ...NOTHING,
      codes: ["saved"],
    });
  });

  it.each(["before", "after"])(
    "leaves them beside a code measured %s it",
    async (when) => {
      const { disk, page } = await movedBeside();
      const saved = when === "before" ? await page.saveCode("new") : undefined;
      await deleteIt(page);
      expect(saved ?? (await page.saveCode("new"))).toBe(true);
      page.close();
      await flush();
      expect(await firstOpen(disk, SAVED)).toEqual({
        ...NOTHING,
        codes: ["new", "saved"],
      });
    },
  );

  // Why this matters: the tab can close right after the deletion landed. What
  // was not offered is there then too.
  it("leaves them when the tab closes right after it", async () => {
    const { disk, page } = await movedBeside();
    holdAllButMeta(disk);
    await deleteIt(page);
    expect((await firstOpen(disk, SAVED)).codes).toContain("saved");
  });

  // Why this matters: the settings are one record. The moved draft had none,
  // so the one in the folder is the saved file's own.
  it("leaves the saved file its own settings", async () => {
    const { disk, page } = await movedBeside(SETTINGS_KEY);
    await deleteIt(page);
    page.close();
    await flush();
    expect(await firstOpen(disk, SAVED)).toEqual({
      ...NOTHING,
      title: "Saved title",
      codes: ["saved"],
    });
  });

  // Why this matters: a move that broke off brought neither record, so both in
  // the folder are the saved file's own. Codes the page measured are written
  // into the same record, and must not take their place.
  it.each([false, true])(
    "leaves it both when the move broke off (a code measured: %s)",
    async (measured) => {
      const { disk, page } = await movedBeside(undefined, {
        of: /^the listing$/,
        times: 1,
      });
      if (measured) page.codes.kept.set("new", code("new"));
      await deleteIt(page);
      page.close();
      await flush();
      const { title, codes } = await firstOpen(disk, SAVED);
      expect({ title, codes }).toEqual({
        title: "Saved title",
        codes: measured ? ["new", "saved"] : ["saved"],
      });
    },
  );

  // Why this matters: what was offered is gone for good, in a folder with a
  // record of its own as in any other.
  it("takes the moved settings, and the next ones are saved", async () => {
    const { disk, page } = await movedBeside();
    await deleteIt(page);
    expect(await page.saveTitle("New title")).toBe(true);
    page.close();
    await flush();
    expect(await firstOpen(disk, SAVED)).toEqual({
      ...NOTHING,
      title: "New title",
      codes: ["saved"],
    });
  });
});

describe("Delete it where a whole record did not read", () => {
  // Why this matters: the page says that a part could not be read, and offers
  // the rest. The answer is about the rest: the part is offered once it reads.
  it.each([
    ["the settings", /^settings$/, { title: "Old title" }],
    ["the codes", /^codes$/, { codes: ["old"] }],
  ])("leaves %s for the next open", async (_what, of, left) => {
    const disk = await diskWithDraft();
    const broken = failing(disk);
    const page = newPage(broken);
    broken.faults.reads = { of, times: Infinity };
    page.open(TOUR);
    await flush();
    expect(page.ctx.placementNote).toContain(DRAFT_PART_UNREAD);
    page.dom.draftDiscard.click();
    await flush();
    expect(page.offers()).toBe(false);
    broken.mend();
    page.close();
    await flush();
    expect(await nextOpen(disk)).toEqual({ ...NOTHING, ...left });
  });
});

describe("a move into a folder that has a draft of its own", () => {
  // Why this matters: what the saved tour's folder had deleted is a matter of
  // that folder. A late write there must not mark the moved work as deleted.
  it("keeps the moved work that the other draft had deleted", async () => {
    const disk = await diskWithDraft(TOUR, SAVED);
    const page = newPage(disk);
    page.open(SAVED);
    await flush();
    disk.holdPutsOf = OBJECTS;
    const late = [
      page.draft.writeObject(pin("c", "c first")),
      page.draft.writeObject(pin("c", "c last")),
    ];
    page.close();
    await flush();
    await otherTab(disk, { rejects: "b" }, SAVED);
    page.open(TOUR);
    await flush();
    const moved = page.draft.follow(SAVED);
    await flush();
    disk.releasePuts();
    expect(await within(moved, "the move")).toBe(true);
    await within(Promise.all(late), "the late writes");
    await flush();
    expect(await firstOpen(disk, SAVED)).toEqual({
      ...OLD_WORK,
      objects: { ...OLD_WORK.objects, c: "c last" },
    });
  });

  // Why this matters: the reverse. What was deleted there and not swept yet
  // must not come back because another draft moved in.
  it("does not bring back what was deleted there", async () => {
    const disk = await diskWithDraft(TOUR, SAVED);
    await otherTabWrites(disk, "c", "c deleted", SAVED);
    await otherTab(disk, { rejects: "c" }, SAVED);
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    await flush();
    expect(await firstOpen(disk, SAVED)).toEqual(OLD_WORK);
  });
});

describe("any order of opening, answering, editing, moving and failing", () => {
  // Why this matters: the orders above are the ones somebody thought of. What
  // the creator was told is saved must be offered, what was told deleted must
  // not be, what was told failed must have changed nothing else, no record
  // nobody was offered may be replaced, and no order may leave a write
  // waiting for ever.
  //
  // The seeds are not any four: with each of these defects put back, they
  // fail - codes that did not read at first taken for offered (27, 29), the
  // saved file's version removed before the moved one is read (all four), its
  // codes replaced by the moved ones (all four),
  // its settings and codes not marked as unread before the copy (5, 8).
  const SEEDS = [5, 8, 27, 29];

  it("leaves what the creator was told", async () => {
    const seen = new Map<string, number>();
    for (const seed of SEEDS) {
      await fc.assert(
        fc.asyncProperty(
          fc.boolean(),
          fc.boolean(),
          anySteps,
          fc.boolean(),
          async (deletes, torn, tail, two) => {
            const run = await newRun(two);
            await run.take({ do: "open", url: TOUR });
            if (deletes) await run.take({ do: "answer", with: "delete" });
            for (const step of tail) await run.take(step);
            expect(await run.end(torn)).toEqual([]);
            for (const what of run.seen()) {
              seen.set(what, (seen.get(what) ?? 0) + 1);
            }
          },
        ),
        // A failure is told as found: shrinking takes minutes. After a change
        // of the draft's queue, run other seeds too, a few hundred runs each.
        { seed, numRuns: 40, endOnFailure: true },
      );
    }
    // Not a property that holds because nothing happened.
    for (const what of [
      "edit true",
      "edit false",
      "deleted true",
      "deleted false",
      "moved true",
      "moved false",
    ]) {
      expect(seen.get(what) ?? 0, what).toBeGreaterThan(0);
    }
  }, 120_000);
});
