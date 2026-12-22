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
  META_KEY,
  objectKey,
  writeDraftDeletion,
  writeDraftObject,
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
  const clicks: (() => void)[] = [];
  return {
    hidden: true,
    disabled: false,
    textContent: "",
    value: "",
    addEventListener: (_type: string, listener: () => void) => {
      clicks.push(listener);
    },
    click: () => {
      for (const listener of clicks) listener();
    },
  };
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
  const codes: { inHand: Code | null; restored: Code[] } = {
    inHand: null,
    restored: [],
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
      },
      notHosted: () => (codes.inHand === null ? [] : [codes.inHand]),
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
    open: (url: string, file: TourManifest = FILE): void => {
      close();
      dom.sizeInput.value = SIZE_CM[url.trim()] ?? "20";
      ctx.tourDocument.open(file);
      draft.present(url);
    },
    offers: () => !dom.draftOffer.hidden,
    /** The page takes edits: nothing is being read, asked or deleted. */
    takesEdits: () => draft.readyForAr(),
    saveCode: (id: string): Promise<boolean> => {
      codes.inHand = code(id);
      return draft.saveCodes({
        level: codes.inHand,
        levels: [codes.inHand],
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

const OLD_WORK: Found = {
  objects: { hosted: "hosted old", a: "a old", b: "b old", ph: "ph old" },
  deleted: [],
  title: "Old title",
  codes: ["old"],
  photo: "JPEG old",
};

/** Leaves a draft with one of everything on the disk, written by a page. */
async function leaveDraft(disk: MemoryDraftStores, url: string): Promise<void> {
  const page = newPage(disk);
  page.open(url);
  await flush();
  const { draft } = page;
  await Promise.all([
    draft.writeObject(pin("hosted", "hosted old")),
    draft.writeObject(pin("a", "a old")),
    draft.writeObject(pin("b", "b old")),
    draft.writeObject(photo("ph", "ph old"), jpeg("JPEG old")),
    page.saveTitle("Old title"),
    page.saveCode("old"),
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
        codes: ["code-3"],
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

type Thing = "a" | "b" | "title" | "code";
type Step =
  | { do: "open"; url: string }
  | { do: "close" }
  | { do: "answer"; with: "delete" | "dismiss" | "restore" }
  | { do: "edit"; thing: Thing }
  | {
      do: "hold";
      what: "everything" | "the meta" | "the objects" | "all but the meta";
    }
  | { do: "release" }
  | { do: "wait" };

const anyStep: fc.Arbitrary<Step> = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.record({
      do: fc.constant("open" as const),
      url: fc.constantFrom(TOUR, TOUR, OTHER),
    }),
  },
  { weight: 1, arbitrary: fc.constant<Step>({ do: "close" }) },
  {
    weight: 4,
    arbitrary: fc.record({
      do: fc.constant("answer" as const),
      with: fc.constantFrom(
        "delete" as const,
        "delete" as const,
        "delete" as const,
        "dismiss" as const,
        "restore" as const,
      ),
    }),
  },
  {
    weight: 7,
    arbitrary: fc.record({
      do: fc.constant("edit" as const),
      thing: fc.constantFrom<Thing>("a", "b", "title", "code"),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      do: fc.constant("hold" as const),
      what: fc.constantFrom(
        "everything" as const,
        "the meta" as const,
        "the objects" as const,
        "all but the meta" as const,
      ),
    }),
  },
  { weight: 2, arbitrary: fc.constant<Step>({ do: "release" }) },
  { weight: 1, arbitrary: fc.constant<Step>({ do: "wait" }) },
);

/** What the creator may find of one thing at the next open: exactly the last
 *  edit, or nothing. Both are allowed only where two orders are honest: a
 *  deletion given while the last edit still waited, or closed on. */
interface Expected {
  last: string | undefined;
  /** The last edit's write has ended. */
  settled: boolean;
  /** It had not when the tour was opened last: that read may have missed the
   *  object, and "Delete it" deletes only what the read saw. */
  missable: boolean;
  mayBeGone: boolean;
}

const HOLDS = {
  everything: [/./, /./],
  "the meta": [/^meta$/, null],
  "the objects": [OBJECTS, OBJECTS],
  "all but the meta": [NOT_META, NOT_META],
} as const;

type Model = Record<string, Record<Thing, Expected>>;

const fresh = (last?: string): Expected => ({
  last,
  settled: true,
  missable: false,
  mayBeGone: false,
});

/** One page, its disk and what the creator may expect of both tours. */
async function newRun() {
  const disk = await diskWithDraft();
  const page = newPage(disk);
  const expected: Model = {
    [TOUR]: {
      a: fresh("a old"),
      b: fresh("b old"),
      title: fresh("Old title"),
      code: fresh("old"),
    },
    [OTHER]: { a: fresh(), b: fresh(), title: fresh(), code: fresh() },
  };
  /** Every code a tour ever had, and those a landed deletion took. */
  const codes: Record<string, { had: Set<string>; gone: Set<string> }> = {
    [TOUR]: { had: new Set(["old"]), gone: new Set() },
    [OTHER]: { had: new Set(), gone: new Set() },
  };
  const touched = new Set([TOUR]);
  const edits: Promise<boolean>[] = [];
  let open: string | null = null;

  async function deleteIt(url: string): Promise<void> {
    const at = expected[url]!;
    const before = structuredClone(at);
    page.dom.draftDiscard.click();
    await flush();
    const done = !page.offers();
    for (const thing of Object.keys(at) as Thing[]) {
      const { settled, missable } = before[thing];
      if (done && settled && !missable) at[thing] = fresh();
      else at[thing].mayBeGone = true;
    }
    if (done && before.code.settled) {
      for (const id of codes[url]!.had) codes[url]!.gone.add(id);
    }
  }

  async function answer(
    url: string,
    how: "delete" | "dismiss" | "restore",
  ): Promise<void> {
    if (how === "delete") await deleteIt(url);
    else if (how === "restore") page.dom.draftRestore.click();
    else page.dom.draftDismiss.click();
  }

  function edit(url: string, thing: Thing): void {
    const text = `${thing}-${String(edits.length + 1)}`;
    const now: Expected = {
      last: text,
      settled: false,
      missable: false,
      mayBeGone: false,
    };
    expected[url]![thing] = now;
    const write = (): Promise<boolean> => {
      if (thing === "title") return page.saveTitle(text);
      if (thing === "code") {
        codes[url]!.had.add(text);
        return page.saveCode(text);
      }
      return page.draft.writeObject(pin(thing, text));
    };
    edits.push(
      write().then((ok) => {
        now.settled = true;
        return ok;
      }),
    );
  }

  async function openTour(url: string): Promise<void> {
    touched.add(url);
    // The settings and codes are read behind their own writes.
    for (const thing of ["a", "b"] as const) {
      const now = expected[url]![thing];
      now.missable = !now.settled;
    }
    page.open(url);
    await flush();
  }

  /** What the page offers no button for at the moment does nothing. */
  async function tap(
    url: string,
    step: Extract<Step, { do: "answer" | "edit" }>,
  ): Promise<void> {
    if (step.do === "edit") {
      if (page.takesEdits()) edit(url, step.thing);
    } else if (page.offers()) {
      await answer(url, step.with);
    }
  }

  async function take(step: Step): Promise<void> {
    if (step.do === "open") {
      open = step.url;
      await openTour(step.url);
    } else if (step.do === "close") {
      open = null;
      page.close();
    } else if (step.do === "hold") {
      [disk.holdPutsOf, disk.holdRemovesOf] = HOLDS[step.what];
    } else if (step.do === "answer" || step.do === "edit") {
      if (open !== null) await tap(open, step);
    } else {
      if (step.do === "release") disk.releasePuts();
      await flush();
    }
  }

  /** What is wrong with `url` as a new page finds it. */
  async function wrongWith(url: string): Promise<string[]> {
    const wrong: string[] = [];
    const found = await nextOpen(disk, url);
    const at = expected[url]!;
    const check = (what: Thing, got: string | undefined): void => {
      const { last, mayBeGone } = at[what];
      if (got !== last && !(mayBeGone && got === undefined)) {
        wrong.push(`${url}: ${what} is ${String(got)}, not ${String(last)}`);
      }
    };
    check("a", found.objects["a"]);
    check("b", found.objects["b"]);
    check("title", found.title);
    const { last, mayBeGone } = at.code;
    if (last !== undefined && !mayBeGone && !found.codes.includes(last)) {
      wrong.push(`${url}: the code ${last} is lost`);
    }
    for (const id of found.codes.filter((c) => codes[url]!.gone.has(c))) {
      wrong.push(`${url}: the deleted code ${id} is back`);
    }
    const meta = metaOf(disk, url);
    if (meta.tourUrl !== url || meta.sizeM !== Number(SIZE_CM[url]) / 100) {
      wrong.push(`${url}: the meta is ${JSON.stringify(meta)}`);
    }
    return wrong;
  }

  return {
    take,
    /** Lets everything run out, and says what is not as it should be. */
    end: async (): Promise<string[]> => {
      disk.releasePuts();
      const landed = await within(Promise.all(edits), "an edit");
      page.close();
      await flush();
      const wrong = landed.every(Boolean) ? [] : ["an edit said not saved"];
      for (const url of touched) wrong.push(...(await wrongWith(url)));
      return wrong;
    },
    edits: () => edits.length,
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
      expect(await page.draft.writeObject(pin("a", "a new"))).toBe(true);
      await flush();
      expect(await nextOpen(disk)).toEqual({
        ...OLD_WORK,
        objects: { ...OLD_WORK.objects, a: "a new" },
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

describe("any order of opening, deleting, editing and waiting", () => {
  // Why this matters: the orders above are the ones somebody thought of. What
  // was edited last must be offered, what was deleted must not be, and no
  // order may leave a write waiting for ever.
  it("offers the last edits and nothing deleted", async () => {
    let edits = 0;
    await fc.assert(
      fc.asyncProperty(
        fc.array(anyStep, { minLength: 6, maxLength: 18 }),
        async (tail) => {
          const run = await newRun();
          await run.take({ do: "open", url: TOUR });
          await run.take({ do: "answer", with: "delete" });
          for (const step of tail) await run.take(step);
          expect(await within(run.end(), "the sequence")).toEqual([]);
          edits += run.edits();
        },
      ),
      { seed: 20_261, numRuns: 40, endOnFailure: true },
    );
    // Not a property that holds because nothing was edited.
    expect(edits).toBeGreaterThan(40);
  }, 60_000);
});
