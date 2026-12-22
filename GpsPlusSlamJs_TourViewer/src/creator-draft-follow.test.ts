/**
 * The phone draft's `follow` (debug-captures plan, Q-I) in isolation: the
 * file a Finish saved of a tour opened from a file opens under the tour's
 * own id once its save wrote one, so the draft is copied to that key and
 * written there from then on. The composed walk - two Finishes, the
 * reopen of the saved file - is in `tour-document-parity.test.ts`.
 *
 * Why these tests matter: a copy that drops a photo's bytes, overwrites a
 * write made while it ran, or claims success over a file it could not
 * read loses a creator's work on the next open of the saved file - and
 * nothing on screen would say so.
 */
import { describe, expect, it } from "vitest";
import type {
  TourObject,
  TourPin,
} from "gps-plus-slam-app-framework/ar/tour-manifest";

import { TOUR_OBJECT_RECORD_FORMAT } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { draftKeyForTour } from "./authoring-draft.js";
import { wireCreatorDraft } from "./creator-draft.js";
import {
  CODES_KEY,
  CODES_REJECTED,
  META_KEY,
  objectKey,
  photoKey,
  SETTINGS_REJECTED,
} from "./draft-persistence.js";
import {
  DRAFT_PART_UNREAD,
  parseSettingsRecord,
  SETTINGS_KEY,
} from "./tour-document-draft.js";
import {
  memoryDraftOps,
  memoryDraftStores,
} from "./test-support/memory-draft-stores.js";
import { settle } from "./test-support/settle.js";
import { tourOf } from "./test-support/tour-of.js";
import {
  createTourViewerSession,
  createTourViewerStore,
} from "./tour-viewer-session.js";
import { createVisitLog } from "./visit-log.js";
import { stationContent, storyOf } from "./test-support/station-content.js";

const OLD = "local-file:00000000000000000000000000000001";
const NEW = "local-file:tour:0123456789abcdef0123456789abcdef";

function pin(id: string, label = id): TourPin {
  return {
    id,
    kind: "shortText",
    view: "pin",
    caption: label,
    createdAtIso: "2026-10-20T00:00:00.000Z",
    geo: { lat: 48.52, lon: 9.05, alt: 340, rotation: [0, 0, 0, 1] },
  };
}

/** One browser's namespaces; `unreadable` reads back as missing. */
function namespaces(options: { unreadable?: string } = {}) {
  const ns = memoryDraftStores();
  if (options.unreadable !== undefined) ns.unreadable.add(options.unreadable);
  return Object.assign(ns, {
    files: (url: string) =>
      ns.spaces.get(draftKeyForTour(url)) ?? new Map<string, Blob | string>(),
  });
}

function element() {
  const clicks: (() => void)[] = [];
  return {
    hidden: true,
    disabled: false,
    textContent: "",
    value: "0.2",
    addEventListener: (_type: string, listener: () => void) => {
      clicks.push(listener);
    },
    /** A tap on it: its listeners, in order. */
    click: () => {
      for (const listener of clicks) listener();
    },
  };
}

/** Until the draft's writes have stopped. */
function flush(): Promise<void> {
  return settle(() => [memoryDraftOps()]);
}

/** A code this page measured: what its codes facade holds. */
type PageCode = { id: string; json: string };

async function wired(
  ns: ReturnType<typeof namespaces>,
  tour = tourOf([pin("a")]),
  url = OLD,
  pageCode: PageCode | null = null,
) {
  const store = createTourViewerStore();
  const ctx = createTourViewerSession(store);
  ctx.tourDocument.open(tour);
  const dom = {
    sizeInput: element(),
    draftOffer: element(),
    draftOfferText: element(),
    draftRestore: element(),
    draftDismiss: element(),
    draftDiscard: element(),
  };
  const draft = wireCreatorDraft({
    ctx,
    dom: dom as never,
    openDraftStore: ns.open,
    visitLog: createVisitLog(),
    codes: {
      inHand: () => pageCode,
      restoreInHand: () => undefined,
      restoreLevels: () => undefined,
      notHosted: () => (pageCode === null ? [] : [pageCode]),
    } as never,
    wizard: { revealStep: () => undefined },
    sessionLive: () => false,
    syncPreviews: () => undefined,
    render: () => undefined,
  });
  draft.present(url);
  await flush();
  return { ctx, draft, dom };
}

describe("the phone's draft of an older format", () => {
  // Why: the sample's key is stable and its rebuilt file is never refused,
  // so a draft an older build left there is met only by this open. Its
  // frames no longer read, so kept it would restore half a tour.
  it("is gone when its tour opens, and the open starts a new one", async () => {
    const ns = namespaces();
    const files = new Map<string, Blob | string>([
      [META_KEY, JSON.stringify({ format: 4, tourUrl: OLD })],
      [objectKey("old"), JSON.stringify({ id: "old" })],
      [SETTINGS_KEY, JSON.stringify({ stations: [] })],
    ]);
    ns.spaces.set(draftKeyForTour(OLD), files);
    await wired(ns);
    expect(files.has(objectKey("old"))).toBe(false);
    expect(files.has(SETTINGS_KEY)).toBe(false);
    expect(JSON.parse(files.get(META_KEY) as string)).toMatchObject({
      format: TOUR_OBJECT_RECORD_FORMAT,
    });
  });
});

describe("the phone's draft says what it could not read", () => {
  // Why these tests matter: a stored station naming a picture the tour no
  // longer holds was dropped and, with nothing left to offer, its record
  // removed: work gone with nothing on screen, though the station reads
  // again once a file with that picture opens.
  const unreadable = {
    id: "s-new",
    geo: { lat: 48.5205, lon: 9.05, alt: 340, rotation: [0, 0, 0, 1] },
    activateRadiusM: 50,
    foundRadiusM: 25,
    hint: "arrow",
    children: [
      {
        id: "tale",
        kind: "folder",
        role: "story",
        title: "The tale",
        children: [
          {
            id: "look",
            kind: "picture",
            view: "card",
            image: "img1",
            widthM: 1,
            pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
            advance: { mode: "tap" },
          },
        ],
      },
    ],
  };

  async function space(settings: string) {
    const ns = namespaces();
    const files = await ns.open(draftKeyForTour(OLD));
    await files.put(
      META_KEY,
      JSON.stringify({ format: TOUR_OBJECT_RECORD_FORMAT, tourUrl: OLD }),
    );
    await files.put(SETTINGS_KEY, settings);
    return ns;
  }

  it("tells of a station that no longer reads, and keeps its record", async () => {
    const ns = await space(
      JSON.stringify({ needsNoGps: false, createdStations: [unreadable] }),
    );
    const { ctx } = await wired(ns);
    expect(ctx.placementNote).toBe(DRAFT_PART_UNREAD);
    expect(ns.files(OLD).has(SETTINGS_KEY)).toBe(true);
  });

  it("tells of a record that does not read", async () => {
    const ns = await space("{not json");
    const { ctx } = await wired(ns);
    expect(ctx.placementNote).toBe(DRAFT_PART_UNREAD);
  });

  // Why: a "Delete it" that lands between the open's settings read and its
  // draft read makes that read refuse the record it read (it is rejected
  // now). The read's "a station did not read" went with it, but the flag
  // that keeps a record with a lost station was kept, so the spent open
  // treated a deleted record as one that may still read again and left
  // its removal to the sweep alone. Refused, the record is no record at
  // all: the spent open removes it as it removes any other.
  it("forgets a lost station of a record the read refused once it was rejected", async () => {
    const ns = await space(
      JSON.stringify({ needsNoGps: false, createdStations: [unreadable] }),
    );
    const open = ns.open;
    const rejectMidRead = async (key: string) => {
      const store = await open(key);
      return {
        ...store,
        getText: async (k: string) => {
          const text = await store.getText(k);
          if (k === SETTINGS_KEY) {
            await store.put(
              META_KEY,
              JSON.stringify({
                format: TOUR_OBJECT_RECORD_FORMAT,
                tourUrl: OLD,
                sizeM: 0.16,
                rejected: [SETTINGS_REJECTED],
              }),
            );
          }
          return text;
        },
      };
    };
    const { ctx } = await wired(Object.assign(ns, { open: rejectMidRead }));
    expect(ctx.placementNote, "nothing is said lost").toBeNull();
    const removals = ns.log.filter((e) => e === `remove ${SETTINGS_KEY}`);
    expect(removals, "the sweep and the spent open's own removal").toHaveLength(
      2,
    );
    expect(ns.files(OLD).has(SETTINGS_KEY)).toBe(false);
  });

  it("says nothing of a record that reads", async () => {
    const ns = await space(JSON.stringify({ needsNoGps: false }));
    const { ctx } = await wired(ns);
    expect(ctx.placementNote).toBeNull();
  });

  it("tells of a captured photo whose bytes do not read", async () => {
    // Why (PR #876 review, note 8): the read drops such a record - a
    // restore of it would name a content entry the zip lacks - and the
    // phone said nothing at all, so a photo vanished without a word.
    const ns = namespaces({ unreadable: photoKey("ph") });
    const first = await wired(ns);
    const photo: TourObject = {
      id: "ph",
      kind: "picture",
      view: "plane",
      image: "ph",
      widthM: 1,
      imageAsset: {
        id: "ph",
        path: "content/ph.jpg",
        kind: "image",
        width: 4,
        height: 3,
      },
      createdAtIso: "2026-10-20T00:00:00.000Z",
      geo: { lat: 48.5201, lon: 9.05, alt: 340, rotation: [0, 0, 0, 1] },
    };
    expect(
      await first.draft.writeObject(
        photo,
        new Blob(["JPEG"], { type: "image/jpeg" }),
      ),
    ).toBe(true);
    await flush();
    expect(ns.files(OLD).has(photoKey("ph"))).toBe(true);
    const { ctx } = await wired(ns);
    expect(ctx.placementNote).toBe(DRAFT_PART_UNREAD);
  });
});

describe("the phone draft follows the saved file's key", () => {
  it("copies every file there, a photo's bytes among them, re-states the meta, and writes there from then on", async () => {
    const ns = namespaces();
    const { draft } = await wired(ns);
    const picture = new Blob(["JPEG"], { type: "image/jpeg" });
    expect(await draft.writeObject(pin("p", "with a photo"), picture)).toBe(
      true,
    );
    expect(await draft.writeObject(pin("a", "edited"))).toBe(true);
    await flush();
    const before = new Map(ns.files(OLD));

    expect(await draft.follow(NEW)).toBe(true);
    const copied = ns.files(NEW);
    expect(await (copied.get(photoKey("p")) as Blob).text()).toBe("JPEG");
    expect(copied.get(objectKey("a"))).toBe(before.get(objectKey("a")));
    expect(
      (JSON.parse(copied.get(META_KEY) as string) as { tourUrl: string })
        .tourUrl,
    ).toBe(NEW);
    // The opened file's namespace keeps what it held.
    expect([...ns.files(OLD).keys()].sort()).toEqual([...before.keys()].sort());

    expect(await draft.writeObject(pin("a", "after"))).toBe(true);
    expect(ns.files(NEW).get(objectKey("a")) as string).toContain("after");
    expect(ns.files(OLD).get(objectKey("a")) as string).not.toContain("after");
  });

  it("never overwrites a write made while the copy ran with the old copy", async () => {
    const ns = namespaces();
    const { draft } = await wired(ns);
    expect(await draft.writeObject(pin("a", "before"))).toBe(true);
    await flush();
    const during: Promise<boolean>[] = [];
    ns.beforePut = (key) => {
      if (during.length === 0 && key === objectKey("a")) {
        // The copy's put of the old record is under way: a live edit is
        // issued now, and must land after it.
        ns.beforePut = null;
        during.push(draft.writeObject(pin("a", "during")));
      }
      return new Promise((resolve) => setTimeout(resolve, 0));
    };
    expect(await draft.follow(NEW)).toBe(true);
    expect(await Promise.all(during)).toEqual([true]);
    expect(ns.files(NEW).get(objectKey("a")) as string).toContain("during");
  });

  it("says a copy that could not read a file did not land", async () => {
    const ns = namespaces({ unreadable: objectKey("a") });
    const { draft } = await wired(ns);
    expect(await draft.writeObject(pin("a", "edited"))).toBe(true);
    await flush();
    expect(await draft.follow(NEW)).toBe(false);
    expect(ns.files(OLD).has(objectKey("a"))).toBe(true);
  });

  it("opens nothing for the key it already has", async () => {
    const ns = namespaces();
    const { draft } = await wired(ns);
    const opens = ns.opened.length;
    expect(await draft.follow(OLD)).toBe(true);
    expect(ns.opened.length).toBe(opens);
  });

  // Why this test matters (r902 review #6): two quick Finishes of the same
  // file each follow it to the same key. The first moves the draft while
  // the second still waits for its open; the second then found the draft
  // moved and reported failure, and the page warned that no backup copy
  // is kept - for a draft that sits exactly where it should.
  it("reports success to a second follow whose draft the first already moved to the same key", async () => {
    const ns = namespaces();
    const { draft } = await wired(ns);
    expect(await draft.writeObject(pin("a", "edited"))).toBe(true);
    await flush();
    const [first, second] = await Promise.all([
      draft.follow(NEW),
      draft.follow(NEW),
    ]);
    expect([first, second]).toEqual([true, true]);
    expect(await draft.writeObject(pin("a", "after"))).toBe(true);
    expect(ns.files(NEW).get(objectKey("a")) as string).toContain("after");
  });

  it("still reports failure when the draft moved meanwhile to ANOTHER key", async () => {
    const ns = namespaces();
    const { draft } = await wired(ns);
    const elsewhere = "local-file:tour:fedcba9876543210fedcba9876543210";
    const [first, second] = await Promise.all([
      draft.follow(elsewhere),
      draft.follow(NEW),
    ]);
    expect([first, second]).toEqual([true, false]);
  });
});

describe("the phone draft's settings record", () => {
  // Why: the settings writer is the page's own (`settingsRecordText`); a
  // writer that stored a frame as the page holds it would store a record
  // the reader drops without a word, and the station's story would be gone
  // on the next open.
  it("stores a frame with a story step in the file's shape: the stored record reads back with its step", async () => {
    const ns = namespaces();
    const { draft } = await wired(ns);
    const frame = {
      id: "s-new",
      geo: {
        lat: 48.5205,
        lon: 9.05,
        alt: 340,
        rotation: [0, 0, 0, 1] as const,
      },
      activateRadiusM: 50,
      foundRadiusM: 25,
      hint: "arrow" as const,
      ...stationContent([
        storyOf("s-new-story", [
          {
            id: "hello-text",
            kind: "shortText" as const,
            view: "card" as const,
            caption: "Hello there.",
            pose: {
              position: [0, 0, 0] as [number, number, number],
              rotation: [0, 0, 0, 1] as [number, number, number, number],
            },
            advance: { mode: "tap" as const },
          },
        ]),
      ]),
    };
    expect(
      await draft.saveSettings({ needsNoGps: false, frames: [frame] }),
    ).toBe(true);
    await flush();
    const stored = ns.files(OLD).get(SETTINGS_KEY);
    expect(typeof stored).toBe("string");
    expect(parseSettingsRecord(stored as string)?.frames).toEqual([frame]);
  });

  // Why: a station's story may name the opened tour's assets; read without
  // that tour, such a frame did not read and the draft said part of it
  // was lost. (The phone restores no frame from the record alone: the
  // shared suite's `settingsGap` rows.)
  it("reads the stored frames against the opened tour, so a frame naming its asset reads", async () => {
    const frame = {
      id: "s-new",
      geo: { lat: 48.5205, lon: 9.05, alt: 340, rotation: [0, 0, 0, 1] },
      activateRadiusM: 50,
      foundRadiusM: 25,
      hint: "arrow",
      children: [
        {
          id: "tale",
          kind: "folder",
          role: "story",
          title: "The tale",
          children: [
            {
              id: "look",
              kind: "picture",
              view: "card",
              image: "img1",
              widthM: 1,
              pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
              advance: { mode: "tap" },
            },
          ],
        },
      ],
    };
    const ns = namespaces();
    const space = await ns.open(draftKeyForTour(OLD));
    await space.put(
      SETTINGS_KEY,
      JSON.stringify({ needsNoGps: false, createdStations: [frame] }),
    );
    const { ctx } = await wired(
      ns,
      tourOf([pin("a")], {
        assets: [
          {
            id: "img1",
            path: "content/img1.png",
            kind: "image",
            width: 1,
            height: 1,
          },
        ],
      }),
    );
    expect(ctx.placementNote).toBeNull();
  });
});

describe("the phone draft keeps the versions a running save wrote", () => {
  // Why: an undo back to what a running Finish writes makes the record
  // match the written file, so the draft forgets it - and its stored
  // base, which named that written version. A redo writes the record
  // again; if it names only the opened version, a reopen after that save
  // landed takes the hosted version for someone else's newer edit and
  // drops the redone work. The editor's draft lost work this way before
  // its fix; this pins whether the phone's does.
  it("offers a record written again after a forget, once the save it outlived landed", async () => {
    const ns = namespaces();
    const { draft } = await wired(ns, tourOf([pin("a")]));
    const saved = tourOf([pin("a", "two")]);
    await draft.writeObject(pin("a", "two"));
    draft.finished(["a"], saved);
    await draft.writeObject(pin("a", "three"));
    await flush();
    // The undo back to the saved version: nothing differs, so forgotten.
    await draft.forgetObject("a");
    // The redo.
    await draft.writeObject(pin("a", "three"));
    await flush();
    expect(ns.files(OLD).has(objectKey("a"))).toBe(true);
    // The save landed; the saved file opens again.
    const { ctx } = await wired(ns, saved);
    expect(ctx.placementNote ?? "").not.toContain("newer");
    expect(ns.files(OLD).has(objectKey("a"))).toBe(true);
  });
});

describe("Delete it's commit point holds the settings and codes records", () => {
  const RENAMED = { needsNoGps: false, details: { title: "The castle walk" } };
  const LEVEL = { id: "old", json: "{}" };

  /** OLD's namespace with a stamped meta and `files`. */
  async function seeded(files: Record<string, string>) {
    const ns = namespaces();
    const space = await ns.open(draftKeyForTour(OLD));
    await space.put(
      META_KEY,
      JSON.stringify({
        format: TOUR_OBJECT_RECORD_FORMAT,
        tourUrl: OLD,
        sizeM: 0.16,
      }),
    );
    for (const [key, text] of Object.entries(files)) await space.put(key, text);
    return ns;
  }

  /** A page with OLD's draft offered, "Delete it" tapped and landed, and
   *  the record's removal held: a settings write issued now waits behind
   *  it, as a rename that waited for the answer does. */
  async function deletedWithRemovalHeld() {
    const ns = await seeded({
      [SETTINGS_KEY]: JSON.stringify({
        needsNoGps: false,
        details: { title: "An older name" },
      }),
    });
    const page = await wired(ns);
    expect(page.dom.draftOffer.hidden, "the record is offered").toBe(false);
    ns.holdRemovesOf = new RegExp(`^${SETTINGS_KEY}$`);
    page.dom.draftDiscard.click();
    await flush();
    expect(page.dom.draftOffer.hidden, "Delete it landed").toBe(true);
    const saved = page.draft.saveSettings(RENAMED);
    return { ns, page, saved };
  }

  // Why: a settings write issued after a landed "Delete it" is newer than
  // the rejection and must claim it. Run once the tour had closed, the
  // claim was skipped (it read the closed tour's lists): the record landed
  // under a meta that still rejected it, nothing was said, and the next
  // open swept it - the rename lost without a word.
  it("a settings write that runs after the tour closed claims the rejection, and the next open offers it", async () => {
    const { ns, page, saved } = await deletedWithRemovalHeld();
    page.draft.reset();
    ns.releasePuts();
    expect(await saved).toBe(true);
    await flush();
    const next = await wired(ns);
    expect(next.dom.draftOffer.hidden, "the rename is offered").toBe(false);
  });

  // Why: the same write, run once a Finish moved the draft to the saved
  // file's key: the claim read the new namespace's lists, the record
  // landed in the old one under its rejection, the copy carried both, and
  // the new namespace's meta rejected the record again.
  it("a settings write that runs after the draft followed a Finish claims the rejection there too", async () => {
    const { ns, page, saved } = await deletedWithRemovalHeld();
    const moved = page.draft.follow(NEW);
    await flush();
    ns.releasePuts();
    expect(await saved).toBe(true);
    expect(await moved).toBe(true);
    await flush();
    const next = await wired(ns, tourOf([pin("a")]), NEW);
    expect(next.dom.draftOffer.hidden, "the rename is offered").toBe(false);
  });

  // Why: a close and a reopen in the same tab while "Delete it"'s commit
  // was on its way: the reopen read the record before the commit landed
  // and the rest after it, and offered the record alone - a record the
  // creator had just deleted, back as the draft.
  it("a reopen whose read the commit lands in the middle of offers nothing", async () => {
    const ns = await seeded({ [SETTINGS_KEY]: JSON.stringify(RENAMED) });
    const page = await wired(ns);
    expect(page.dom.draftOffer.hidden, "the record is offered").toBe(false);
    ns.holdPutsOf = new RegExp(`^${META_KEY}$`);
    page.dom.draftDiscard.click();
    page.draft.reset();
    page.draft.present(OLD);
    await flush();
    ns.releasePuts();
    await flush();
    expect(page.dom.draftOffer.hidden, "nothing is offered").toBe(true);
    const next = await wired(ns);
    expect(next.dom.draftOffer.hidden, "nor at the next open").toBe(true);
  });

  // Why: the codes record goes with the draft, so the commit names it as
  // it names the settings record. Replaced only after the commit, a tab
  // closed right after it left the deleted code on disk, and the next
  // open offered it again.
  it("a tab closed right after the commit landed leaves the codes record inert", async () => {
    const ns = await seeded({
      [CODES_KEY]: JSON.stringify({ level: LEVEL, levels: [LEVEL] }),
    });
    const page = await wired(ns);
    expect(page.dom.draftOffer.hidden, "the code is offered").toBe(false);
    ns.crashAfter = 1;
    page.dom.draftDiscard.click();
    await flush();
    ns.crashAfter = null;
    const meta = JSON.parse(ns.files(OLD).get(META_KEY) as string) as {
      rejected?: string[];
    };
    expect(meta.rejected).toContain(CODES_REJECTED);
    expect(meta.rejected).toContain(SETTINGS_REJECTED);
    const next = await wired(ns);
    expect(next.dom.draftOffer.hidden, "nothing is offered").toBe(true);
    await flush();
    expect(
      (ns.files(OLD).get(CODES_KEY) as string | undefined) ?? "",
      "the next open dropped the deleted code",
    ).not.toContain('"old"');
  });

  // Why: the codes record holds the page's own codes beside the waiting
  // draft's. Named in the commit while the page held a code, a tab closed
  // between the commit and the record's rewrite left the page's code
  // inert, and the next open dropped it: a code measured while the offer
  // waited, lost without a word. With page codes the record is rewritten
  // after the commit instead; a crash then offers the deleted draft's
  // codes again, beside the page's, which is visible and recoverable.
  it("a tab closed right after the commit keeps a code the page measured", async () => {
    const ns = await seeded({
      [CODES_KEY]: JSON.stringify({ level: LEVEL, levels: [LEVEL] }),
    });
    const mine = { id: "mine", json: "{}" };
    const page = await wired(ns, tourOf([pin("a")]), OLD, mine);
    expect(page.dom.draftOffer.hidden, "the code is offered").toBe(false);
    expect(ns.files(OLD).get(CODES_KEY) as string).toContain('"mine"');
    ns.crashAfter = 1;
    page.dom.draftDiscard.click();
    await flush();
    ns.crashAfter = null;
    const next = await wired(ns);
    await flush();
    expect(
      (ns.files(OLD).get(CODES_KEY) as string | undefined) ?? "",
      "the page's code is still on disk",
    ).toContain('"mine"');
    expect(next.dom.draftOffer.hidden, "and offered").toBe(false);
  });

  // Why: a code measured after "Delete it" is newer than the rejection:
  // its write claims the codes record, or the next open would hide it.
  it("a code measured after Delete it claims the codes record, and the next open offers it", async () => {
    const ns = await seeded({
      [CODES_KEY]: JSON.stringify({ level: LEVEL, levels: [LEVEL] }),
    });
    const page = await wired(ns);
    page.dom.draftDiscard.click();
    await flush();
    const fresh = { id: "fresh", json: "{}" };
    expect(await page.draft.saveCodes({ level: fresh, levels: [fresh] })).toBe(
      true,
    );
    await flush();
    const meta = JSON.parse(ns.files(OLD).get(META_KEY) as string) as {
      rejected?: string[];
    };
    expect(meta.rejected ?? []).not.toContain(CODES_REJECTED);
    const next = await wired(ns);
    expect(next.dom.draftOffer.hidden, "the new code is offered").toBe(false);
  });

  // Why: the same claim once the tour closed before the code's write ran:
  // it claims the rejection by the namespace's own meta.
  it("a code write that runs after the tour closed claims the rejection, and the next open offers it", async () => {
    const ns = await seeded({
      [CODES_KEY]: JSON.stringify({ level: LEVEL, levels: [LEVEL] }),
    });
    const page = await wired(ns);
    ns.holdRemovesOf = new RegExp(`^${CODES_KEY}$`);
    page.dom.draftDiscard.click();
    await flush();
    const fresh = { id: "fresh", json: "{}" };
    const saved = page.draft.saveCodes({ level: fresh, levels: [fresh] });
    page.draft.reset();
    ns.releasePuts();
    expect(await saved).toBe(true);
    await flush();
    const next = await wired(ns);
    expect(next.dom.draftOffer.hidden, "the new code is offered").toBe(false);
  });
});

describe("an object edited after Delete it claims its id wherever its write runs", () => {
  /** OLD with a draft of pin "a" offered, "Delete it" tapped and landed. */
  async function deleted(holdSweep: boolean) {
    const ns = namespaces();
    const first = await wired(ns);
    expect(await first.draft.writeObject(pin("a", "draft"))).toBe(true);
    await flush();
    const page = await wired(ns);
    expect(page.dom.draftOffer.hidden, "the draft is offered").toBe(false);
    if (holdSweep) ns.holdRemovesOf = new RegExp(`^${objectKey("a")}$`);
    page.dom.draftDiscard.click();
    await flush();
    expect(page.dom.draftOffer.hidden, "Delete it landed").toBe(true);
    return { ns, page };
  }

  // Why: the edit is newer than the rejection. Run once the tour had
  // closed (queued behind the id's sweep), its claim was skipped: it
  // landed under a meta still rejecting the id, and the next open hid it
  // and swept it.
  it("an edit that runs after the tour closed is offered at the next open", async () => {
    const { ns, page } = await deleted(true);
    const wrote = page.draft.writeObject(pin("a", "edited"));
    page.draft.reset();
    ns.releasePuts();
    expect(await wrote).toBe(true);
    await flush();
    const next = await wired(ns);
    expect(next.dom.draftOffer.hidden, "the edit is offered").toBe(false);
    expect(ns.files(OLD).has(objectKey("a"))).toBe(true);
  });

  // Why: the same edit, with the tour reopened in this page before its
  // write ran. The reopen gets a new store object for the same namespace,
  // reads the meta still rejecting the id (the claim has not run yet) and
  // queues its own sweep of the id behind the edit: the edit claimed the
  // id by the old store's meta and landed, then the reopen's sweep, still
  // holding the id as rejected, removed it - a write reported landed,
  // gone.
  it("an edit that runs after the same tour reopened is kept and offered", async () => {
    const { ns, page } = await deleted(true);
    const wrote = page.draft.writeObject(pin("a", "edited"));
    page.draft.reset();
    page.draft.present(OLD);
    await flush();
    ns.releasePuts();
    expect(await wrote).toBe(true);
    await flush();
    expect(ns.files(OLD).get(objectKey("a")) as string).toContain("edited");
    // The reopen's next meta write must not reject the id again either.
    expect(await page.draft.saveMeta()).toBe(true);
    const next = await wired(ns);
    expect(next.dom.draftOffer.hidden, "the edit is offered").toBe(false);
  });

  // Why: the reopen's own meta writes, issued when its read still
  // rejected the id, may land after the old store's claim rewrote the
  // meta without it. Nothing ordered the two, so a late write re-rejected
  // the id on disk and the next open hid the claimed edit. Held at its
  // put, the reopen's first write already holds its list (the run-time
  // list must drop the claimed id), and its last has no later write to
  // mend the disk (the claim must wait for it).
  it.each([
    ["first", 1],
    ["last", 2],
  ])(
    "a reopen's %s meta write held past the claim does not reject the id again",
    async (_which, nth) => {
      const { ns, page } = await deleted(true);
      const wrote = page.draft.writeObject(pin("a", "edited"));
      page.draft.reset();
      let openGate: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        openGate = resolve;
      });
      let metaPuts = 0;
      ns.beforePut = async (key) => {
        if (key !== META_KEY) return;
        metaPuts += 1;
        if (metaPuts < nth) return;
        ns.beforePut = null;
        await gate;
      };
      page.draft.present(OLD);
      await flush();
      ns.releasePuts();
      await flush();
      openGate();
      expect(await wrote).toBe(true);
      await flush();
      const meta = JSON.parse(ns.files(OLD).get(META_KEY) as string) as {
        rejected?: string[];
      };
      expect(meta.rejected ?? []).not.toContain("a");
      const next = await wired(ns);
      expect(next.dom.draftOffer.hidden, "the edit is offered").toBe(false);
    },
  );

  // Why: the same held write, with the reopen closed again before it
  // landed. Its spent commit, queued behind it, then runs for a store that
  // is no longer the open tour's, so it can only drop the ids claimed in
  // this namespace since its call. The claim was made through the OLDER
  // store object of the same namespace: a filter that looked only at the
  // reopen's own claims wrote the rejection back, and the next open hid
  // the claimed edit and swept it.
  it("a reopen closed while its held meta write waits does not reject an id the older store claimed", async () => {
    const { ns, page } = await deleted(true);
    const wrote = page.draft.writeObject(pin("a", "edited"));
    page.draft.reset();
    let openGate: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    let metaPuts = 0;
    ns.beforePut = async (key) => {
      if (key !== META_KEY) return;
      metaPuts += 1;
      ns.beforePut = null;
      await gate;
    };
    page.draft.present(OLD);
    await flush();
    // The reopen's commit is queued behind its held first write.
    page.draft.reset();
    ns.releasePuts();
    await flush();
    openGate();
    expect(await wrote).toBe(true);
    await flush();
    expect(metaPuts, "the reopen's first meta write was held").toBe(1);
    expect(ns.files(OLD).get(objectKey("a")) as string).toContain("edited");
    const meta = JSON.parse(ns.files(OLD).get(META_KEY) as string) as {
      rejected?: string[];
    };
    expect(meta.rejected ?? []).not.toContain("a");
    const next = await wired(ns);
    expect(next.dom.draftOffer.hidden, "the edit is offered").toBe(false);
  });

  // Why: the two tests above rest on the reopen taking the spent path
  // (its draft holds nothing but the rejected id), whose commit is the
  // reopen's second meta write. Were it not spent, "last" would hold no
  // write at all and pass without proving the queue order.
  it("the reopen after Delete it is spent: its stamp and its commit both write the meta", async () => {
    const { ns, page } = await deleted(true);
    page.draft.reset();
    let metaPuts = 0;
    ns.beforePut = (key) => {
      if (key === META_KEY) metaPuts += 1;
      return Promise.resolve();
    };
    page.draft.present(OLD);
    await flush();
    expect(metaPuts).toBe(2);
    expect(page.dom.draftOffer.hidden, "nothing is offered").toBe(true);
  });

  // Why: a meta write the page issued before the tour closed can run after
  // the close, in the claims queue behind the claim of an id edited after
  // "Delete it". It held the list captured at its call, the id still in
  // it, so it wrote the rejection back over the claim: the edit, reported
  // landed, was hidden by the next read and swept by the next open.
  it("a meta write issued before the close and run after the claim does not reject the id again", async () => {
    const { ns, page } = await deleted(true);
    const wrote = page.draft.writeObject(pin("a", "edited"));
    let openGate: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    ns.beforePut = async (key) => {
      if (key !== META_KEY) return;
      ns.beforePut = null;
      await gate;
    };
    const earlier = page.draft.saveMeta();
    const later = page.draft.saveMeta();
    page.draft.reset();
    await flush();
    // The sweep lets the edit run: its claim queues behind the held write.
    ns.releasePuts();
    await flush();
    openGate();
    expect(await wrote).toBe(true);
    expect(await earlier).toBe(true);
    expect(await later).toBe(true);
    await flush();
    const meta = JSON.parse(ns.files(OLD).get(META_KEY) as string) as {
      rejected?: string[];
    };
    expect(meta.rejected ?? []).not.toContain("a");
    const next = await wired(ns);
    expect(next.dom.draftOffer.hidden, "the edit is offered").toBe(false);
  });

  // Why: a reopen whose draft is spent rebuilds its rejections from the
  // ids its read saw on disk, after awaiting the hosted zip's codes. A
  // claim that landed during that await had dropped the id from the open
  // lists; the rebuild rejected it again and the spent draft's sweep
  // removed the claimed edit, reported landed.
  it("a claim that lands while a spent reopen reads the hosted codes keeps the edit", async () => {
    const ns = namespaces();
    const first = await wired(ns);
    expect(await first.draft.writeObject(pin("a", "draft"))).toBe(true);
    await flush();
    // A page holding a code: "Delete it" keeps the codes record, so the
    // reopen's draft holds a code to compare with the hosted zip.
    const code = { id: "code1", json: JSON.stringify({ id: "code1" }) };
    const page = await wired(ns, tourOf([pin("a")]), OLD, code);
    expect(page.dom.draftOffer.hidden, "the draft is offered").toBe(false);
    ns.holdRemovesOf = new RegExp(`^${objectKey("a")}$`);
    page.dom.draftDiscard.click();
    await flush();
    expect(page.dom.draftOffer.hidden, "Delete it landed").toBe(true);
    const wrote = page.draft.writeObject(pin("a", "edited"));
    page.draft.reset();
    let hostedRead: () => void = () => undefined;
    const hosted = new Promise<string>((resolve) => {
      hostedRead = () => resolve(code.json);
    });
    page.ctx.session = {
      archive: { url: "https://example.test/tour.zip", size: 2048 },
      hostedFileName: () => null,
      entries: [{ filename: "tour.json" }, { filename: "qr/code1.json" }],
      loadEntryText: () => hosted,
    } as never;
    page.draft.present(OLD);
    await flush();
    // The edit runs and claims the id while the reopen awaits the zip.
    ns.releasePuts();
    expect(await wrote).toBe(true);
    await flush();
    hostedRead();
    await flush();
    expect(page.dom.draftOffer.hidden, "the draft was spent").toBe(true);
    expect(ns.files(OLD).get(objectKey("a")) as string).toContain("edited");
    const meta = JSON.parse(ns.files(OLD).get(META_KEY) as string) as {
      rejected?: string[];
    };
    expect(meta.rejected ?? []).not.toContain("a");
  });

  // Why: the claim lands and the disk no longer rejects the id, but the
  // reopened page still counted it among the disk's rejections, so its
  // next edit of that id "claimed" it again: it removed the files the
  // claimed edit had written, its photo among them.
  it("an edit of the id after the claim landed keeps the claimed edit's photo", async () => {
    const { ns, page } = await deleted(true);
    const picture = new Blob(["JPEG"], { type: "image/jpeg" });
    const wrote = page.draft.writeObject(pin("a", "edited"), picture);
    page.draft.reset();
    page.draft.present(OLD);
    await flush();
    ns.releasePuts();
    expect(await wrote).toBe(true);
    await flush();
    expect(ns.files(OLD).has(photoKey("a")), "the claimed photo").toBe(true);
    expect(await page.draft.writeObject(pin("a", "edited again"))).toBe(true);
    await flush();
    expect(ns.files(OLD).get(objectKey("a")) as string).toContain(
      "edited again",
    );
    expect(ns.files(OLD).has(photoKey("a")), "the photo stays").toBe(true);
  });

  // Why: the same edit, run once a Finish moved the draft to the saved
  // file's key: it landed in the old namespace under the rejection, the
  // copy carried it, and the new meta rejected the id again.
  it("an edit that runs after the draft followed a Finish is offered there", async () => {
    const { ns, page } = await deleted(true);
    const wrote = page.draft.writeObject(pin("a", "edited"));
    const moved = page.draft.follow(NEW);
    await flush();
    ns.releasePuts();
    expect(await wrote).toBe(true);
    expect(await moved).toBe(true);
    await flush();
    const next = await wired(ns, tourOf([pin("a")]), NEW);
    expect(next.dom.draftOffer.hidden, "the edit is offered").toBe(false);
  });

  // Why: a claim that started while the draft was the open tour's, and
  // whose removal was still running when a Finish moved it, wrote the
  // meta through the meta's queue - which waited for the move, while the
  // move waited for this claim: neither ever ended, and every later write
  // of the draft waited behind them.
  it("a claim the draft moves away from in the middle still ends, and the edit is offered there", async () => {
    const { ns, page } = await deleted(false);
    await flush();
    ns.holdRemovesOf = new RegExp(`^${objectKey("a")}$`);
    let wroteDone = false;
    let movedDone = false;
    const wrote = page.draft.writeObject(pin("a", "edited")).then((ok) => {
      wroteDone = true;
      return ok;
    });
    await flush();
    const moved = page.draft.follow(NEW).then((ok) => {
      movedDone = true;
      return ok;
    });
    await flush();
    ns.releasePuts();
    await flush();
    expect(wroteDone, "the edit's write ended").toBe(true);
    expect(movedDone, "the move ended").toBe(true);
    expect(await wrote).toBe(true);
    expect(await moved).toBe(true);
    const next = await wired(ns, tourOf([pin("a")]), NEW);
    expect(next.dom.draftOffer.hidden, "the edit is offered").toBe(false);
  });

  // Why: two objects edited after "Delete it", both writes running once
  // the tour closed, claim their ids by the same namespace's meta from
  // their own queues. Each read the meta and rewrote it without its own
  // id, at the same time, so the later rewrite put the other id back:
  // that write reported true, its record stayed on disk, and the next
  // open hid it and swept it.
  it("two edits that run after the tour closed both claim their ids, and both are offered", async () => {
    const ns = namespaces();
    const first = await wired(ns);
    expect(await first.draft.writeObject(pin("a", "draft"))).toBe(true);
    expect(await first.draft.writeObject(pin("b", "draft"))).toBe(true);
    await flush();
    const page = await wired(ns);
    expect(page.dom.draftOffer.hidden, "the draft is offered").toBe(false);
    ns.holdRemovesOf = new RegExp(`^(${objectKey("a")}|${objectKey("b")})$`);
    page.dom.draftDiscard.click();
    await flush();
    expect(page.dom.draftOffer.hidden, "Delete it landed").toBe(true);
    const wrote = [
      page.draft.writeObject(pin("a", "edited a")),
      page.draft.writeObject(pin("b", "edited b")),
    ];
    page.draft.reset();
    ns.releasePuts();
    expect(await Promise.all(wrote)).toEqual([true, true]);
    await flush();
    const meta = JSON.parse(ns.files(OLD).get(META_KEY) as string) as {
      rejected?: string[];
    };
    expect(meta.rejected ?? []).not.toContain("a");
    expect(meta.rejected ?? []).not.toContain("b");
    const next = await wired(ns);
    expect(next.dom.draftOffer.hidden, "the edits are offered").toBe(false);
    expect(ns.files(OLD).get(objectKey("a")) as string).toContain("edited a");
    expect(ns.files(OLD).get(objectKey("b")) as string).toContain("edited b");
  });
});

describe("a draft folder's rejections outlive the open that made them", () => {
  const onlyMeta = new RegExp(`^${META_KEY}$`);
  const onlyA = new RegExp(`^${objectKey("a")}$`);

  /** The meta on disk under `url`. */
  function metaOf(ns: ReturnType<typeof namespaces>, url = OLD) {
    return JSON.parse(ns.files(url).get(META_KEY) as string) as {
      tourUrl: string;
      sizeM: number;
      rejected?: string[];
    };
  }

  /** Runs `on` before each file read of `ns`'s stores (named by its key)
   *  and after each listing ("keys"); set before a page is wired to it. */
  function interceptReads(ns: ReturnType<typeof namespaces>) {
    const reads: { on: ((what: string) => Promise<void>) | null } = {
      on: null,
    };
    const open = ns.open;
    Object.assign(ns, {
      open: async (key: string) => {
        const store = await open(key);
        return {
          ...store,
          getText: async (k: string) => {
            await reads.on?.(k);
            return store.getText(k);
          },
          keys: async () => {
            const keys = await store.keys();
            await reads.on?.("keys");
            return keys;
          },
        };
      },
    });
    return reads;
  }

  /** OLD's draft of the pins "a" and "b" offered on a page. */
  async function offered() {
    const ns = namespaces();
    const reads = interceptReads(ns);
    const first = await wired(ns);
    expect(await first.draft.writeObject(pin("a", "draft"))).toBe(true);
    expect(await first.draft.writeObject(pin("b", "draft"))).toBe(true);
    await flush();
    const page = await wired(ns);
    expect(page.dom.draftOffer.hidden, "the draft is offered").toBe(false);
    return { ns, page, reads };
  }

  /** The same with "Delete it" landed, and an edit of "a" issued behind the
   *  held sweep of it; then the tour closed. */
  async function closedWithEditWaiting() {
    const { ns, page, reads } = await offered();
    ns.holdRemovesOf = onlyA;
    page.dom.draftDiscard.click();
    await flush();
    const wrote = page.draft.writeObject(pin("a", "edited"));
    page.draft.reset();
    return { ns, page, wrote, reads };
  }

  // Why: the size field and the open tour are the next tour's once this one
  // closed. A claim that ran then and stated them would give this draft
  // another poster's size, and its codes would be solved against it.
  it("a claim that runs after the tour closed keeps the stored url and printed size", async () => {
    const { ns, page, wrote } = await closedWithEditWaiting();
    const before = metaOf(ns);
    page.dom.sizeInput.value = "33";
    page.draft.present(NEW);
    await flush();
    ns.releasePuts();
    expect(await wrote).toBe(true);
    await flush();
    const after = metaOf(ns);
    expect(after.rejected).not.toContain("a");
    expect(after.rejected).toContain("b");
    expect([after.tourUrl, after.sizeM]).toEqual([
      before.tourUrl,
      before.sizeM,
    ]);
  });

  // Why: "Delete it" is committed by its own meta write. A claim that runs
  // behind a refused one, once the tour closed, must not write the
  // rejection the creator was told had failed.
  it("a claim behind a refused Delete it does not commit it after the tour closed", async () => {
    const { ns, page } = await offered();
    ns.holdPutsOf = onlyMeta;
    page.dom.draftDiscard.click();
    await flush();
    const wrote = page.draft.writeObject(pin("a", "edited"));
    page.draft.reset();
    await flush();
    ns.releasePuts(false);
    expect(await wrote).toBe(true);
    await flush();
    expect(metaOf(ns).rejected ?? []).toEqual([]);
    const next = await wired(ns);
    expect(next.dom.draftOffer.hidden, "the draft is offered").toBe(false);
  });

  // Why: the other direction. The commit landed after the tour closed, so
  // the draft is deleted: a claim of one id behind it must leave every
  // other id rejected, or the deleted draft comes back.
  it("a claim behind a Delete it that landed after the tour closed takes only its own id", async () => {
    const { ns, page } = await offered();
    ns.holdPutsOf = onlyMeta;
    page.dom.draftDiscard.click();
    await flush();
    const wrote = page.draft.writeObject(pin("a", "edited"));
    page.draft.reset();
    await flush();
    ns.releasePuts(true);
    expect(await wrote).toBe(true);
    await flush();
    expect(metaOf(ns).rejected).not.toContain("a");
    expect(metaOf(ns).rejected).toContain("b");
  });

  // Why: the opens of a folder share its lists, and a refused "Delete it"
  // of a closed open takes its rejection out of them. That is safe only
  // while the reopen offers nothing before the commit settled: a second
  // "Delete it" tapped earlier would lose its rejection to the first one's
  // rollback, and the deleted objects would be offered again.
  it("a reopen offers the draft only once a pending Delete it settled, and can then delete it", async () => {
    const { ns, page } = await offered();
    ns.holdPutsOf = onlyMeta;
    page.dom.draftDiscard.click();
    await flush();
    page.draft.reset();
    page.draft.present(OLD);
    await flush();
    expect(page.dom.draftOffer.hidden, "not while it is pending").toBe(true);
    ns.releasePuts(false);
    await flush();
    expect(page.dom.draftOffer.hidden, "offered again").toBe(false);
    page.dom.draftDiscard.click();
    await flush();
    expect(page.dom.draftOffer.hidden, "the second one landed").toBe(true);
    expect(ns.files(OLD).has(objectKey("b"))).toBe(false);
    const next = await wired(ns);
    expect(next.dom.draftOffer.hidden, "nothing is offered").toBe(true);
  });

  // Why: a code is the one thing written while the draft is still read. Its
  // write must claim a codes record the disk rejects even though no read of
  // this page has ended yet, and must leave the other rejections and the
  // stored size as they are.
  it("a code saved while the first read runs, the tour closed before it lands, claims the codes record", async () => {
    const ns = namespaces();
    const space = await ns.open(draftKeyForTour(OLD));
    await space.put(
      META_KEY,
      JSON.stringify({
        format: TOUR_OBJECT_RECORD_FORMAT,
        tourUrl: OLD,
        sizeM: 0.31,
        rejected: ["x", CODES_REJECTED],
      }),
    );
    await space.put(CODES_KEY, JSON.stringify({ level: null, levels: [] }));
    await space.put(objectKey("x"), "{}");
    const reads = interceptReads(ns);
    const { draft } = await wired(ns, tourOf([pin("a")]), NEW);
    draft.reset();
    const fresh = { id: "fresh", json: "{}" };
    const saved: Promise<boolean>[] = [];
    reads.on = (what) => {
      if (what !== SETTINGS_KEY) return Promise.resolve();
      reads.on = null;
      saved.push(draft.saveCodes({ level: fresh, levels: [fresh] }));
      draft.reset();
      return Promise.resolve();
    };
    draft.present(OLD);
    await flush();
    expect(await Promise.all(saved)).toEqual([true]);
    expect(metaOf(ns)).toMatchObject({ sizeM: 0.31, rejected: ["x"] });
    const next = await wired(ns);
    expect(next.dom.draftOffer.hidden, "the code is offered").toBe(false);
  });

  // Why: a folder whose meta went (site data cleared meanwhile) rejects
  // nothing, so there is nothing to claim. A meta stated for it after the
  // close would hold the size field of the next tour.
  it("a claim that runs after the tour closed writes no meta where there is none", async () => {
    const { ns, page, wrote } = await closedWithEditWaiting();
    ns.files(OLD).delete(META_KEY);
    page.dom.sizeInput.value = "33";
    page.draft.present(NEW);
    await flush();
    ns.releasePuts();
    expect(await wrote).toBe(true);
    await flush();
    expect(ns.files(OLD).get(objectKey("a")) as string).toContain("edited");
    expect(ns.files(OLD).has(META_KEY), "no meta is made up").toBe(false);
  });

  // Why: the first copy ran to its end and the second one carried it on, so
  // the work is backed up. Reported as failed, the creator is told that
  // there is no backup.
  it("a move whose draft moved on during its copy reports what it copied", async () => {
    const third = "local-file:tour:00000000000000000000000000000003";
    const { ns, page } = await offered();
    ns.holdPutsOf = onlyA;
    const first = page.draft.follow(NEW);
    await flush();
    const second = page.draft.follow(third);
    await flush();
    ns.releasePuts();
    expect(await Promise.all([first, second])).toEqual([true, true]);
    await flush();
    expect(metaOf(ns, third).tourUrl).toBe(third);
    expect(ns.files(third).get(objectKey("a")) as string).toContain("draft");
  });

  // Why: the other result of the same order. A file the first copy lost is
  // missing in the second one too, which cannot tell.
  it("a move whose draft moved on reports a file its copy lost", async () => {
    const third = "local-file:tour:00000000000000000000000000000003";
    const { ns, page } = await offered();
    ns.holdPutsOf = onlyA;
    const first = page.draft.follow(NEW);
    await flush();
    const second = page.draft.follow(third);
    await flush();
    ns.releasePuts(false);
    expect(await Promise.all([first, second])).toEqual([false, true]);
  });

  // Why: a move that ends after its tour closed has no open draft to state
  // a meta for. Written then, it went into the folder of whichever tour was
  // open, with the moved draft's url in it.
  it("a move whose tour closed for another one writes nothing to that one", async () => {
    const other = "local-file:00000000000000000000000000000002";
    const { ns, page } = await offered();
    ns.holdPutsOf = onlyA;
    const moved = page.draft.follow(NEW);
    await flush();
    page.draft.reset();
    page.draft.present(other);
    await flush();
    ns.releasePuts();
    expect(await moved).toBe(false);
    await flush();
    expect(metaOf(ns, other).tourUrl).toBe(other);
  });
});

describe("the phone draft's flag for a settings write that did not land", () => {
  const settingsOnly = new RegExp(`^${SETTINGS_KEY}$`);

  // Why: the flag makes the next edit write the record again. Kept past a
  // close, it would send the next open's first edit to rewrite a record
  // that open read and never failed to write.
  it("is cleared by a close: the next open starts with nothing unsaved", async () => {
    const ns = namespaces();
    const { draft } = await wired(ns);
    ns.failPutsOf = settingsOnly;
    expect(await draft.saveSettings({ needsNoGps: true })).toBe(false);
    expect(draft.settingsUnsaved()).toBe(true);
    ns.failPutsOf = null;
    draft.reset();
    draft.present(OLD);
    await flush();
    expect(draft.settingsUnsaved()).toBe(false);
  });

  // Why: the flag belongs to the open that issued the write. A refusal
  // of the closed open's write, landing once the same tour is open again,
  // is not this open's.
  it("a write still running across a close and a reopen of the same tour does not set the new open's flag", async () => {
    const ns = namespaces();
    const { draft } = await wired(ns);
    ns.holdPutsOf = settingsOnly;
    const saved = draft.saveSettings({ needsNoGps: true });
    await flush();
    draft.reset();
    draft.present(OLD);
    await flush();
    ns.releasePuts(false);
    expect(await saved).toBe(false);
    await flush();
    expect(draft.settingsUnsaved()).toBe(false);
  });

  // Why: after a Finish the draft follows the saved file's key, and the
  // record's queue with it. The flag holds no count of the writes: the
  // copy waits for the old key's writes and a later write for the copy,
  // so the older write lands first, the newer refused write settles last,
  // and the flag stays set.
  it("an older write held across a key move lands before a newer refused one, leaving the flag set", async () => {
    const ns = namespaces();
    const { draft } = await wired(ns);
    ns.holdPutsOf = settingsOnly;
    const older = draft.saveSettings({ needsNoGps: true });
    await flush();
    ns.failIn.add(draftKeyForTour(NEW));
    const moved = draft.follow(NEW);
    await flush();
    const newer = draft.saveSettings({ needsNoGps: false });
    await flush();
    ns.releasePuts(true);
    await Promise.all([older, newer, moved]);
    await flush();
    expect(await older).toBe(true);
    expect(await newer).toBe(false);
    expect(draft.settingsUnsaved()).toBe(true);
  });

  // Why: `follow` keeps copying after one file fails. When the object
  // records copy to the new key and the settings record does not, the
  // flag must turn true so the next edit writes the settings record into
  // the new namespace.
  it("is set when follow fails to copy the settings record to the new key", async () => {
    const ns = namespaces();
    const { draft } = await wired(ns);
    expect(await draft.writeObject(pin("a", "edited"))).toBe(true);
    expect(await draft.saveSettings({ needsNoGps: false })).toBe(true);
    await flush();
    expect(draft.settingsUnsaved()).toBe(false);
    ns.failPutsOf = settingsOnly;
    expect(await draft.follow(NEW)).toBe(false);
    ns.failPutsOf = null;
    expect(ns.files(NEW).has(objectKey("a"))).toBe(true);
    expect(ns.files(NEW).has(SETTINGS_KEY)).toBe(false);
    expect(draft.settingsUnsaved()).toBe(true);
  });

  // Why: `opfs-draft-store.ts`'s `getText` returns `File.text()` without
  // catching read errors; without the catch, a rejected read would leave
  // the loop before the flag is set. Catching read failures keeps the copy
  // going and sets `settingsUnsaved` so the next edit writes the settings
  // record into the new namespace.
  it("is set when reading the settings record rejects during follow", async () => {
    const ns = namespaces();
    const open = ns.open;
    let rejectSettings = false;
    const nsWithReject = Object.assign(ns, {
      open: async (key: string) => {
        const store = await open(key);
        return {
          ...store,
          getText: (k: string) =>
            rejectSettings && k === SETTINGS_KEY
              ? Promise.reject(new Error("read failed"))
              : store.getText(k),
        };
      },
    });
    const { draft } = await wired(nsWithReject);
    expect(await draft.writeObject(pin("a", "edited"))).toBe(true);
    expect(await draft.saveSettings({ needsNoGps: false })).toBe(true);
    await flush();
    expect(draft.settingsUnsaved()).toBe(false);
    rejectSettings = true;
    expect(await draft.follow(NEW)).toBe(false);
    rejectSettings = false;
    expect(ns.files(NEW).has(objectKey("a"))).toBe(true);
    expect(ns.files(NEW).has(SETTINGS_KEY)).toBe(false);
    expect(draft.settingsUnsaved()).toBe(true);
  });

  // Why: a store whose `put` rejects during `follow` (rather than
  // resolving false) would leave the copy loop before `settingsUnsaved`
  // is set without the catch around `put`; catching write failures keeps
  // the copy going and flags the settings record for retry on the next edit.
  it("is set when writing the settings record rejects during follow", async () => {
    const ns = namespaces();
    const open = ns.open;
    let rejectPut = false;
    const nsWithReject = Object.assign(ns, {
      open: async (key: string) => {
        const store = await open(key);
        return {
          ...store,
          put: (k: string, data: string | Blob) =>
            rejectPut && k === SETTINGS_KEY
              ? Promise.reject(new Error("write failed"))
              : store.put(k, data),
        };
      },
    });
    const { draft } = await wired(nsWithReject);
    expect(await draft.writeObject(pin("a", "edited"))).toBe(true);
    expect(await draft.saveSettings({ needsNoGps: false })).toBe(true);
    await flush();
    expect(draft.settingsUnsaved()).toBe(false);
    rejectPut = true;
    expect(await draft.follow(NEW)).toBe(false);
    rejectPut = false;
    expect(ns.files(NEW).has(objectKey("a"))).toBe(true);
    expect(ns.files(NEW).has(SETTINGS_KEY)).toBe(false);
    expect(draft.settingsUnsaved()).toBe(true);
  });

  // Why: a failed settings copy in `follow` belongs to the open that
  // started it. If the tour closes and reopens before the copy finishes,
  // the closed open's failure must not set the new open's flag.
  it("a failed settings copy in follow after a close and reopen does not set the new open's flag", async () => {
    const ns = namespaces();
    const { draft } = await wired(ns);
    expect(await draft.saveSettings({ needsNoGps: false })).toBe(true);
    await flush();
    ns.holdPutsOf = settingsOnly;
    const moved = draft.follow(NEW);
    await flush();
    draft.reset();
    draft.present(OLD);
    await flush();
    ns.releasePuts(false);
    expect(await moved).toBe(false);
    await flush();
    expect(draft.settingsUnsaved()).toBe(false);
  });
});
