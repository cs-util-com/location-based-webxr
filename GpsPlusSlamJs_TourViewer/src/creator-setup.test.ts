/**
 * Why these tests matter: this feature has produced FOUR silent
 * data-loss defects in five review rounds, every one caught by a reviewer
 * and none by a gate, and all of them the same shape - the draft folder is
 * emptied and what should not have gone is written back afterwards.
 *
 * Two call sites do that, and until now only one of them could regress
 * noisily: the discard has an end-to-end test, and the spent-draft path
 * had nothing. Its window is not reachable from an e2e - it needs the zip
 * read inside `presentDraftForTour` held open mid-open - but it is
 * trivially reachable one level down, because `wireCreatorSetup` takes
 * `openDraftStore` as an injected dependency. A fake store whose `clear`
 * resolves from a deferred this file controls proves both re-writes with
 * no timing in them at all.
 *
 * These are the tests that fail if either loop is deleted.
 *
 * The module reaches no globals - every element it touches arrives in
 * `dom` - so this stays a pure test, as this package's unit tests are by
 * convention.
 */
import { landWrite } from "./test-support/land-write.js";
import { tourManifestIs } from "./test-support/open-tour.js";
import { stationBlocks } from "./test-support/station-content.js";
import { describe, expect, it } from "vitest";
import { Group, Matrix4, Object3D, Vector3 } from "three";
import type { DraftFileStore } from "gps-plus-slam-app-framework/storage";
import {
  AUTHOR_DEFAULT_SIZE_M,
  MIN_ALIGNMENT_SAMPLES,
} from "gps-plus-slam-app-framework/ar/qr/qr-mint-level";
import { wireCreatorSetup } from "./creator-setup.js";
import type { CreatorSetupDom } from "./creator-setup.js";
import {
  createTourViewerSession,
  createTourViewerStore,
} from "./tour-viewer-session.js";
import {
  CODES_KEY,
  CODES_REJECTED,
  deletedKey,
  META_KEY,
  objectKey,
  parseDraftObject,
  photoKey,
  readDraft,
  SETTINGS_REJECTED,
  visitKey,
} from "./draft-persistence.js";
import { serializeVisitLogEntry, type VisitLogEntry } from "./visit-log.js";
import {
  createEmptyTourManifest,
  tourObjectRecord,
  type TourObject,
  type TourPin,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import type { ObjectListHandlers } from "./object-list.js";
import {
  finishBlockedLead,
  TOUR_BROKEN_PLACING_LOCKED,
  TOUR_LOADING_PLACING_LOCKED,
} from "./qr-author-mode.js";
import {
  asHosted,
  stationIdOf,
  tourOf,
  withCaption,
} from "./test-support/tour-of.js";
import { SETTINGS_KEY } from "./tour-document-draft.js";
import {
  DRAFT_BEING_READ,
  DRAFT_DELETING,
  DRAFT_EDIT_MAKE_AGAIN,
  DRAFT_EDIT_NOT_APPLIED,
  DRAFT_EDIT_WAITS,
} from "./draft-edit-gate.js";
import { DRAFT_DECIDE_BEFORE_AR, DRAFT_DELETE_RUNS } from "./creator-draft.js";
import { manifestToWrite } from "./tour-document.js";

/** One fake element: the properties this module writes, and a click it can
 *  be told to fire. Not a DOM stand-in - only what `creator-setup` uses. */
interface FakeEl {
  hidden: boolean;
  textContent: string;
  disabled: boolean;
  value: string;
  open: boolean;
  /** The status line's AR clamp flag (`data-clamped`). */
  dataset: Record<string, string>;
  handlers: Map<string, () => void>;
  /** Attributes set (`aria-pressed` on "New station here"). */
  attributes: Record<string, string>;
  setAttribute: (name: string, value: string) => void;
  /** A boolean attribute set or removed (the pin text counter's
   *  `data-over`), kept in `attributes` as "". */
  toggleAttribute: (name: string, force: boolean) => boolean;
  focus: () => void;
  addEventListener: (type: string, handler: () => void) => void;
  click: () => void;
  bind: (bound: ObjectListHandlers) => void;
  render: () => void;
  /** What the setup bound to the object list (M4), so a test can drive an
   *  edit or a delete the way the list's buttons do. */
  listHandlers: ObjectListHandlers | null;
}

/** `object` as a draft holds it on disk (`tourObjectRecord`). */
function recordText(object: TourObject): string {
  return JSON.stringify(tourObjectRecord(object));
}

function el(): FakeEl {
  const handlers = new Map<string, () => void>();
  return {
    hidden: false,
    textContent: "",
    disabled: false,
    value: "",
    open: false,
    dataset: {},
    handlers,
    attributes: {},
    focus: () => undefined,
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    toggleAttribute(name, force) {
      if (force) this.attributes[name] = "";
      else delete this.attributes[name];
      return force;
    },
    addEventListener: (type, handler) => handlers.set(type, handler),
    click: () => handlers.get("click")?.(),
    // The object list's view (authoring plan M4): a stand-in - its model
    // is tested in object-list.test.ts, its DOM by the Playwright suite.
    listHandlers: null,
    bind(bound: ObjectListHandlers) {
      this.listHandlers = bound;
    },
    render: () => undefined,
  };
}

const DOM_KEYS = [
  "panel",
  "controls",
  "finishBlock",
  "replaceHelp",
  "replaceHelpGeneric",
  "replaceHelpDrive",
  "replaceDriveCopy",
  "uploadAsk",
  "uploadAskText",
  "uploadYes",
  "uploadNo",
  "sizeInput",
  "printPanel",
  "status",
  "finishButton",
  "finishStatus",
  "downloadButton",
  "addButton",
  "pinLabel",
  "pinLabelCount",
  "pinDescription",
  "pinDescriptionCount",
  "pinSave",
  "pinCancel",
  "photoButton",
  "newStationButton",
  "draftOffer",
  "draftOfferText",
  "draftRestore",
  "draftDismiss",
  "draftDiscard",
  "sizeOffer",
  "sizeOfferText",
  "sizeOfferUse",
  "sizeOfferKeep",
  "objectList",
  "keepScanRow",
  "keepScanInput",
  "debugSave",
  "debugSaveText",
  "debugSaveButton",
  "debugSaveStatus",
] as const;

function fakeDom(): Record<(typeof DOM_KEYS)[number], FakeEl> {
  const out = {} as Record<(typeof DOM_KEYS)[number], FakeEl>;
  for (const key of DOM_KEYS) out[key] = el();
  return out;
}

/** A plain in-memory store. No deferred `clear` any more: the deletes are
 *  targeted, so which id is deleted no longer depends on when anything
 *  settles - which is the property these tests exist to hold. */
function memoryStore(
  seed: Record<string, string> = {},
  options: {
    removeNeverSettles?: boolean;
    putFails?: boolean;
    /** Refuse every put whose key this names (the others land). */
    failKeys?: (key: string) => boolean;
    holdFirstPut?: boolean;
    /** Hold every put whose key this names, until `releaseHeldKeys`. */
    holdKeys?: (key: string) => boolean;
    /** Refuse this many removes (they leave the file), then work. */
    refuseRemoves?: number;
  } = {},
): {
  store: DraftFileStore;
  files: Map<string, unknown>;
  putKeys: string[];
  metaPuts: string[];
  /** Every codes record written (`CODES_KEY`), in order. */
  codesPuts: string[];
  releaseHeldPut: () => void;
  releaseHeldKeys: () => void;
} {
  const files = new Map<string, unknown>(Object.entries(seed));
  const putKeys: string[] = [];
  const metaPuts: string[] = [];
  const codesPuts: string[] = [];
  let held: (() => void) | null = null;
  let released = false;
  const heldByKey: (() => void)[] = [];
  let refusedRemoves = 0;
  const refuses =
    options.failKeys ?? ((): boolean => options.putFails === true);
  const recordPut = (key: string, data: unknown): void => {
    putKeys.push(key);
    if (typeof data !== "string") return;
    if (key === META_KEY) metaPuts.push(data);
    if (key === CODES_KEY) codesPuts.push(data);
  };
  const store: DraftFileStore = {
    put: (key: string, data: unknown) => {
      recordPut(key, data);
      // A store that REFUSES, as the real one does on a quota wall or a
      // revoked directory handle: `put` reports false rather than throwing.
      if (refuses(key)) return Promise.resolve(false);
      if (options.holdKeys?.(key) === true) {
        return new Promise<boolean>((resolve) => {
          heldByKey.push(() => {
            files.set(key, data);
            resolve(true);
          });
        });
      }
      // A store that is SLOW on its first write, so a test can decide when
      // that write lands relative to later ones.
      if (options.holdFirstPut === true && held === null && !released) {
        return new Promise<boolean>((resolve) => {
          held = () => {
            files.set(key, data);
            resolve(true);
          };
        });
      }
      files.set(key, data);
      return Promise.resolve(true);
    },
    getText: (key: string) => {
      const value = files.get(key);
      return Promise.resolve(typeof value === "string" ? value : undefined);
    },
    getBlob: () => Promise.resolve(undefined),
    keys: () => Promise.resolve([...files.keys()]),
    remove: (key: string) => {
      // A delete that never settles models the tab being closed mid-sweep,
      // and a store that refuses the removal outright. Both leave the file
      // on disk, which is what the meta has to outrank.
      if (options.removeNeverSettles === true)
        return new Promise<void>(() => {});
      if (refusedRemoves < (options.refuseRemoves ?? 0)) {
        refusedRemoves += 1;
        return Promise.resolve();
      }
      files.delete(key);
      return Promise.resolve();
    },
    clear: () => {
      // Empties, like the real one. A no-op here would let a test pass
      // against production code that still called `clear` (PR #454 review).
      files.clear();
      return Promise.resolve();
    },
  };
  return {
    store,
    files,
    putKeys,
    metaPuts,
    codesPuts,
    releaseHeldPut: () => {
      released = true;
      held?.();
      held = null;
    },
    releaseHeldKeys: () => {
      for (const land of heldByKey.splice(0)) land();
    },
  };
}

function pin(id: string): TourPin {
  return {
    id,
    kind: "shortText",
    view: "pin",
    caption: `pin ${id}`,
    createdAtIso: "2026-09-10T00:00:01.000Z",
    geo: { lat: 47.5, lon: 8.7, alt: 400, headingDeg: 0 },
  };
}

/**
 * A store state aligned enough for a placement to be allowed.
 *
 * Only the three selectors `placementAllowed` and `standingGeo` reach for -
 * the alignment matrix, this session's GPS fixes, and the zero reference -
 * so this is deliberately the SHAPE those selectors read rather than a
 * real store driven by real actions. A real one would need the whole
 * alignment pipeline to run for a test about a file being written.
 */
function alignedArStore(): unknown {
  const state = {
    gpsData: {
      zero: { lat: 47.5, lon: 8.7 },
      gpsEvents: {
        alignmentMatrix: new Matrix4(),
        // `sampleCount` counts fixes SINCE the session started, and
        // `ctx.gpsSamplesAtSessionStart` is 0 in a fresh session, so the
        // length is the count.
        gpsPositions: Array.from({ length: MIN_ALIGNMENT_SAMPLES }, () => ({
          latitude: 47.5,
          longitude: 8.7,
        })),
      },
    },
  };
  // `dispatch` records what the setup logs into the troubleshooting
  // recording (`tourAuthoring/*`); nothing reads it back into state.
  const dispatched: unknown[] = [];
  return {
    getState: () => state,
    subscribe: () => () => undefined,
    dispatch: (action: unknown) => dispatched.push(action),
    dispatched,
  };
}

/** A reticle that always has a surface under it, at the origin. */
function fakeReticle(): unknown {
  return {
    isVisible: () => true,
    getWorldPosition: (v: Vector3) => v.set(1, 0, -2),
  };
}

function wire(
  store: DraftFileStore,
  options: {
    firstOpenFails?: boolean;
    placeable?: boolean;
    /** Turn the world group about +Y (up) by this many degrees. */
    worldGroupYawDeg?: number;
    /** The page hears the set of codes changed (follow-up F16). */
    onCodesChanged?: () => void;
    /** A store per draft namespace (by its key); `store` otherwise. */
    storeFor?: (key: string) => DraftFileStore;
    /** One store for the session and the AR side, as the page wires it
     *  (`main.ts`): the codes' dispatches then reach the subscriptions. */
    oneStore?: boolean;
    /** The AR status, switchable mid-test (a session ending); by default
     *  "running" for a placeable wiring, "idle" otherwise. */
    arStatus?: { value: string };
    /** Every draft store open waits for this (a slow OPFS open). */
    openGate?: Promise<void>;
    /** A scene the previews render into (none: no previews at all). */
    scene?: Object3D;
  } = {},
) {
  let opens = 0;
  // The AR world group, one metre east of the odometry origin: the pin's
  // world position minus this offset is its position in odometry.
  const worldGroup = new Group();
  worldGroup.position.set(1, 0, 0);
  worldGroup.rotation.y = ((options.worldGroupYawDeg ?? 0) * Math.PI) / 180;
  worldGroup.updateMatrixWorld();
  const dom = fakeDom();
  const pageStore =
    options.oneStore === true ? createTourViewerStore() : undefined;
  const ctx = createTourViewerSession(pageStore);
  // Everything a placement needs beyond the store: a measured level, a
  // live session, a reticle with a surface, and an aligned AR state.
  if (options.placeable === true) {
    ctx.reticle = fakeReticle() as never;
    // Placing needs a tour open on the page (only an open tour keeps a
    // draft): a hosted zip holding no codes, all a placement reads of it.
    ctx.session = {
      archive: { size: 0 },
      entries: [],
      loadEntryText: () => Promise.reject(new Error("no such entry")),
    } as never;
  }
  const arStore = (pageStore ??
    (options.placeable === true
      ? alignedArStore()
      : createTourViewerStore())) as { dispatched?: unknown[] };
  const setup = wireCreatorSetup({
    ctx,
    mode: "creator",
    ...(options.onCodesChanged === undefined
      ? {}
      : { onCodesChanged: options.onCodesChanged }),
    arStore: arStore as never,
    arController: {
      getState: () => ({
        status:
          options.arStatus?.value ??
          (options.placeable === true ? "running" : "idle"),
      }),
      disable: () => undefined,
    } as never,
    // `getScene` yields null, so `previewObject` returns before touching
    // three.js: these tests are about what reaches DISK, and a placement
    // must be provable without a renderer.
    seams: {
      // The object list's outcome hold and Undo window (M4 review #5):
      // never fired here - these tests are about what reaches disk.
      schedule: () => () => undefined,
      canShareZip: () => false,
      getScene: () => options.scene ?? null,
      getArWorldGroup: () => worldGroup,
      createLabel: () => ({ object: new Object3D(), dispose: () => undefined }),
    } as never,
    wizard: { openStep: () => undefined, revealStep: () => undefined } as never,
    dom: dom as unknown as CreatorSetupDom,
    openDraftStore: (key: string) => {
      opens += 1;
      // The first open yields NO store - a browser without OPFS, blocked
      // site data, a quota wall - which is the path that fires the shared
      // persistence notice and burns its once-per-wiring flag.
      if (options.firstOpenFails === true && opens === 1) {
        return Promise.resolve(undefined);
      }
      const opened = options.storeFor?.(key) ?? store;
      return options.openGate === undefined
        ? Promise.resolve(opened)
        : options.openGate.then(() => opened);
    },
  });
  if (options.placeable === true) {
    setup.codes.setInHand({ id: "lvl", json: "{}" }, null);
  }
  return {
    dom,
    ctx,
    setup,
    pageStore,
    dispatched: arStore.dispatched ?? [],
  };
}

/**
 * Let every already-resolved microtask in the chain run: a macrotask
 * boundary drains the whole microtask queue, however deep the chain of
 * awaits (the per-id write queue added several, M4 review #7). A held
 * write stays held - only `releaseHeld*` lands it.
 */
async function settle(): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

const TOUR = "https://example.test/tour.zip";
const OTHER_TOUR = "https://example.test/other-tour.zip";

/** The `rejected` list of a written meta payload. A "Delete it" names the
 *  settings record (`SETTINGS_REJECTED`) beside the draft's ids. */
function rejectedOf(json: string | undefined): readonly string[] {
  return (
    (JSON.parse(String(json)) as { rejected?: readonly string[] }).rejected ??
    []
  );
}

describe("rejecting a draft deletes what was rejected, and nothing else", () => {
  it("deletes the draft's objects and leaves one placed after it was read", async () => {
    // THE contract, and the reason this whole shape changed. Discarding
    // used to empty the namespace and write back the survivors, so there
    // was always a moment when this session's work existed only in memory.
    // The ids now come from what `readDraft` returned, so a file written
    // after that read is not a candidate for deletion at all - which is
    // what "placed while the offer sat on screen" means, the offer not
    // being modal.
    const { store, files } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
      [objectKey("old-pin")]: recordText(pin("old-pin")),
    });
    const { dom, setup } = wire(store);

    setup.presentDraftForTour(TOUR);
    await settle();
    expect(dom.draftOffer.hidden, "the draft should have been offered").toBe(
      false,
    );

    // This session places, AFTER the draft was read. In the app this is
    // `writeObject`; here the file is written the same way it would be.
    await store.put(objectKey("mine"), recordText(pin("mine")));

    dom.draftDiscard.click();
    await settle();

    expect(
      files.has(objectKey("old-pin")),
      "the rejected draft's object must be gone",
    ).toBe(false);
    expect(
      files.has(objectKey("mine")),
      "a placement made after the read must never be touched",
    ).toBe(true);
    expect(files.has(META_KEY), "the gate file must survive").toBe(true);
  });

  it("reclaims files the read could not parse, which nothing else collects", async () => {
    // `draft.objects` is what PARSED. A record from an older version of the
    // app, or a photo whose bytes never landed - `writeDraftObject` returns
    // false when the photo write hits a quota wall and the record it already
    // wrote stays - are skipped by `readDraft` and leave their files behind.
    // `clear` used to sweep them on both paths; with its last caller gone,
    // deleting only the parsed ids would leak them for the life of the
    // origin, in a namespace keyed by tour url (PR #454 review, found
    // independently by both reviewers).
    const { store, files } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
      [objectKey("good")]: recordText(pin("good")),
      // Not JSON the parser accepts.
      [objectKey("older-shape")]: JSON.stringify({ id: "older-shape" }),
      // Bytes with no record at all.
      [photoKey("orphan-bytes")]: "bytes",
    });
    const { dom, setup } = wire(store);

    setup.presentDraftForTour(TOUR);
    await settle();
    dom.draftDiscard.click();
    await settle();

    expect(files.has(objectKey("good"))).toBe(false);
    expect(
      files.has(objectKey("older-shape")),
      "a record the read refused is still a file",
    ).toBe(false);
    expect(
      files.has(photoKey("orphan-bytes")),
      "bytes whose record never landed have no object id to find them by",
    ).toBe(false);
  });

  it("deletes a photo's bytes along with its record", async () => {
    // An object is TWO files. Deleting only the record leaves orphaned
    // bytes in a namespace that lives as long as the tour does, and a
    // caller should not have to know that an object is two things.
    const { store, files } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
      [objectKey("shot")]: recordText(pin("shot")),
      [photoKey("shot")]: "bytes",
    });
    const { dom, setup } = wire(store);

    setup.presentDraftForTour(TOUR);
    await settle();
    dom.draftDiscard.click();
    await settle();

    expect(files.has(objectKey("shot"))).toBe(false);
    expect(files.has(photoKey("shot"))).toBe(false);
  });
});

describe("the rejection is committed by the meta write", () => {
  it("holds even when the deletes never run at all", async () => {
    // THE test this change exists for; it fails against the previous
    // shape. A discard used to rewrite the meta and THEN remove the object
    // files without awaiting them, so the moment a rejection became true
    // was spread over several writes. A reload landing between them - or a
    // delete that simply failed - found a valid meta plus the rejected
    // objects still on disk, and offered the creator the draft they had
    // just thrown away. Here the deletes never settle, so the rejection
    // has to hold on the meta alone.
    const { store, files } = memoryStore(
      {
        [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
        [objectKey("old-pin")]: recordText(pin("old-pin")),
        [photoKey("old-pin")]: "bytes",
      },
      { removeNeverSettles: true },
    );
    const { dom, setup } = wire(store);

    setup.presentDraftForTour(TOUR);
    await settle();
    dom.draftDiscard.click();
    await settle();

    expect(
      files.has(objectKey("old-pin")),
      "the delete deliberately never ran - that is the point",
    ).toBe(true);
    const reread = await readDraft(store);
    expect(
      reread?.draft.objects,
      "the meta write alone has to be enough",
    ).toEqual([]);
  });

  it("re-states the rejection on the next meta write, so a placement cannot un-reject it", async () => {
    // The meta is rewritten on every mint, every finish and every tour
    // open - NOT on a placement, which writes only the object file
    // (PR #456 review corrected this claim). A write that dropped the list
    // would resurrect a draft whose files are still there, which is the
    // same failure one step later. The re-open below is one of those write
    // paths.
    const { store } = memoryStore(
      {
        [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
        [objectKey("old-pin")]: recordText(pin("old-pin")),
      },
      { removeNeverSettles: true },
    );
    const { dom, setup } = wire(store);

    setup.presentDraftForTour(TOUR);
    await settle();
    dom.draftDiscard.click();
    await settle();

    // A later meta write, as re-opening the tour makes.
    dom.sizeInput.value = "25"; // cm, as the field reads (printed-side.ts)
    setup.presentDraftForTour(TOUR);
    await settle();

    const reread = await readDraft(store);
    expect(reread?.draft.objects).toEqual([]);
  });

  it("says so when the rejection could not be committed, and deletes nothing", async () => {
    // Why this test matters: the creator tapped "Delete it" and nothing was
    // deleted. Without a word on screen they carry on believing the draft
    // is gone, and meet it again on the next open with no explanation.
    // This module has exactly one channel for a refused write and
    // `draftWrite` already uses it for the same underlying condition -
    // the store refused a `put`. A discard that fails silently is that
    // condition reported nowhere (PR #455 review, CodeRabbit).
    const { store, files } = memoryStore(
      {
        [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
        [objectKey("old-pin")]: recordText(pin("old-pin")),
      },
      { putFails: true },
    );
    const { dom, ctx, setup } = wire(store);

    setup.presentDraftForTour(TOUR);
    await settle();
    expect(
      ctx.placementNote,
      "nothing has failed yet - the note must be caused by the tap",
    ).toBeNull();

    dom.draftDiscard.click();
    await settle();

    expect(
      files.has(objectKey("old-pin")),
      "an uncommitted rejection must delete nothing - the meta still points at it",
    ).toBe(true);
    expect(ctx.placementNote).toContain("Could not delete the saved draft");
  });

  it("does not commit a refused discard with a later meta write", async () => {
    // Why this test matters: every meta write states the rejections. One
    // that took them from a refused discard would land later and commit the
    // discard the creator was just told had failed.
    let refuseMeta = false;
    const { store, files } = memoryStore(
      {
        [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
        [objectKey("old-pin")]: recordText(pin("old-pin")),
      },
      { failKeys: (key) => refuseMeta && key === META_KEY },
    );
    const { dom, setup } = wire(store);

    setup.presentDraftForTour(TOUR);
    await settle();
    refuseMeta = true;
    dom.draftDiscard.click();
    await settle();
    refuseMeta = false;

    // The open's own meta write.
    setup.resetFinishStep();
    setup.presentDraftForTour(TOUR);
    await settle();

    expect(rejectedOf(String(files.get(META_KEY)))).toEqual([]);
    expect(dom.draftOffer.hidden, "the draft is offered again").toBe(false);
  });

  it("still speaks when the shared persistence notice has been used up", async () => {
    // Why this test matters: the FIRST version of this branch reused
    // `noteNoPersistence`, which fires ONCE per wiring. A quota wall is
    // rarely a one-off, so an earlier refused write burns that flag and the
    // creator's next tap clears its note from screen - leaving a failed
    // discard completely mute, which is the silence the branch was added to
    // close. Found by review, not by the test written with the branch
    // (PR #456).
    const { store } = memoryStore(
      {
        [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
        [objectKey("old-pin")]: recordText(pin("old-pin")),
      },
      { putFails: true },
    );
    const { dom, ctx, setup } = wire(store, { firstOpenFails: true });

    // A tour with no persistence at all burns the shared notice...
    setup.presentDraftForTour("https://example.test/other.zip");
    await settle();
    expect(
      ctx.placementNote,
      "the shared notice must actually have fired, or this proves nothing",
    ).not.toBeNull();
    // ...and the creator's next tap clears it from the screen.
    ctx.placementNote = null;

    setup.presentDraftForTour(TOUR);
    await settle();
    dom.draftDiscard.click();
    await settle();

    expect(ctx.placementNote).toContain("Could not delete the saved draft");
  });

  it("lets the newer meta write win, even when an older one is still in flight", async () => {
    // Why this test matters: every meta write targets ONE key, and the
    // mint, finish and tour-open writes are never awaited. An older write
    // landing later overwrites a newer one - and when the newer one is the
    // discard, the draft the creator just rejected comes back
    // (PR #456 review, CodeRabbit).
    const { store, files, releaseHeldPut } = memoryStore(
      {},
      { holdFirstPut: true },
    );
    const { dom, setup } = wire(store);

    // Open one: no draft yet, so the open records the meta - and that write
    // is HELD, still in flight, carrying an empty rejection list.
    setup.presentDraftForTour(TOUR);
    await settle();

    // The draft open two finds, as a previous session would have left it.
    files.set(
      META_KEY,
      JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
    );
    files.set(objectKey("old-pin"), recordText(pin("old-pin")));

    setup.presentDraftForTour(TOUR);
    await settle();
    // Nothing is read, and so nothing can be answered, before the held
    // write lands: landing later, it would overwrite the rejection with the
    // empty list of open one.
    expect(dom.draftOffer.hidden, "the read waits for the held write").toBe(
      true,
    );
    releaseHeldPut();
    await settle();
    dom.draftDiscard.click();
    await settle();

    // Asserted on the META, not on what `readDraft` returns. The first
    // version of this test read the draft back and passed with the chain
    // REMOVED: the discard had already deleted the object file, so the
    // resurrected meta had nothing left to point at. What the ordering
    // decides is this list, so this list is what the test reads.
    const written = JSON.parse(String(files.get(META_KEY))) as {
      rejected?: readonly string[];
    };
    expect(
      written.rejected,
      "a stale write must not overwrite the committed rejection",
    ).toEqual(["old-pin", SETTINGS_REJECTED, CODES_REJECTED]);
  });

  it("does not let a stalled tour block a DIFFERENT tour's discard", async () => {
    // Why this test matters: the write chain that fixes the ordering also
    // makes every later meta write wait on the earliest. A `put` that never
    // SETTLES is not caught by `catch`, so without a reset at tour close a
    // single stalled write would block every discard for the life of the
    // page - neither deleting nor reporting, which is worse than the race
    // the chain was added to close (PR #457 review).
    const { store, files } = memoryStore({}, { holdFirstPut: true });
    const { dom, setup } = wire(store);

    // Tour one: no draft, so the open records the meta - and that write is
    // held forever. It is never released in this test.
    setup.presentDraftForTour(OTHER_TOUR);
    await settle();
    setup.resetFinishStep();

    // A DIFFERENT tour, with a draft to reject. Different tour, different
    // OPFS namespace, so nothing it writes is ordered against tour one's.
    files.set(
      META_KEY,
      JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
    );
    files.set(objectKey("old-pin"), recordText(pin("old-pin")));
    setup.presentDraftForTour(TOUR);
    await settle();
    dom.draftDiscard.click();
    await settle();

    expect(
      files.has(objectKey("old-pin")),
      "the discard must not be waiting on the previous tour's stalled write",
    ).toBe(false);
  });

  it("keeps the ordering across a close and reopen of the SAME tour", async () => {
    // Why this test matters: the reset that stops a stalled tour blocking
    // the next one must not be applied to the same tour reopened. That is
    // the same OPFS directory, and reopening one link after a finish is a
    // real path - so a slow write from before the close still targets it.
    // On a fresh chain it lands after the reopened tour's writes and
    // clobbers them with the values it captured before (PR #458 review).
    const { store, files, releaseHeldPut } = memoryStore(
      {},
      { holdFirstPut: true },
    );
    const { dom, setup } = wire(store);

    // Open: no draft, so the meta is recorded - and that write is held.
    setup.presentDraftForTour(TOUR);
    await settle();

    // Closed, then the SAME link reopened, now with a draft on disk.
    setup.resetFinishStep();
    files.set(
      META_KEY,
      JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
    );
    files.set(objectKey("old-pin"), recordText(pin("old-pin")));
    setup.presentDraftForTour(TOUR);
    await settle();
    expect(dom.draftOffer.hidden, "the read waits for the held write").toBe(
      true,
    );
    releaseHeldPut();
    await settle();
    dom.draftDiscard.click();
    await settle();

    // Read what is ON DISK, not the order the writes were ISSUED.
    // Written against `metaPuts` first, this passed with the scoping
    // removed: the issue order never changes, only the landing order does,
    // and the held write only reaches `files` when released.
    expect(
      rejectedOf(String(files.get(META_KEY))),
      "the write from before the close must not land last",
    ).toEqual(["old-pin", SETTINGS_REJECTED, CODES_REJECTED]);
  });

  it("keeps a tour's ordering across ANOTHER tour opened in between", async () => {
    // Why this test matters: keying the chain to "the last tour seen" held
    // for A -> close -> A but not for A -> B -> A. Opening B reset the
    // chain, and reopening A reset it again, so A's stalled first write was
    // left off every chain and landed after A's reopened writes - the same
    // clobber, one intermediate tour later. A chain PER TOUR holds for any
    // interleaving (PR #459 review, found by both reviewers).
    //
    // The fake hands the same store to every tour, where production gives
    // each its own directory. That does not weaken the test: what is under
    // test is which CHAIN a write joins, and the seeding below puts A's
    // draft in place before A is reopened.
    const { store, files, releaseHeldPut } = memoryStore(
      {},
      { holdFirstPut: true },
    );
    const { dom, setup } = wire(store);

    // A: no draft, so the open records the meta - and that write is held.
    setup.presentDraftForTour(TOUR);
    await settle();
    setup.resetFinishStep();

    // B, opened and closed in between.
    setup.presentDraftForTour(OTHER_TOUR);
    await settle();
    setup.resetFinishStep();

    // A again, now with a draft to reject.
    files.set(
      META_KEY,
      JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
    );
    files.set(objectKey("old-pin"), recordText(pin("old-pin")));
    setup.presentDraftForTour(TOUR);
    await settle();
    expect(dom.draftOffer.hidden, "the read waits for the held write").toBe(
      true,
    );
    releaseHeldPut();
    await settle();
    dom.draftDiscard.click();
    await settle();

    expect(
      rejectedOf(String(files.get(META_KEY))),
      "A's stalled first write must still land BEFORE A's reopened ones",
    ).toEqual(["old-pin", SETTINGS_REJECTED, CODES_REJECTED]);
  });

  it("treats two urls that differ only in whitespace as ONE namespace", async () => {
    // Why this test matters: the OPFS directory and the meta key come from
    // `draftKeyForTour`, which trims. Keying the write chain on the RAW url
    // gave those two urls independent chains over one directory - the same
    // clobber as an unordered write, through another door. Reachable: the
    // paste paths trim before opening, but the `?qr=` boot passes the
    // decoded payload through untouched, and that payload is external data
    // (PR #460 review).
    const { store, files, releaseHeldPut } = memoryStore(
      {},
      { holdFirstPut: true },
    );
    const { dom, setup } = wire(store);

    // Launched from a QR payload carrying stray whitespace: no draft yet, so
    // the open records the meta - and that write is held.
    setup.presentDraftForTour(` ${TOUR} `);
    await settle();
    setup.resetFinishStep();

    // The same tour, pasted this time, so already trimmed.
    files.set(
      META_KEY,
      JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
    );
    files.set(objectKey("old-pin"), recordText(pin("old-pin")));
    setup.presentDraftForTour(TOUR);
    await settle();
    expect(dom.draftOffer.hidden, "the read waits for the held write").toBe(
      true,
    );
    releaseHeldPut();
    await settle();
    dom.draftDiscard.click();
    await settle();

    expect(
      rejectedOf(String(files.get(META_KEY))),
      "one directory must mean one chain, however the url was spelled",
    ).toEqual(["old-pin", SETTINGS_REJECTED, CODES_REJECTED]);
  });

  it("sweeps a rejection whose deletes never finished, on the next open", async () => {
    // The files of an interrupted sweep have no other collector: the offer
    // never shows them again, and `clear` lost its last caller. Without
    // this they would sit in the tour's namespace for the life of the
    // origin.
    //
    // The LIVE object is what makes this test about the sweep. Written
    // without it, the draft's only object was the rejected one, so the
    // read came back empty, the draft counted as SPENT, and the spent
    // path's own deletes cleaned up - the test passed with the sweep loop
    // deleted. Verified by deleting it.
    const { store, files } = memoryStore({
      [META_KEY]: JSON.stringify({
        tourUrl: TOUR,
        sizeM: 0.16,
        level: null,
        rejected: ["left-behind"],
      }),
      [objectKey("left-behind")]: recordText(pin("left-behind")),
      [photoKey("left-behind")]: "bytes",
      [objectKey("alive")]: recordText(pin("alive")),
    });
    const { dom, setup } = wire(store);

    setup.presentDraftForTour(TOUR);
    await settle();

    expect(
      dom.draftOffer.hidden,
      "the draft must still be OFFERED - a spent draft would delete these anyway",
    ).toBe(false);
    expect(files.has(objectKey("left-behind"))).toBe(false);
    expect(files.has(photoKey("left-behind"))).toBe(false);
    expect(
      files.has(objectKey("alive")),
      "the sweep takes the rejected ids and nothing else",
    ).toBe(true);
  });

  it("does not reject a placement made after the tap", async () => {
    // The list is the READ's snapshot, so work done while the offer sat on
    // screen is not in it. Committing the rejection must not widen it.
    const { store } = memoryStore(
      {
        [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
        [objectKey("old-pin")]: recordText(pin("old-pin")),
      },
      { removeNeverSettles: true },
    );
    const { dom, setup } = wire(store);

    setup.presentDraftForTour(TOUR);
    await settle();
    await store.put(objectKey("mine"), recordText(pin("mine")));
    dom.draftDiscard.click();
    await settle();

    const reread = await readDraft(store);
    expect(reread?.draft.objects.map((o) => o.id)).toEqual(["mine"]);
  });
});

describe("the spent-draft path", () => {
  it("deletes the draft the hosted zip already carries, and keeps the gate file", async () => {
    // Spent means the hosted zip has everything, so the files are safe to
    // drop - and this used to be a `clear`, which could not tell them from
    // anything placed during the reads that decide "spent". The list comes
    // from the read now, so it cannot include a later placement.
    const { store, files } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
      [objectKey("hosted")]: recordText(pin("hosted")),
    });
    const { ctx, dom, setup } = wire(store);
    // The hosted manifest already carries it, and the draft holds no
    // measurement, so `draftIsSpent` is true.
    ctx.tourDocument.open(tourOf([pin("hosted")]));

    // Set explicitly first: the fake element starts visible, so "still
    // hidden" would otherwise be true for the wrong reason.
    dom.draftOffer.hidden = true;
    setup.presentDraftForTour(TOUR);
    await settle();

    expect(
      files.has(objectKey("hosted")),
      "a spent draft's files should be deleted",
    ).toBe(false);
    expect(files.has(META_KEY), "the gate file is rewritten, not deleted").toBe(
      true,
    );
    expect(dom.draftOffer.hidden, "a spent draft is never offered").toBe(true);
  });

  it("marks it rejected BEFORE deleting, so an interrupted sweep cannot undo it", async () => {
    // Why this test matters: the discard has had this commit point tested
    // since PR #456, and the spent path - which empties the same folder -
    // had nothing. A mutation sweep over every write path found it: the
    // whole line that rejects the stored ids could be deleted and
    // the entire unit suite stayed green.
    //
    // `removeNeverSettles` is the interrupted sweep: the deletes are
    // issued and never land, exactly as a tab closed mid-sweep leaves
    // them. What must survive is the META, because that is the only
    // record that says these files no longer count.
    const { store, files } = memoryStore(
      {
        [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
        [objectKey("hosted")]: recordText(pin("hosted")),
      },
      { removeNeverSettles: true },
    );
    const { ctx, setup } = wire(store);
    ctx.tourDocument.open(tourOf([pin("hosted")]));

    setup.presentDraftForTour(TOUR);
    await settle();

    expect(
      rejectedOf(files.get(META_KEY) as string),
      "the meta must reject the ids whose deletes are still in flight",
    ).toContain("hosted");
  });

  it("deletes nothing when the rejection could not be committed", async () => {
    // The other half of the same commit point, and the direction that
    // loses data rather than merely leaking it: if the meta write fails
    // and the deletes run anyway, the files are gone while the only record
    // of that decision never reached disk. The next open then re-offers a
    // draft whose objects no longer exist.
    const { store, files } = memoryStore(
      {
        [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
        [objectKey("hosted")]: recordText(pin("hosted")),
      },
      { putFails: true },
    );
    const { ctx, setup } = wire(store);
    ctx.tourDocument.open(tourOf([pin("hosted")]));

    setup.presentDraftForTour(TOUR);
    await settle();

    expect(
      files.has(objectKey("hosted")),
      "a refused commit must leave the files alone",
    ).toBe(true);
    expect(
      ctx.placementNote,
      "and the creator has to hear that nothing is being saved",
    ).toContain("not saving a backup copy");
  });
});

/**
 * Why these tests matter: a tour of an older format is refused, never
 * converted, so its draft has nothing left to be restored into. The
 * refusal deletes it and says so - but only that tour's: the draft of
 * another tour on the same device is its creator's unsaved work.
 */
describe("a refused older tour's draft", () => {
  it("is deleted, another tour's is left, and whether one was there is said", async () => {
    const a = memoryStore({
      [META_KEY]: "{}",
      [objectKey("p1")]: "{}",
    });
    const b = memoryStore({
      [META_KEY]: "{}",
      [objectKey("p2")]: "{}",
    });
    const { setup } = wire(a.store, {
      storeFor: (key) => (key.includes("other-tour") ? b.store : a.store),
    });
    await expect(setup.forgetRefusedDraft(TOUR)).resolves.toBe(true);
    expect([...a.files.keys()]).toEqual([]);
    expect([...b.files.keys()].sort()).toEqual(
      [META_KEY, objectKey("p2")].sort(),
    );
    await expect(
      setup.forgetRefusedDraft(TOUR),
      "nothing is left to delete",
    ).resolves.toBe(false);
    // The other tour's link refused in turn: its own draft goes.
    await expect(setup.forgetRefusedDraft(OTHER_TOUR)).resolves.toBe(true);
    expect([...b.files.keys()]).toEqual([]);
  });

  // Why: a refused 3.x copy and the 4.0 copy of the same tour carry the
  // same tour id, so they share a draft. Only a draft PROVED to be from an
  // older version may go - a record this version would read is the newer
  // copy's unsaved work.
  it("is kept when it holds a record this version reads (the newer copy's work)", async () => {
    const a = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16 }),
      [objectKey("p1")]: recordText(pin("p1")),
      [objectKey("p2")]: "{}",
    });
    const { setup } = wire(a.store);
    await expect(setup.forgetRefusedDraft(TOUR)).resolves.toBe(false);
    expect(a.files.size).toBe(3);
  });

  it("is kept when nothing in it says which version wrote it", async () => {
    const a = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16 }),
      [objectKey("p1")]: "not json",
    });
    const { setup } = wire(a.store);
    await expect(setup.forgetRefusedDraft(TOUR)).resolves.toBe(false);
    expect(a.files.size).toBe(2);
  });

  // Why: a draft this version opened is this version's from then on,
  // whatever its object records. One holding only an older version's
  // records and a deletion (a tombstone writes no meta) read as older, so
  // refusing an older copy of the same tour cleared it and the deletion
  // was lost. Opening the draft stamps the meta, so the refusal keeps it.
  it("is kept once this version opened it, though its records are older and its work a deletion", async () => {
    const a = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16 }),
      [objectKey("old")]: "{}",
      [deletedKey("hosted")]: "1",
    });
    const { ctx, dom, setup } = wire(a.store);
    ctx.tourDocument.open(tourOf([pin("hosted")]));
    dom.draftOffer.hidden = true;
    setup.presentDraftForTour(TOUR);
    await settle();
    // The precondition: the draft stays (its deletion is offered), so no
    // spent sweep stamped the meta on its own.
    expect(dom.draftOffer.hidden).toBe(false);
    await expect(setup.forgetRefusedDraft(TOUR)).resolves.toBe(false);
    expect(a.files.has(deletedKey("hosted"))).toBe(true);
  });

  it("is none where the device keeps no drafts", async () => {
    const { setup } = wire(memoryStore().store, { firstOpenFails: true });
    await expect(setup.forgetRefusedDraft(TOUR)).resolves.toBe(false);
  });

  // Why (B2a review finding 4): a file's content key names the recording,
  // not the tour, so another tour on the same recording may keep its
  // draft under it; a refusal must never delete by such a key.
  it("is kept when the refused file is known only by its content key", async () => {
    const a = memoryStore({ [META_KEY]: "{}", [objectKey("p1")]: "{}" });
    const { setup } = wire(a.store);
    await expect(
      setup.forgetRefusedDraft("local-file:0123456789abcdef0123456789abcdef"),
    ).resolves.toBe(false);
    expect(a.files.size).toBe(2);
  });
});

describe("placing is locked while no tour is open", () => {
  it("keeps Pin, Photo and New station locked and places nothing, then unlocks once a tour opens", async () => {
    // Why this test matters: only an open tour keeps a draft on this
    // phone. Work placed with none lived in memory alone, so a reload, a
    // tab kill or an AR crash lost it without a word. The camera opens the
    // tour from its printed code; until then the panel locks placing and
    // says so (`NO_TOUR_PLACING_LOCKED`), and nothing can be lost.
    const { store } = memoryStore();
    const { ctx, dom, setup } = wire(store, { placeable: true });
    const tour = ctx.session;
    ctx.session = null;

    dom.pinLabel.value = "Gate";
    dom.pinSave.click();
    await settle();
    expect(ctx.tourDocument.entries(), "nothing placed").toEqual([]);
    expect(dom.addButton.disabled).toBe(true);
    expect(dom.photoButton.disabled).toBe(true);
    expect(dom.newStationButton.disabled).toBe(true);

    ctx.session = tour;
    setup.presentDraftForTour(TOUR);
    await settle();
    dom.pinLabel.value = "Gate";
    dom.pinSave.click();
    await settle();
    expect(dom.addButton.disabled).toBe(false);
    expect(ctx.tourDocument.entries()).toHaveLength(1);
  });

  it("stays locked while the open tour's manifest is still loading, and nothing is lost once it settles", async () => {
    // Why this test matters: the page sets its session before tour.json
    // has arrived, and only the manifest's settle opens the tour document.
    // A pin placed in between landed in the "no tour" document, and the
    // settle's open dropped it without a word. So placing waits for the
    // manifest too, and the line says why.
    const { store } = memoryStore();
    const { ctx, dom, setup } = wire(store, { placeable: true });
    tourManifestIs(ctx, "pending");
    setup.renderAuthorReadout();

    dom.pinLabel.value = "Gate";
    dom.pinSave.click();
    await settle();
    expect(ctx.tourDocument.entries(), "nothing placed").toEqual([]);
    expect(dom.addButton.disabled).toBe(true);
    expect(dom.photoButton.disabled).toBe(true);
    expect(dom.newStationButton.disabled).toBe(true);
    expect(dom.status.textContent).toContain(TOUR_LOADING_PLACING_LOCKED);

    // The settle, as the page runs it: the document opens, then the status.
    ctx.tourDocument.open(createEmptyTourManifest());
    tourManifestIs(ctx, "settled");
    setup.presentDraftForTour(TOUR);
    await settle();
    dom.pinLabel.value = "Gate";
    dom.pinSave.click();
    await settle();
    expect(dom.addButton.disabled).toBe(false);
    expect(dom.status.textContent).not.toContain(TOUR_LOADING_PLACING_LOCKED);
    expect(ctx.tourDocument.entries()).toHaveLength(1);
  });

  it("says why placing stays locked after the tour's file did not read, with no work held", async () => {
    // Why this test matters: a broken manifest locks placing for good, but
    // the finish's blocked lead speaks only once there is work
    // (`finishReadiness` says "not-measured" first), so with nothing held
    // the creator saw greyed buttons and no reason. The line names it.
    const { store } = memoryStore();
    const { ctx, dom, setup } = wire(store, { placeable: true });
    // No work held: no code in hand, nothing placed.
    setup.codes.clearInHand();
    tourManifestIs(ctx, "broken");
    setup.renderAuthorReadout();
    await settle();
    expect(dom.addButton.disabled).toBe(true);
    expect(dom.photoButton.disabled).toBe(true);
    expect(dom.newStationButton.disabled).toBe(true);
    expect(
      dom.status.textContent,
      "the finish lead stays silent",
    ).not.toContain(finishBlockedLead("manifest-broken"));
    expect(dom.status.textContent).toContain(TOUR_BROKEN_PLACING_LOCKED);
    expect(dom.status.textContent).not.toContain(TOUR_LOADING_PLACING_LOCKED);
  });
});

describe("a placement reaches the draft", () => {
  it("writes the object file, not just the in-memory list", async () => {
    // Why this test matters: this is THE write the whole feature exists
    // for - the one that survives the OS killing the tab mid-walk - and
    // until the mutation sweep of 2026-09-11 the entire body of
    // the placement's draft write could be deleted with every unit test still
    // green. Sixteen tests covered what happens to a draft AFTERWARDS and
    // none covered it being made.
    const { store, files } = memoryStore();
    const { ctx, dom, setup } = wire(store, { placeable: true });
    setup.presentDraftForTour(TOUR);
    await settle();

    dom.pinLabel.value = "Gate";
    dom.pinSave.click();
    await settle();

    const placed = ctx.tourDocument.entries()[0]?.object;
    expect(placed, "the tap should have placed a pin").toBeDefined();
    expect(
      files.has(objectKey(String(placed?.id))),
      "the placed pin must be on disk, not only in the page's document",
    ).toBe(true);
  });

  it("counts the pin's text as it is typed and refuses a text past 40 characters", async () => {
    // Why this test matters: a pin's text is a short text's caption, which
    // the tour file caps at 40 characters. Placed longer, the pin would
    // make the Finish throw long after the creator left the spot, so the
    // counter shows the limit while typing and the Save refuses past it.
    const { store } = memoryStore();
    const { ctx, dom, setup } = wire(store, { placeable: true });
    setup.presentDraftForTour(TOUR);
    await settle();
    expect(dom.pinLabelCount.textContent).toBe("0 / 40");

    setup.adds.startText("pin");
    expect(dom.pinLabelCount.hidden, "shown with the field").toBe(false);
    dom.pinLabel.value = "x".repeat(41);
    dom.pinLabel.handlers.get("input")?.();
    expect(dom.pinLabelCount.textContent).toBe("41 / 40");
    expect(dom.pinLabelCount.attributes["data-over"]).toBe("");
    dom.pinSave.click();
    await settle();
    expect(ctx.placementNote).toBe("A short text takes at most 40 characters.");
    expect(ctx.tourDocument.entries(), "nothing placed").toEqual([]);
    expect(dom.pinLabel.value, "the text stays to be shortened").toBe(
      "x".repeat(41),
    );

    dom.pinLabel.value = "Gate";
    dom.pinSave.click();
    await settle();
    expect(ctx.tourDocument.entries()).toHaveLength(1);
    expect(dom.pinLabelCount.textContent, "counts the cleared field").toBe(
      "0 / 40",
    );
    expect(dom.pinLabelCount.attributes["data-over"]).toBeUndefined();
    expect(dom.pinLabelCount.hidden, "hidden with the field").toBe(true);
  });

  it("places a pin with its typed description, counted and capped at 160 characters", async () => {
    // Why this test matters: a pin is a short text, whose optional
    // description (at most 160 characters) the 3D editor's inspector
    // already types; the phone's pin entry took only the caption, so a
    // creator in the field could not say more than 40 characters. The
    // description is counted while typing, refused past its cap with the
    // caption kept, stored trimmed and in NFC, and cleared with the field.
    const { store } = memoryStore();
    const { ctx, dom, setup } = wire(store, { placeable: true });
    setup.presentDraftForTour(TOUR);
    await settle();
    expect(dom.pinDescriptionCount.textContent).toBe("0 / 160");

    setup.adds.startText("pin");
    expect(dom.pinDescription.hidden, "shown with the pin's text").toBe(false);
    expect(dom.pinDescriptionCount.hidden).toBe(false);
    dom.pinLabel.value = "Gate";
    dom.pinDescription.value = "y".repeat(161);
    dom.pinDescription.handlers.get("input")?.();
    expect(dom.pinDescriptionCount.textContent).toBe("161 / 160");
    expect(dom.pinDescriptionCount.attributes["data-over"]).toBe("");
    dom.pinSave.click();
    await settle();
    expect(ctx.placementNote).toBe(
      "A description takes at most 160 characters.",
    );
    expect(ctx.tourDocument.entries(), "nothing placed").toEqual([]);
    expect(dom.pinLabel.value, "the caption stays").toBe("Gate");

    dom.pinDescription.value = `  The old ${"e"}${String.fromCodePoint(0x301)}cole gate.  `;
    dom.pinSave.click();
    await settle();
    expect(ctx.tourDocument.entries()[0]?.object).toMatchObject({
      caption: "Gate",
      description: "The old \u00e9cole gate.",
    });
    expect(dom.pinDescription.value, "cleared with the field").toBe("");
    expect(dom.pinDescriptionCount.textContent).toBe("0 / 160");
    expect(dom.pinDescription.hidden, "hidden with the field").toBe(true);
    expect(dom.pinDescriptionCount.hidden).toBe(true);
  });

  it("places a pin without a description when none is typed, and a cancel clears one", async () => {
    // Why this test matters: the description is optional - a blank one
    // must not be stored as an empty string (the file's reader refuses a
    // blank optional text), and a cancelled entry must not leave its
    // description behind for the next pin.
    const { store } = memoryStore();
    const { ctx, dom, setup } = wire(store, { placeable: true });
    setup.presentDraftForTour(TOUR);
    await settle();
    setup.adds.startText("pin");
    dom.pinDescription.value = "Left over";
    dom.pinCancel.click();
    expect(dom.pinDescription.value).toBe("");
    expect(dom.pinDescription.hidden).toBe(true);

    setup.adds.startText("pin");
    dom.pinLabel.value = "Gate";
    dom.pinDescription.value = "   ";
    dom.pinSave.click();
    await settle();
    const placed = ctx.tourDocument.entries()[0]?.object;
    expect(placed).toMatchObject({ caption: "Gate" });
    expect(placed).not.toHaveProperty("description");
  });

  // Why (B2a review finding 6, design §3): the phone's pin field is a
  // text input, where text becomes NFC; a decomposed accent typed there
  // was stored as typed and counted twice toward the 40.
  it("places a pin with its text in NFC", async () => {
    const { store } = memoryStore();
    const { ctx, dom, setup } = wire(store, { placeable: true });
    setup.presentDraftForTour(TOUR);
    await settle();
    dom.pinLabel.value = `Caf${"e"}${String.fromCodePoint(0x301)}`;
    dom.pinSave.click();
    await settle();
    expect(ctx.tourDocument.entries()[0]?.object).toMatchObject({
      caption: "Caf\u00e9",
    });
  });

  it("tells the creator when the store refuses the write", async () => {
    // The failure half. A refused write is silent by design - the tap
    // already worked in memory and must not fail - so the ONLY signal a
    // creator gets that their walk is not being backed up is this note.
    // It too was uncovered: the whole `if (!ok)` branch could go.
    const { store } = memoryStore({}, { putFails: true });
    const { ctx, dom, setup } = wire(store, { placeable: true });
    setup.presentDraftForTour(TOUR);
    await settle();

    dom.pinLabel.value = "Gate";
    dom.pinSave.click();
    await settle();

    expect(
      ctx.tourDocument.entries().length,
      "the tap still places the pin",
    ).toBe(1);
    expect(
      ctx.placementNote,
      "and the creator is told the walk is not being saved",
    ).toContain("not saving a backup copy");
  });

  it("tells the creator when only the placement's own write is refused", async () => {
    // The test above also passes on the warning of the open's own refused
    // write. A phone that runs full mid-walk opened the tour well, and the
    // first word that the walk is not saved is the placement's.
    const { store, files } = memoryStore(
      {},
      { failKeys: (key) => key.startsWith(objectKey("")) },
    );
    const { ctx, dom, setup } = wire(store, { placeable: true });
    setup.presentDraftForTour(TOUR);
    await settle();
    expect(String(ctx.placementNote ?? "")).not.toContain("backup");

    dom.pinLabel.value = "Gate";
    dom.pinSave.click();
    await settle();

    expect(ctx.tourDocument.entries()).toHaveLength(1);
    expect([...files.keys()].some((k) => k.startsWith(objectKey("")))).toBe(
      false,
    );
    expect(ctx.placementNote).toContain('Pin "Gate" placed');
    expect(ctx.placementNote).toContain("not saving a backup copy");
  });

  // Why this test matters (code book plan M5d-2): the code in hand belongs
  // to the tour, and the close reaches the creator only through
  // `resetFinishStep` - this is what keeps one tour's code out of the next
  // tour's draft and zip (M5 review #9).
  it("empties the code in hand when the tour closes", () => {
    const { store } = memoryStore();
    const { setup } = wire(store, { placeable: true });
    expect(setup.codes.inHand()).not.toBeNull();
    setup.resetFinishStep();
    expect(setup.codes.inHand()).toBeNull();
    expect(setup.codes.measurement()).toBeNull();
  });

  it("cannot land in the namespace of a tour that has closed", async () => {
    // Why this test matters: closing a tour drops the store handle, and
    // that one line is the only thing standing between "the creator placed
    // a pin with no tour open" and that pin being written into the PREVIOUS
    // tour's folder - where the next open would offer it as that tour's
    // draft. It is the cross-tour shape that has already produced three
    // separate defects here, and the sweep found the line untested.
    const { store, files } = memoryStore();
    const { ctx, dom, setup } = wire(store, { placeable: true });
    setup.presentDraftForTour(TOUR);
    await settle();
    const before = files.size;

    // The tour closes. Everything about it is dropped, including the
    // handle its writes were going through.
    setup.resetFinishStep();
    // The close empties the hand too (the code belongs to the tour); a
    // code taken again keeps the placement gate open, which this test is
    // not about.
    setup.codes.setInHand({ id: "lvl", json: "{}" }, null);

    dom.pinLabel.value = "Gate";
    dom.pinSave.click();
    await settle();

    expect(
      ctx.tourDocument.entries().length,
      "the tap still places in memory",
    ).toBe(1);
    expect(
      files.size,
      "but nothing may be written to the closed tour's folder",
    ).toBe(before);
    // Deliberately NOT asserted: that the creator is warned. In this branch
    // `draftWrite` sets the note synchronously and the pin handler's
    // own "Pin placed" note overwrites it two lines later, so the warning
    // never reaches the screen - and the once-per-session flag is burnt on
    // the way past. It is not reachable in the app today (the same close
    // that drops the store also clears the measured level, and placement
    // needs one), which is why this test does not demand a fix; the
    // asserted half is the one that matters, and the rest is written up in
    // the sweep's findings.
  });
});

describe("a draft offered while the AR session runs", () => {
  it("says so inside the overlay, where the creator can read it", async () => {
    // Why this matters (milestone review #4): a scan opens the tour
    // mid-session, and the restore offer sits outside the AR overlay - the
    // creator would not see it and would place the same content again.
    const { store } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
      [objectKey("old-pin")]: recordText(pin("old-pin")),
    });
    const { ctx, dom, setup } = wire(store, { placeable: true });
    setup.presentDraftForTour(TOUR);
    await settle();
    expect(dom.draftOffer.hidden).toBe(false);
    expect(String(ctx.placementNote)).toMatch(/restore it after leaving AR/);
  });
});

describe("a creator's AR entry asks about the draft first", () => {
  function drafted() {
    return memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
      [objectKey("old-pin")]: recordText(pin("old-pin")),
    });
  }

  // Why this test matters: in AR the offer is out of sight, so an edit
  // made there would wait for an answer nobody can give, and Restore
  // would drop it. The start of AR asks first: while the draft is
  // undecided (here put off with "Not now") AR stays unstarted, the offer
  // shows again with a line saying why, and once Restore decided it AR
  // may start.
  it("keeps AR unstarted while the draft is undecided, and says why", async () => {
    const { ctx, dom, setup } = wire(drafted().store);
    setup.presentDraftForTour(TOUR);
    await settle();
    dom.draftDismiss.click();
    expect(dom.draftOffer.hidden).toBe(true);
    expect(setup.creatorDraftDecided()).toBe(false);
    expect(dom.draftOffer.hidden).toBe(false);
    expect(ctx.placementNote).toBe(DRAFT_DECIDE_BEFORE_AR);
    dom.draftRestore.click();
    expect(setup.creatorDraftDecided()).toBe(true);
  });

  /** A draft store open that waits until the test lets it go. */
  function gatedOpen() {
    let open: () => void = () => undefined;
    let fail: (e: Error) => void = () => undefined;
    const openGate = new Promise<void>((resolve, reject) => {
      open = resolve;
      fail = reject;
    });
    return { openGate, open, fail };
  }

  // Why this test matters: a draft still being read at the tap may turn
  // out to hold work, yet the start must not wait for it either - WebXR
  // starts only inside the tap's own user activation, and an await of an
  // unknown length spends it (a second tap meanwhile built a second
  // pipeline). So the tap says the read runs and starts nothing; the next
  // tap, once the read ended, decides on what it found.
  it("says the draft is being read and starts nothing until the read ends", async () => {
    const gate = gatedOpen();
    const { ctx, dom, setup } = wire(drafted().store, {
      openGate: gate.openGate,
    });
    setup.presentDraftForTour(TOUR);
    expect(setup.creatorDraftDecided(), "still reading").toBe(false);
    expect(ctx.placementNote).toBe(DRAFT_BEING_READ);
    gate.open();
    await settle();
    expect(dom.draftOffer.hidden, "the draft is offered").toBe(false);
    expect(setup.creatorDraftDecided()).toBe(false);
    expect(ctx.placementNote).toBe(DRAFT_DECIDE_BEFORE_AR);
  });

  // Why: with no draft the read's end lets AR start, and the note that
  // said it was reading goes with it - left standing it would claim a
  // read that is over.
  it("lets AR start once a read found no draft, and the reading note goes", async () => {
    const gate = gatedOpen();
    const { ctx, setup } = wire(memoryStore().store, {
      openGate: gate.openGate,
    });
    setup.presentDraftForTour(TOUR);
    expect(setup.creatorDraftDecided()).toBe(false);
    expect(ctx.placementNote).toBe(DRAFT_BEING_READ);
    gate.open();
    await settle();
    expect(ctx.placementNote).toBeNull();
    expect(setup.creatorDraftDecided()).toBe(true);
  });

  // Why: a read that throws offers nothing; its reading note must go too,
  // or it stands over a page that is no longer reading anything.
  it("clears the reading note when the read throws", async () => {
    const gate = gatedOpen();
    const { ctx, setup } = wire(memoryStore().store, {
      openGate: gate.openGate,
    });
    setup.presentDraftForTour(TOUR);
    expect(setup.creatorDraftDecided()).toBe(false);
    gate.fail(new Error("no private file system"));
    await settle();
    expect(ctx.placementNote).toBeNull();
    expect(setup.creatorDraftDecided()).toBe(true);
  });

  // Why: AR's readiness is the tour open NOW. A tour opened while the
  // first one's draft was read has its own read: the first one's end
  // neither clears the note nor lets AR start, and its draft is never
  // offered for the second tour.
  it("follows the tour opened during the read, not the one before it", async () => {
    const gate = gatedOpen();
    const empty = memoryStore().store;
    // The second tour's read outlasts the first one's: its store answers
    // only once the test lets it.
    const later = gatedOpen();
    const slow: DraftFileStore = {
      ...empty,
      getText: (key) => later.openGate.then(() => empty.getText(key)),
      keys: () => later.openGate.then(() => empty.keys()),
    };
    const { ctx, dom, setup } = wire(drafted().store, {
      openGate: gate.openGate,
      storeFor: (key) => (key.includes("other-tour") ? slow : drafted().store),
    });
    setup.presentDraftForTour(TOUR);
    expect(setup.creatorDraftDecided()).toBe(false);
    ctx.openGeneration += 1;
    setup.presentDraftForTour(OTHER_TOUR);
    gate.open();
    await settle();
    // The first tour's read ended; the open tour's still runs, and its
    // note stands.
    expect(ctx.placementNote).toBe(DRAFT_BEING_READ);
    expect(setup.creatorDraftDecided(), "the open tour still reads").toBe(
      false,
    );
    later.open();
    await settle();
    expect(
      dom.draftOfferText.textContent,
      "the first tour's draft is not offered",
    ).toBe("");
    expect(ctx.placementNote).toBeNull();
    expect(setup.creatorDraftDecided()).toBe(true);
  });

  // Why: a tour closed while its draft was read leaves no read running;
  // the note that said one ran goes when the read ends.
  it("clears the reading note when the tour closed during the read", async () => {
    const gate = gatedOpen();
    const { ctx, setup } = wire(drafted().store, { openGate: gate.openGate });
    setup.presentDraftForTour(TOUR);
    expect(setup.creatorDraftDecided()).toBe(false);
    expect(ctx.placementNote).toBe(DRAFT_BEING_READ);
    setup.resetFinishStep();
    gate.open();
    await settle();
    expect(ctx.placementNote).toBeNull();
    expect(setup.creatorDraftDecided()).toBe(true);
  });

  // Why: with no draft to decide the start goes on at once.
  it("lets AR start with no draft", async () => {
    const { setup } = wire(memoryStore().store);
    setup.presentDraftForTour(TOUR);
    await settle();
    expect(setup.creatorDraftDecided()).toBe(true);
  });
});

describe("work made before the tour's draft opened reaches it", () => {
  // Why these tests matter (TourViewer scan-to-open plan §9 #5): a creator
  // can measure and place before any tour is open - scan-to-open makes
  // that the normal order - and between an open and its manifest settling
  // there is no draft store yet either. Such a placement used to say "not
  // saving a backup copy" (spending the one warning a real storage failure
  // needs) and was never written, so a crash lost it even on a phone that
  // saves drafts.
  it("does not spend the backup warning on a placement with no tour yet", async () => {
    // The warning is said ONCE per page. Spent on "no tour yet" - which is
    // not a storage failure - it was gone when the tour opened on a phone
    // that really cannot save (the first open yields no store here).
    const { store } = memoryStore();
    const { ctx, dom, setup } = wire(store, {
      placeable: true,
      firstOpenFails: true,
    });
    dom.pinLabel.value = "Gate";
    dom.pinSave.click();
    await settle();
    expect(ctx.tourDocument.entries()).toHaveLength(1);
    ctx.placementNote = null; // the creator's next tap

    setup.presentDraftForTour(TOUR);
    await settle();
    expect(String(ctx.placementNote)).toContain("not saving a backup");
  });

  // Why this test matters: this warning is what makes a creator download
  // before closing the page, and it is said once. The message about content
  // that cannot be drawn stands for the rest of the session, so it goes after
  // the note: ahead of it, it would fill the two lines the AR line is clamped
  // to and hide the warning.
  it("keeps the backup warning on the line, ahead of the message that the content cannot be drawn", async () => {
    const { ctx, dom, setup } = wire(memoryStore().store, {
      placeable: true,
      firstOpenFails: true,
    });
    setup.presentDraftForTour(TOUR);
    await settle();
    const line = (): string => {
      setup.renderAuthorReadout();
      return dom.status.textContent;
    };
    expect(line()).toContain("not saving a backup copy");
    expect(line()).not.toContain("cannot be drawn");

    ctx.contentNotDrawn = true;
    expect(line()).toMatch(/not saving a backup copy.* · .*cannot be drawn/);

    // The next tap takes the note only: the content is still missing.
    ctx.placementNote = null;
    expect(line()).toContain("cannot be drawn");

    ctx.contentNotDrawn = false;
    expect(line()).not.toContain("cannot be drawn");
  });

  it("asks before leaving while no tour holds the placed work, and stops asking once its draft opens", async () => {
    // Why: with no tour session a placement lives only in memory. Placing
    // is locked then (`creator-placement.ts`), so this is the state a
    // tour's session leaves while its work is still in the document (a
    // teardown in flight). A reload, a closed tab or an AR crash there
    // lost it with no question asked, because the guard read "the draft
    // persists" before any draft existed.
    const { store } = memoryStore();
    expect(
      wire(store).setup.leaveNeedsConfirm(),
      "nothing measured or placed: nothing to lose",
    ).toBe(false);
    const { ctx, dom, setup } = wire(store, { placeable: true });
    dom.pinLabel.value = "Gate";
    dom.pinSave.click();
    await settle();
    ctx.session = null;
    setup.renderAuthorReadout();
    expect(setup.leaveNeedsConfirm()).toBe(true);
    expect(setup.leaveQuestion()).toContain("holds no backup copy");
    // The live readout LEADS with a short form of why Done cannot save it:
    // in AR the line is clamped to two lines (about 52 characters on a
    // 360 px phone), so a sentence at its end, or a long one at its start,
    // hides everything else. The placement's note follows it, and the full
    // sentence - where to open the tour - ends the line. With no tour
    // open the locked-placing hint (`NO_TOUR_PLACING_LOCKED`) follows the lead.
    expect(dom.status.textContent).toMatch(
      /^No tour open - nothing placed here is kept. · Point at your hung code: it opens your tour. [^·]+ · Pin "Gate" placed/,
    );
    expect(
      dom.status.textContent.endsWith(
        ` · Your tour is not open on this phone yet, so nothing here is kept - open it in step 2, or point at your printed code.`,
      ),
    ).toBe(true);

    // The tour opens as the page opens it: its session first, its draft
    // only once the manifest settled. In between nothing writes the
    // placement yet, so leaving still asks.
    ctx.session = {
      entries: [],
      loadEntryText: () => Promise.resolve(""),
      archive: { size: 1 },
    } as never;
    tourManifestIs(ctx, "pending");
    expect(
      setup.leaveNeedsConfirm(),
      "a tour whose manifest is still loading backs nothing up yet",
    ).toBe(true);
    tourManifestIs(ctx, "settled");
    setup.presentDraftForTour(TOUR);
    await settle();
    expect(
      setup.leaveNeedsConfirm(),
      "with the manifest settled and the draft open, leaving does not ask",
    ).toBe(false);
    // The tour's session gone (a teardown) while its draft still says it
    // persists: with no tour open nothing backs the work up, whatever the
    // draft reported, so leaving asks again, without promising a copy.
    ctx.session = null;
    expect(setup.leaveNeedsConfirm(), "no tour open: nothing backs it up").toBe(
      true,
    );
    expect(setup.leaveQuestion()).toContain("holds no backup copy");
  });

  // Why this test matters: an edit that waits for the draft question is
  // held in memory only - neither the draft nor a tour file has it - so a
  // reload or a closed tab must ask first, as it does for any work no
  // backup holds.
  it("asks before leaving while an edit waits for the draft question", async () => {
    const { ctx, setup } = wire(memoryStore().store, { placeable: true });
    tourManifestIs(ctx, "settled");
    setup.presentDraftForTour(TOUR);
    await settle();
    expect(setup.leaveNeedsConfirm(), "nothing waits").toBe(false);
    ctx.store.draftGate.hold(() => undefined);
    expect(setup.renameTour("Castle walk")).toBeNull();
    expect(ctx.store.draftGate.waiting()).toBe(true);
    expect(setup.leaveNeedsConfirm()).toBe(true);
    expect(setup.leaveQuestion()).toMatch(/waits for your answer/);
    ctx.store.draftGate.release();
    await settle();
    expect(setup.leaveNeedsConfirm(), "landed, in the draft").toBe(false);
  });

  // Why this test matters: a change is backed up once its file is written,
  // not once the write was asked for. A photo's bytes take a while, and a
  // write that never ends holds back everything behind it; closing the tab
  // then lost the work with no question asked.
  it("asks before leaving while a change is still being written", async () => {
    let holding = false;
    const { store, releaseHeldKeys } = memoryStore(
      {},
      { holdKeys: () => holding },
    );
    const { ctx, setup } = wire(store, { placeable: true });
    tourManifestIs(ctx, "settled");
    setup.presentDraftForTour(TOUR);
    await settle();
    holding = true;
    expect(setup.renameTour("Castle walk")).toBeNull();
    expect(setup.leaveNeedsConfirm(), "just made").toBe(true);
    await settle();
    expect(setup.leaveNeedsConfirm(), "still being written").toBe(true);
    holding = false;
    releaseHeldKeys();
    await settle();
    expect(setup.leaveNeedsConfirm(), "written").toBe(false);
  });

  it("keeps asking before leaving while the settled tour's draft is still opening", async () => {
    // Why: the manifest settles before the draft's store has opened and
    // taken the work made earlier (the open path presents the draft only
    // once the manifest settled, and the store opens asynchronously). In
    // that gap nothing is stored yet, so a leave without a question lost
    // the placement while the guard said the phone keeps it.
    const { store } = memoryStore();
    let release = (): void => undefined;
    const openGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { ctx, dom, setup } = wire(store, { placeable: true, openGate });
    dom.pinLabel.value = "Gate";
    dom.pinSave.click();
    await settle();
    ctx.session = {
      entries: [],
      loadEntryText: () => Promise.resolve(""),
      archive: { size: 1 },
    } as never;
    tourManifestIs(ctx, "settled");
    setup.presentDraftForTour(TOUR);
    await settle();
    expect(
      setup.leaveNeedsConfirm(),
      "the manifest settled but the draft store has not opened",
    ).toBe(true);
    expect(setup.leaveQuestion()).toContain("holds no backup copy");
    release();
    await settle();
    expect(
      setup.leaveNeedsConfirm(),
      "the draft opened and took the placement",
    ).toBe(false);
  });

  it("keeps asking when the tour is torn down while its draft is still opening", async () => {
    // Why: a tour removed by a late integrity failure is torn down inside
    // the same open, so the open generation does not move. The draft's
    // continuation, held in its store open meanwhile, used to finish after
    // the teardown, attach the closed tour's store and report the work as
    // backed up with no tour open: a reload then lost the placement
    // without a question.
    const { store, putKeys } = memoryStore();
    let release = (): void => undefined;
    const openGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { ctx, dom, setup } = wire(store, { placeable: true, openGate });
    dom.pinLabel.value = "Gate";
    dom.pinSave.click();
    await settle();
    ctx.session = {
      entries: [],
      loadEntryText: () => Promise.resolve(""),
      archive: { size: 1 },
    } as never;
    tourManifestIs(ctx, "settled");
    setup.presentDraftForTour(TOUR);
    await settle();
    const generation = ctx.openGeneration;
    // The teardown as the integrity failure runs it: the session goes,
    // the finish step resets, the generation stays.
    ctx.session = null;
    setup.resetFinishStep();
    expect(ctx.openGeneration).toBe(generation);
    const writesBefore = putKeys.length;
    release();
    await settle();
    expect(
      setup.leaveNeedsConfirm(),
      "no tour is open, so nothing backs the placement up",
    ).toBe(true);
    expect(setup.leaveQuestion()).toContain("holds no backup copy");
    expect(putKeys.length, "nothing is written for the closed tour").toBe(
      writesBefore,
    );
  });

  it("leads the clamped AR line with a short lead while the tour.json loads or is broken, and only there", async () => {
    // Why: no draft opens before the manifest settles, so the work is kept
    // nowhere - and the full hint ends the line, past the two-line clamp.
    // Opened to its full length (a tap) the line already ends with the
    // full hint, so the lead would say the same fact twice.
    const { store } = memoryStore();
    const { ctx, dom, setup } = wire(store, { placeable: true });
    dom.pinLabel.value = "Gate";
    dom.pinSave.click();
    await settle();
    ctx.session = {
      entries: [],
      loadEntryText: () => Promise.resolve(""),
      archive: { size: 1 },
    } as never;
    for (const [status, lead] of [
      ["pending", finishBlockedLead("manifest-pending")],
      ["broken", finishBlockedLead("manifest-broken")],
    ] as const) {
      tourManifestIs(ctx, status);
      setup.renderAuthorReadout();
      expect(dom.status.dataset["clamped"]).toBe("true");
      expect(dom.status.textContent.startsWith(`${lead} · `)).toBe(true);
      dom.status.handlers.get("click")?.();
      expect(dom.status.dataset["clamped"]).toBe("false");
      expect(dom.status.textContent).not.toContain(lead);
      dom.status.handlers.get("click")?.();
    }
  });

  it("still says on the page after AR ends that nothing placed is kept", async () => {
    // Why: after AR the page shows only the placement note, and Finish is
    // hidden with no tour open - the placed work was lost on a reload with
    // nothing on the page saying it is not kept. The page is never clamped,
    // so the full hint says it alone (the short lead would repeat it).
    const { store } = memoryStore();
    const arStatus = { value: "running" };
    const { ctx, dom, setup } = wire(store, { placeable: true, arStatus });
    dom.pinLabel.value = "Gate";
    dom.pinSave.click();
    await settle();
    // Placing needs a tour session; it goes while the work is still held.
    ctx.session = null;
    arStatus.value = "idle";
    ctx.placementNote = null;
    setup.renderAuthorReadout();
    expect(dom.status.textContent).toBe(
      "Your tour is not open on this phone yet, so nothing here is kept - open it in step 2, or point at your printed code.",
    );
    ctx.placementNote = "Pin placed.";
    setup.renderAuthorReadout();
    expect(dom.status.textContent).toBe(
      "Pin placed. · Your tour is not open on this phone yet, so nothing here is kept - open it in step 2, or point at your printed code.",
    );
    // An empty note is no part of the line either.
    ctx.placementNote = "";
    setup.renderAuthorReadout();
    expect(dom.status.textContent).toBe(
      "Your tour is not open on this phone yet, so nothing here is kept - open it in step 2, or point at your printed code.",
    );
  });

  it("locks placing when the open tour's tour.json did not read, and asks before leaving with work held", async () => {
    // Why: a broken manifest never opens the tour document nor presents a
    // draft, and its finish refuses, so a placement made in that tour could
    // never be kept: placing stays locked. The leave guard does not lean
    // on that lock - work held when the manifest reads broken is still
    // not counted as kept.
    const { store } = memoryStore();
    const { ctx, dom, setup } = wire(store, { placeable: true });
    ctx.session = {
      entries: [],
      loadEntryText: () => Promise.resolve(""),
      archive: { size: 1 },
    } as never;
    tourManifestIs(ctx, "broken");
    setup.renderAuthorReadout();
    dom.pinLabel.value = "Gate";
    dom.pinSave.click();
    await settle();
    expect(ctx.tourDocument.entries(), "nothing placed").toEqual([]);
    expect(dom.addButton.disabled).toBe(true);

    tourManifestIs(ctx, "settled");
    dom.pinLabel.value = "Gate";
    dom.pinSave.click();
    await settle();
    expect(ctx.tourDocument.entries()).toHaveLength(1);
    tourManifestIs(ctx, "broken");
    expect(setup.leaveNeedsConfirm()).toBe(true);
  });

  it("asks before leaving when the open tour's draft could not open a store", async () => {
    // Why: pins the draft's own half of the guard input - with a tour open
    // and its manifest settled, only the failed backup says the work is not
    // kept.
    const { store } = memoryStore();
    const { ctx, dom, setup } = wire(store, {
      placeable: true,
      firstOpenFails: true,
    });
    ctx.session = {
      entries: [],
      loadEntryText: () => Promise.resolve(""),
      archive: { size: 1 },
    } as never;
    tourManifestIs(ctx, "settled");
    setup.presentDraftForTour(TOUR);
    await settle();
    dom.pinLabel.value = "Gate";
    dom.pinSave.click();
    await settle();
    expect(ctx.tourDocument.entries()).toHaveLength(1);
    expect(setup.leaveNeedsConfirm()).toBe(true);
  });

  // Why: placing waits for the tour's settle, which presents the draft in
  // the same step (`archive-open.ts`); a pin placed while the draft is
  // still being read waits for the read and is written into it.
  it("writes a placement made while the draft is read into it", async () => {
    const { store, files } = memoryStore();
    const { ctx, dom, setup } = wire(store, { placeable: true });
    setup.presentDraftForTour(TOUR);
    dom.pinLabel.value = "Gate";
    dom.pinSave.click();
    await settle();
    const id = String(ctx.tourDocument.entries()[0]?.object.id);
    expect(files.has(objectKey(id))).toBe(true);
  });

  /** A placeable wiring with a scene, in an author visit, its draft
   *  read let go only when the test says. */
  function previewed(store: DraftFileStore) {
    let open: () => void = () => undefined;
    let fail: (e: Error) => void = () => undefined;
    const openGate = new Promise<void>((resolve, reject) => {
      open = resolve;
      fail = reject;
    });
    const wired = wire(store, {
      placeable: true,
      openGate,
      scene: new Group(),
    });
    wired.setup.beginAuthorVisit();
    return { ...wired, open, fail };
  }

  /** A pin placed while the draft is read: it waits for the read. */
  async function pinWhileRead(w: ReturnType<typeof previewed>) {
    w.setup.presentDraftForTour(TOUR);
    w.dom.pinLabel.value = "Gate";
    w.dom.pinSave.click();
    await settle();
    expect(w.ctx.tourDocument.entries(), "the pin waits").toHaveLength(0);
  }

  // Why the next three matter: a pin placed while the draft is read waits
  // for the answer, so its own placement drew no preview. Each way the
  // wait ends lands it, and every one must draw it and the readout: a
  // landed pin with no preview reads as a lost tap, and the creator places
  // it again - a duplicate at the same spot in the published tour.
  it("draws a pin that waited once the read found no draft", async () => {
    const w = previewed(memoryStore().store);
    await pinWhileRead(w);
    w.open();
    await settle();
    const id = String(w.ctx.tourDocument.entries()[0]?.object.id);
    expect(w.ctx.placedPreviews.has(id)).toBe(true);
  });

  it("draws a pin that waited once the read threw", async () => {
    const w = previewed(memoryStore().store);
    await pinWhileRead(w);
    w.fail(new Error("no private file system"));
    await settle();
    const id = String(w.ctx.tourDocument.entries()[0]?.object.id);
    expect(w.ctx.placedPreviews.has(id)).toBe(true);
  });

  it("draws a pin that waited once Delete it decided the draft", async () => {
    const w = previewed(
      memoryStore({
        [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
        [objectKey("old-pin")]: recordText(pin("old-pin")),
      }).store,
    );
    await pinWhileRead(w);
    w.open();
    await settle();
    expect(w.dom.draftOffer.hidden, "the draft is offered").toBe(false);
    w.dom.draftDiscard.click();
    await settle();
    const id = String(w.ctx.tourDocument.entries()[0]?.object.id);
    expect(id).not.toBe("old-pin");
    expect(w.ctx.placedPreviews.has(id)).toBe(true);
  });

  it("records a level measured before the open, even beside an older draft", async () => {
    // The offer branch wrote no meta: an older draft waiting to be restored
    // left this session's measurement only in memory.
    const { store, codesPuts } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16 }),
      [objectKey("old-pin")]: recordText(pin("old-pin")),
    });
    const { dom, setup } = wire(store, { placeable: true });
    setup.codes.setInHand({ id: "fresh", json: "{}" }, null);
    setup.presentDraftForTour(TOUR);
    await settle();
    expect(dom.draftOffer.hidden, "the older draft is offered").toBe(false);
    const last = JSON.parse(String(codesPuts.at(-1))) as {
      level: { id: string } | null;
    };
    expect(last.level?.id).toBe("fresh");
  });

  // Why: Restore keeps a code measured live (it is newer than the draft's),
  // but its note said the draft's measured position came back - a claim
  // about a code the creator did not get back.
  it("Restore beside a code measured here does not claim the draft's position came back", async () => {
    const { store } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16 }),
      [CODES_KEY]: JSON.stringify({ level: { id: "old", json: "{}" } }),
    });
    const { ctx, dom, setup } = wire(store);
    setup.codes.setInHand({ id: "fresh", json: "{}" }, null);
    setup.presentDraftForTour(TOUR);
    await settle();
    expect(dom.draftOffer.hidden, "the draft's code is offered").toBe(false);
    dom.draftRestore.click();
    expect(setup.codes.inHand()?.id, "the live code stays").toBe("fresh");
    expect(ctx.placementNote).not.toContain("measured position");
  });

  // Why: the visit log adds only visits it does not hold, but the note
  // counted every visit the draft offered - so a draft offered again after
  // its visits were already brought back said they "came back" a second
  // time. The note counts what joined the log.
  it("Restore counts only the visits that joined the log, never one it already held", async () => {
    const visit = (visitId: string): VisitLogEntry => ({
      visitId,
      atMs: 5,
      gpsAccuracyM: 4,
      baselineM: 30,
      gps: [{ lat: 47.5, lng: 8.7, accuracy: 4 }],
      fused: [{ lat: 47.5001, lng: 8.7 }],
      codes: [],
    });
    const { store, files } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
      [visitKey("page1-0")]: serializeVisitLogEntry(visit("page1-0")),
    });
    const { ctx, dom, setup } = wire(store);
    setup.presentDraftForTour(TOUR);
    await settle();
    expect(dom.draftOffer.hidden, "the visit is offered").toBe(false);
    dom.draftRestore.click();
    expect(ctx.placementNote).toMatch(/^1 AR visit restored/);
    await settle();
    // A second visit reaches the draft; the offer comes again, the first
    // visit already in the log.
    files.set(visitKey("page2-0"), serializeVisitLogEntry(visit("page2-0")));
    dom.draftOffer.hidden = true;
    setup.presentDraftForTour(TOUR);
    await settle();
    expect(dom.draftOffer.hidden, "offered again").toBe(false);
    dom.draftRestore.click();
    expect(ctx.placementNote).toMatch(/^1 AR visit restored/);
  });

  // Why: the live ids that keep a sweep off this page's visits were also
  // the filter of what Restore puts back, so a draft OBJECT whose id
  // equals a visit id in the log was skipped as "live work". Visit ids and
  // object ids are apart: Restore filters by live object work only.
  it("Restore puts back a draft object whose id equals a visit id in the log", async () => {
    const SHARED = "page1-0";
    const { store, files } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
      [visitKey(SHARED)]: serializeVisitLogEntry({
        visitId: SHARED,
        atMs: 5,
        gpsAccuracyM: 4,
        baselineM: 30,
        gps: [{ lat: 47.5, lng: 8.7, accuracy: 4 }],
        fused: [{ lat: 47.5001, lng: 8.7 }],
        codes: [],
      }),
    });
    const { ctx, dom, setup } = wire(store);
    setup.presentDraftForTour(TOUR);
    await settle();
    dom.draftRestore.click();
    await settle();
    // The visit is in the log now; an object of the same id reaches the
    // draft and is offered.
    files.set(objectKey(SHARED), recordText(pin(SHARED)));
    dom.draftOffer.hidden = true;
    setup.presentDraftForTour(TOUR);
    await settle();
    expect(dom.draftOffer.hidden, "the object is offered").toBe(false);
    dom.draftRestore.click();
    expect(
      ctx.tourDocument.entries().map((e) => e.object.id),
      "the object came back",
    ).toContain(SHARED);
  });
});

describe("a closed tour's replace steps", () => {
  it("go back to the generic text, so the next tour's host decides", () => {
    // Why this matters (Drive replace plan §5 #13): the Drive steps belong
    // to the Drive tour they were written for; after a switch to a Dropbox
    // tour they would tell its creator to use drive.google.com.
    const { store } = memoryStore();
    const { dom, setup } = wire(store);
    dom.replaceHelpDrive.hidden = false;
    dom.replaceHelpGeneric.hidden = true;
    setup.resetFinishStep();
    expect(dom.replaceHelpDrive.hidden).toBe(true);
    expect(dom.replaceHelpGeneric.hidden).toBe(false);
  });
});

describe("the troubleshooting recording's log of a placement", () => {
  it("records a placed pin with the reticle in odometry, the alignment and the matrix it was read through", async () => {
    // Why this test matters (authoring recording plan 2026-09-28-0953, M1a):
    // the pin's record carries only geo, so a recording that logged just
    // the record could never say WHY a note landed where it did - the
    // drift hypotheses (plan §2.1) are told apart by the reticle's
    // odometry position and the two matrices, target and rendered.
    const { store } = memoryStore();
    const { dom, dispatched } = wire(store, { placeable: true });

    dom.pinLabel.value = "Gate";
    dom.pinSave.click();
    await settle();

    const logged = dispatched.filter(
      (a) => (a as { type: string }).type === "tourAuthoring/objectPlaced",
    ) as {
      payload: {
        object: TourObject;
        reticleOdomNue: number[];
        alignmentMatrix: unknown;
        arWorldGroupMatrix: number[];
        cameraOdomPose: unknown;
        arVisitIndex: number;
        codeSizeM: number;
      };
    }[];
    expect(logged).toHaveLength(1);
    const payload = logged[0]!.payload;
    expect(payload.object.kind).toBe("shortText");
    // The fake reticle sits at world (1, 0, -2); the group is shifted 1 m.
    expect(payload.reticleOdomNue).toEqual([0, 0, -2]);
    expect(payload.arWorldGroupMatrix[12]).toBe(1);
    expect(payload.alignmentMatrix).not.toBeNull();
    expect(payload.cameraOdomPose).toBeNull();
    expect(payload.arVisitIndex).toBe(0);
    // The anchor code's printed size (M1a review finding 8): a code's
    // solved pose scales with it, so a placement read against a code
    // cannot be re-derived without it.
    expect(payload.codeSizeM).toBe(AUTHOR_DEFAULT_SIZE_M);
    // JSON-safe: it is written to a file as it is.
    expect(JSON.parse(JSON.stringify(payload))).toEqual(payload);
  });

  it("with the world group yawed 90 degrees, records the reticle in the group's frame, not the world's", async () => {
    // Why this test matters (M1a review finding 6): the test above uses a
    // translation only, and the e2e fake's `worldToLocal` is the identity,
    // so a rotated frame was never exercised - and a 90-degree frame mix-up
    // is a class of bug this code base has had. With the group turned
    // +90 degrees about up and shifted 1 m east, the reticle at world
    // (1, 0, -2) is group-local (2, 0, 0): the world position would read
    // (1, 0, -2), and the opposite rotation (-2, 0, 0).
    const { store } = memoryStore();
    const { dom, dispatched } = wire(store, {
      placeable: true,
      worldGroupYawDeg: 90,
    });

    dom.pinLabel.value = "Gate";
    dom.pinSave.click();
    await settle();

    const logged = dispatched.filter(
      (a) => (a as { type: string }).type === "tourAuthoring/objectPlaced",
    ) as {
      payload: { reticleOdomNue: number[]; arWorldGroupMatrix: number[] };
    }[];
    expect(logged).toHaveLength(1);
    const { reticleOdomNue, arWorldGroupMatrix } = logged[0]!.payload;
    const [x, y, z] = reticleOdomNue;
    expect(x).toBeCloseTo(2, 9);
    expect(y).toBeCloseTo(0, 9);
    expect(z).toBeCloseTo(0, 9);
    // The two logged fields agree: the logged matrix takes the logged
    // local position back onto the reticle, so a replay can rebuild either
    // from the other.
    const world = new Vector3(x, y, z).applyMatrix4(
      new Matrix4().fromArray(arWorldGroupMatrix),
    );
    expect(world.x).toBeCloseTo(1, 9);
    expect(world.y).toBeCloseTo(0, 9);
    expect(world.z).toBeCloseTo(-2, 9);
  });
});

describe("a draft holding edits and deletions (authoring plan 2026-09-28-0953 §3.4, M4)", () => {
  // Why these tests matter: before M4 the draft compared IDS with the
  // hosted zip, so an edit of a hosted object (same id, new content) was
  // "already in the zip": never offered, and deleted as spent - the edit
  // lost across a crash with nothing on screen saying so. A deletion had
  // no representation at all, so a crash brought the object back.
  const HOSTED = pin("hosted");
  const EDITED: TourObject = { ...pin("hosted"), caption: "the new text" };
  /** `object` as the document holds it: in the station it stands in
   *  (every object names its station). */
  const inItsStation = (object: TourObject): TourObject => ({
    ...object,
    station: stationIdOf("hosted"),
  });

  it("offers an edit of a hosted object as a change, and restores it in place of the hosted one", async () => {
    const { store, files } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
      [objectKey("hosted")]: recordText(EDITED),
    });
    const { ctx, dom, setup } = wire(store);
    ctx.tourDocument.open(tourOf([HOSTED]));
    dom.draftOffer.hidden = true;
    setup.presentDraftForTour(TOUR);
    await settle();

    expect(dom.draftOffer.hidden, "an edit is unsaved work").toBe(false);
    expect(dom.draftOfferText.textContent).toContain("1 change");
    expect(files.has(objectKey("hosted")), "and it is not swept").toBe(true);
    dom.draftRestore.click();
    expect(ctx.tourDocument.entries().map((p) => p.object)).toEqual([
      inItsStation(EDITED),
    ]);
  });

  it("offers a deletion the hosted zip has not seen, and restores it as a tombstone", async () => {
    const { store } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
      [deletedKey("hosted")]: "1",
    });
    const { ctx, dom, setup } = wire(store);
    ctx.tourDocument.open(tourOf([HOSTED]));
    dom.draftOffer.hidden = true;
    setup.presentDraftForTour(TOUR);
    await settle();

    expect(dom.draftOfferText.textContent).toContain("1 deletion");
    dom.draftRestore.click();
    expect(ctx.tourDocument.deleted()).toEqual(["hosted"]);
    expect(ctx.tourDocument.entries()).toEqual([]);
    expect(ctx.placementNote).toContain("1 deletion restored");
  });

  // Why the next three matter (the r880 fix re-review, P1): the offer stays
  // on screen through a Finish, and a Finish's write takes the live edits
  // and deletions off the document's lists. The draft judged "live work"
  // by those lists alone, so Restore after a Finish brought back an older
  // version of a note the creator had changed or deleted here, and "Delete
  // it" rejected the live record of a changed one.
  const LIVE: TourObject = { ...pin("hosted"), caption: "typed here" };

  /** The tour's draft offered, an edit of the hosted note on disk. */
  async function offeredEdit() {
    const disk = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
      [objectKey("hosted")]: recordText(EDITED),
    });
    const page = wire(disk.store);
    page.ctx.tourDocument.open(tourOf([HOSTED]));
    page.dom.draftOffer.hidden = true;
    page.setup.presentDraftForTour(TOUR);
    await settle();
    expect(page.dom.draftOffer.hidden, "the draft is offered").toBe(false);
    return { ...disk, ...page };
  }

  /** A Finish's write landing in the document, as `creator-finish.ts`
   *  lands it: what it wrote leaves the lists. */
  function finishLanded(ctx: ReturnType<typeof wire>["ctx"]): void {
    const doc = ctx.tourDocument;
    const now = doc.state();
    landWrite(ctx.store, doc, {
      written: manifestToWrite(now)!,
      appliedDeletions: [...now.deleted],
      stationsAtStart: now.stations,
    });
  }

  // Why: a delete made over the undecided draft waits, and Restore drops
  // the delete, made before the draft came back, and says so; made again
  // and written by a Finish, it stays deleted.
  it("Restore drops a delete that waited; made again and finished, it stays deleted", async () => {
    const { ctx, dom } = await offeredEdit();
    ctx.tourDocument.remove("hosted", "the live delete");
    await settle();
    dom.draftRestore.click();
    expect(ctx.placementNote).toContain(DRAFT_EDIT_MAKE_AGAIN);
    expect(
      ctx.tourDocument.objects().map((o) => o.object.id),
      "the waiting delete was dropped",
    ).toContain("hosted");
    ctx.tourDocument.remove("hosted", "the live delete");
    await settle();
    finishLanded(ctx);
    expect(ctx.tourDocument.deleted(), "the Finish wrote it").toEqual([]);
    expect(
      ctx.tourDocument.objects().map((o) => o.object.id),
      "the delete is live work, newer than the draft",
    ).not.toContain("hosted");
  });

  // Why: the same for an edit: dropped at Restore with the note, made
  // again and written by a Finish, it stays as changed here.
  it("Restore drops an edit that waited; made again and finished, it stays as changed", async () => {
    const { ctx, dom } = await offeredEdit();
    ctx.tourDocument.edit(LIVE, "the live edit");
    await settle();
    dom.draftRestore.click();
    expect(ctx.placementNote).toContain(DRAFT_EDIT_MAKE_AGAIN);
    expect(
      ctx.tourDocument.objects().find((o) => o.object.id === "hosted")?.object,
      "the draft's value is back",
    ).not.toMatchObject({ caption: LIVE.caption });
    ctx.tourDocument.edit(LIVE, "the live edit");
    await settle();
    finishLanded(ctx);
    expect(ctx.tourDocument.entries(), "the Finish wrote it").toEqual([]);
    // (As written: the stored copy names its station.)
    expect(
      ctx.tourDocument.objects().find((o) => o.object.id === "hosted")?.object,
    ).toMatchObject({ caption: LIVE.caption });
  });

  // Why: an edit made while the offer stands waits for the answer, so
  // Restore puts the whole draft back and its note counts all of it. The
  // edit that waited was built before the draft came back: replayed, it
  // would write its old values over the draft's, so it is dropped, the
  // note says to make it again, and made again it lands.
  it("Restore's note counts the whole draft, and drops the edit that waited, saying so", async () => {
    const OTHER_PIN = pin("other");
    const disk = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
      [objectKey("hosted")]: recordText(EDITED),
      [deletedKey("other")]: "1",
    });
    const page = wire(disk.store);
    page.ctx.tourDocument.open(tourOf([HOSTED, OTHER_PIN]));
    page.dom.draftOffer.hidden = true;
    page.setup.presentDraftForTour(TOUR);
    await settle();
    expect(page.dom.draftOfferText.textContent).toContain("1 change");
    expect(page.dom.draftOfferText.textContent).toContain("1 deletion");
    page.ctx.tourDocument.edit(LIVE, "the live edit");
    await settle();
    expect(page.dom.draftOfferText.textContent).toContain(DRAFT_EDIT_WAITS);
    expect(
      page.ctx.tourDocument.entries().map((p) => p.object),
      "the edit waits",
    ).not.toContainEqual(inItsStation(LIVE));

    page.dom.draftRestore.click();
    expect(page.ctx.placementNote).toContain("1 change");
    expect(page.ctx.placementNote).toContain("1 deletion restored");
    expect(page.ctx.placementNote).toContain(DRAFT_EDIT_MAKE_AGAIN);
    expect(
      page.ctx.tourDocument.entries().map((p) => p.object),
      "the waiting edit is dropped",
    ).not.toContainEqual(inItsStation(LIVE));
    page.ctx.tourDocument.edit(LIVE, "the live edit");
    expect(page.ctx.tourDocument.entries().map((p) => p.object)).toContainEqual(
      inItsStation(LIVE),
    );

    // No code was measured: none is claimed.
    const all = await offeredEdit();
    all.dom.draftRestore.click();
    expect(all.ctx.placementNote).not.toContain("measured position");
  });

  it("Delete it after a Finish keeps the record of a note changed here", async () => {
    const { ctx, dom, files } = await offeredEdit();
    ctx.tourDocument.edit(LIVE, "the live edit");
    await settle();
    finishLanded(ctx);

    dom.draftDiscard.click();
    await settle();
    expect(parseDraftObject(String(files.get(objectKey("hosted"))))).toEqual(
      inItsStation(LIVE),
    );
    expect(rejectedOf(files.get(META_KEY) as string)).not.toContain("hosted");
  });

  // Why: a live edit's record does not outrank a tombstone an older draft
  // left for the same id (`readDraft` lets the tombstone win). An edit
  // made over the offered deletion waits for the answer; after "Delete it"
  // it lands and its record is the id's, so a reload offers the change it
  // is, never a delete.
  it("a note edited here over an offered deletion is not offered as deleted again", async () => {
    const disk = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
      [deletedKey("hosted")]: "1",
    });
    const page = wire(disk.store);
    page.ctx.tourDocument.open(tourOf([HOSTED]));
    page.dom.draftOffer.hidden = true;
    page.setup.presentDraftForTour(TOUR);
    await settle();
    expect(page.dom.draftOfferText.textContent).toContain("1 deletion");
    page.ctx.tourDocument.edit(LIVE, "the live edit");
    await settle();
    expect(
      disk.files.has(deletedKey("hosted")),
      "the edit waits: the offered deletion is untouched",
    ).toBe(true);
    page.dom.draftDiscard.click();
    await settle();
    expect(disk.files.has(deletedKey("hosted"))).toBe(false);
    expect(
      parseDraftObject(String(disk.files.get(objectKey("hosted")))),
    ).toEqual(inItsStation(LIVE));

    // The reload: the edit is offered as the change it is, never a delete.
    const again = wire(disk.store);
    again.ctx.tourDocument.open(tourOf([HOSTED]));
    again.dom.draftOffer.hidden = true;
    again.setup.presentDraftForTour(TOUR);
    await settle();
    expect(again.dom.draftOfferText.textContent).not.toContain("deletion");
  });

  // Why: the tombstone goes only once the live record landed. Taken away
  // after a record the store refused, the draft would hold neither, and
  // a crash would lose the deletion with nothing in its place.
  it("an edit whose record does not land leaves the offered deletion's tombstone", async () => {
    const disk = memoryStore(
      {
        [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
        [deletedKey("hosted")]: "1",
      },
      { failKeys: (key) => key === objectKey("hosted") },
    );
    const page = wire(disk.store);
    page.ctx.tourDocument.open(tourOf([HOSTED]));
    page.dom.draftOffer.hidden = true;
    page.setup.presentDraftForTour(TOUR);
    await settle();
    page.ctx.tourDocument.edit(LIVE, "the live edit");
    await settle();
    expect(disk.files.has(deletedKey("hosted"))).toBe(true);
  });

  // Why: a file without the item is this phone's own once a Finish wrote the
  // deletion (its base says so). Before that it may be an older file, which
  // never had the item, and dropping the deletion there brings the item back
  // with the newer one.
  it.each([
    ["once a Finish wrote it", true],
    ["not before a Finish wrote it", false],
  ])(
    "treats a deletion the hosted zip no longer carries as spent, %s",
    async (_what, written) => {
      const { store, files } = memoryStore({
        [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
        [deletedKey("gone")]: "1",
        ...(written
          ? { "base:gone": JSON.stringify({ seen: ["v"], written: [""] }) }
          : {}),
      });
      const { ctx, dom, setup } = wire(store);
      ctx.tourDocument.open(tourOf([HOSTED]));
      dom.draftOffer.hidden = true;
      setup.presentDraftForTour(TOUR);
      await settle();

      expect(dom.draftOffer.hidden).toBe(true);
      expect(files.has(deletedKey("gone"))).toBe(!written);
    },
  );

  it("does not sweep a hosted object's file the creator edited while the draft was being read", async () => {
    // A spent draft deletes what the read returned. An edit keeps its id,
    // so a sweep that ran after it would take the live edit's file with
    // it: the edit waits for the read, and lands after the sweep.
    const { store, files } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
      [objectKey("hosted")]: recordText(HOSTED),
    });
    const { ctx, setup } = wire(store);
    ctx.tourDocument.open(tourOf([HOSTED]));
    setup.presentDraftForTour(TOUR);
    ctx.tourDocument.edit(EDITED, "the live edit");
    await settle();

    expect(files.has(objectKey("hosted"))).toBe(true);
    // The live edit's content, not the spent draft's (M4 review #2).
    expect(parseDraftObject(String(files.get(objectKey("hosted"))))).toEqual(
      inItsStation(EDITED),
    );
    expect(ctx.tourDocument.entries().map((p) => p.object)).toEqual([
      inItsStation(EDITED),
    ]);
  });
});

describe("the order of the draft's writes (M4 review #1, #2 and #7)", () => {
  // Why these tests matter: each is a way the draft could hold something
  // OLDER than what the creator last did, and a crash then brings the old
  // state back with nothing on screen saying so - the failure the draft
  // exists to prevent.
  // - #1: the meta's rejected list outranks an object's file. An id the
  //   meta rejects (a published tour reopened, its draft swept as spent; or
  //   "Delete it") that the creator then edits or deletes kept its rejection,
  //   so the next read hid the change and the next open swept it.
  // - #2: work done while the draft was opening was written only when the
  //   draft held NO file for its id, so an older edit on disk won.
  // - #7: nothing ordered the writes to one id, so a placement's slow write
  //   could land after a quick delete of it.
  const HOSTED = pin("hosted");
  const NEW_TEXT = "the new text";
  // An edit starts from the hosted pin as its station reads it back
  // (version 3).
  const EDITED: TourObject = withCaption(asHosted(HOSTED), NEW_TEXT);
  const OLDER: TourObject = { ...HOSTED, caption: "an older edit" };
  const PUBLISHED = tourOf([HOSTED]);

  /** Open the tour on `store` in a fresh page (a reopen after the tab
   *  died), with the hosted zip carrying `HOSTED`. */
  async function reopen(store: DraftFileStore) {
    const page = wire(store);
    page.ctx.tourDocument.open(PUBLISHED);
    page.dom.draftOffer.hidden = true;
    page.setup.presentDraftForTour(TOUR);
    await settle();
    return page;
  }

  /** The text of the object file the draft holds for `id`. */
  function onDisk(files: Map<string, unknown>, id: string): unknown {
    const text = files.get(objectKey(id));
    return typeof text === "string" ? parseDraftObject(text) : undefined;
  }

  it("keeps an edit of an object a spent draft had rejected, across a crash", async () => {
    // A published tour reopened: the draft equals the zip, so it is spent
    // and its ids are rejected. Then the creator edits the hosted pin.
    const { store } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
      [objectKey("hosted")]: recordText(HOSTED),
    });
    const first = await reopen(store);
    first.dom.objectList.listHandlers!.editText("hosted", NEW_TEXT);
    await settle();

    const later = await reopen(store);
    expect(later.dom.draftOffer.hidden, "the edit is offered").toBe(false);
    later.dom.draftRestore.click();
    expect(later.ctx.tourDocument.entries().map((p) => p.object)).toEqual([
      EDITED,
    ]);
  });

  it("keeps a deletion of an object a spent draft had rejected, across a crash", async () => {
    const { store } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
      [objectKey("hosted")]: recordText(HOSTED),
    });
    const first = await reopen(store);
    first.dom.objectList.listHandlers!.remove("hosted");
    await settle();

    const later = await reopen(store);
    expect(later.dom.draftOfferText.textContent).toContain("1 deletion");
    later.dom.draftRestore.click();
    expect(later.ctx.tourDocument.deleted()).toEqual(["hosted"]);
  });

  it("keeps an edit made after 'Delete it' rejected the same object", async () => {
    const { store } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
      [objectKey("hosted")]: recordText(OLDER),
    });
    const first = await reopen(store);
    expect(first.dom.draftOffer.hidden, "the older edit is offered").toBe(
      false,
    );
    first.dom.draftDiscard.click();
    await settle();
    first.dom.objectList.listHandlers!.editText("hosted", NEW_TEXT);
    await settle();

    const later = await reopen(store);
    later.dom.draftRestore.click();
    expect(later.ctx.tourDocument.entries().map((p) => p.object)).toEqual([
      EDITED,
    ]);
  });

  it("keeps an edit made in the same moment as 'Delete it', before its sweep ran", async () => {
    // The sweep is queued behind the meta write the discard commits, so an
    // edit tapped right after it claims the id FIRST. The sweep must then
    // see the id is no longer rejected, or it deletes the new edit.
    const { store, files } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
      [objectKey("hosted")]: recordText(OLDER),
    });
    const first = await reopen(store);
    first.dom.draftDiscard.click();
    first.dom.objectList.listHandlers!.editText("hosted", NEW_TEXT);
    await settle();

    expect(onDisk(files, "hosted")).toEqual(EDITED);
    expect(rejectedOf(String(files.get(META_KEY)))).not.toContain("hosted");
  });

  // Why (found building M6 E2c, confirmed by its milestone review #3):
  // `readDraft` prunes the rejected list to ids that still have files,
  // but the meta ON DISK keeps the longer list until the next meta write.
  // After "Delete it" and a reload, with a draft left that is not spent
  // (here a placement not hosted yet), an edit of a discarded id was not
  // claimed - the pruned list no longer named it - so the next read hid
  // it, listed it as rejected because its file existed, and swept it: the
  // edit deleted for good. A deletion went the same way, and the deleted
  // object came back at the next Finish.
  const DISCARDED_ON_DISK = {
    [META_KEY]: JSON.stringify({
      tourUrl: TOUR,
      sizeM: 0.16,
      level: null,
      rejected: ["hosted"],
    }),
    [objectKey("placed")]: recordText(pin("placed")),
  };

  it("keeps an edit of an id a discard rejected, made after a reload", async () => {
    const { store } = memoryStore(DISCARDED_ON_DISK);
    const second = await reopen(store);
    // Decided first: an edit made over the undecided draft would wait,
    // and Restore would drop it.
    second.dom.draftRestore.click();
    await settle();
    second.dom.objectList.listHandlers!.editText("hosted", NEW_TEXT);
    await settle();

    const third = await reopen(store);
    third.dom.draftRestore.click();
    expect(
      third.ctx.tourDocument.entries().map((p) => p.object),
    ).toContainEqual(EDITED);
  });

  it("keeps a deletion of an id a discard rejected, made after a reload", async () => {
    const { store } = memoryStore(DISCARDED_ON_DISK);
    const second = await reopen(store);
    second.dom.draftRestore.click();
    await settle();
    second.dom.objectList.listHandlers!.remove("hosted");
    await settle();

    const third = await reopen(store);
    third.dom.draftRestore.click();
    expect(third.ctx.tourDocument.deleted()).toEqual(["hosted"]);
  });

  // Why (the same review #3): that claim rewrites the meta, and a meta
  // write before the offer is answered wrote only this page's codes - so
  // the offered draft's measured code was gone from disk, and a reload
  // offered the objects without it (Finish refused until the creator
  // walked back to the poster). The codes live in the draft's codes record
  // now (plan M3b); the rule is the same: a write before the offer is
  // answered keeps the offered draft's code on disk.
  it("keeps the offered draft's code on disk through a write made before the offer is answered", async () => {
    const level = { id: "aaaaaaaaaaa1", json: '{"a":1}' };
    const { store, files } = memoryStore({
      ...DISCARDED_ON_DISK,
      [CODES_KEY]: JSON.stringify({ level, levels: [level] }),
    });
    const second = await reopen(store);
    second.dom.objectList.listHandlers!.editText("hosted", NEW_TEXT);
    await settle();
    const codes = JSON.parse(String(files.get(CODES_KEY))) as {
      level: unknown;
      levels: unknown;
    };
    expect(codes.level).toEqual(level);
    expect(codes.levels).toEqual([level]);
    const third = await reopen(store);
    third.dom.draftRestore.click();
    expect(third.setup.codes.inHand()).toEqual(level);
    // The edit above writes the meta only, so it cannot tell whether a
    // write made before the offer is answered keeps the offered code. A
    // write of the CODES on that page does: a measurement there re-states
    // the offered draft's code after its own. (The third page's restore
    // writes the codes too; it lands first, so the file read below is the
    // second page's.)
    await settle();
    const other = { id: "ccccccccccc3", json: '{"c":1}' };
    second.setup.codes.setInHand(other, null);
    await settle();
    expect(JSON.parse(String(files.get(CODES_KEY)))).toEqual({
      level: other,
      levels: [other, level],
    });
  });

  it("does not bring back a rejected file the sweep could not remove, when a crash follows the claim", async () => {
    // The claim's FIRST step. "Delete it" rejected an older edit, and the
    // sweep's removes were refused, so its file is still on disk. The
    // creator edits the pin; the meta stops rejecting the id; the tab dies
    // before the new record lands. Had the claim not removed the stale
    // file first, the rejected older edit would be offered again.
    const { store } = memoryStore(
      {
        [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
        [objectKey("hosted")]: recordText(OLDER),
      },
      {
        // The sweep's three removes (record, bytes, tombstone).
        refuseRemoves: 3,
        holdKeys: (key) => key === objectKey("hosted"),
      },
    );
    const first = await reopen(store);
    first.dom.draftDiscard.click();
    await settle();
    first.dom.objectList.listHandlers!.editText("hosted", NEW_TEXT);
    await settle();

    const later = await reopen(store);
    expect(
      later.dom.draftOffer.hidden,
      "the rejected older edit must not be offered",
    ).toBe(true);
  });

  it("still refuses an object rejected after it was written", async () => {
    // The other direction of the same rule: the claim takes an id out of
    // the rejected list only for a change made AFTER the rejection. "Delete
    // it" on a draft holding an edit rejects that edit for good.
    const { store, files } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
      [objectKey("hosted")]: recordText(OLDER),
    });
    const first = await reopen(store);
    first.dom.draftDiscard.click();
    await settle();
    expect(rejectedOf(String(files.get(META_KEY)))).toContain("hosted");
    const later = await reopen(store);
    expect(later.dom.draftOffer.hidden).toBe(true);
  });

  // Why: an edit made while the draft is read waits for the answer: the
  // older edit the draft held stays on disk until then. Restore keeps the
  // draft's value and drops the waiting edit (it was built before the
  // draft came back); made again, it lands over the draft's.
  it("keeps the draft's older edit at Restore, drops the edit that waited, and writes it once made again", async () => {
    const { store, files } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
      [objectKey("hosted")]: recordText(OLDER),
    });
    const { ctx, dom, setup } = wire(store);
    ctx.tourDocument.open(PUBLISHED);
    setup.presentDraftForTour(TOUR);
    ctx.tourDocument.edit(EDITED, "the live edit");
    await settle();
    expect(dom.draftOfferText.textContent).toContain(DRAFT_EDIT_WAITS);
    expect(onDisk(files, "hosted"), "no edit lands undecided").toEqual(OLDER);

    dom.draftRestore.click();
    await settle();
    expect(onDisk(files, "hosted"), "the draft's value stays").toMatchObject({
      caption: OLDER.caption,
    });
    expect(ctx.placementNote).toContain(DRAFT_EDIT_MAKE_AGAIN);
    ctx.tourDocument.edit(EDITED, "the live edit");
    await settle();
    expect(onDisk(files, "hosted")).toEqual(EDITED);
  });

  // Why: "Not now" applies nothing, so an edit that waited is cancelled;
  // the creator is told, never left to find it missing.
  it("Not now drops an edit that waited and says it was not applied", async () => {
    const { store, files } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
      [objectKey("hosted")]: recordText(OLDER),
    });
    const { ctx, dom, setup } = wire(store);
    ctx.tourDocument.open(PUBLISHED);
    setup.presentDraftForTour(TOUR);
    await settle();
    dom.draftDismiss.click();
    expect(ctx.placementNote, "nothing waited").not.toBe(
      DRAFT_EDIT_NOT_APPLIED,
    );
    ctx.tourDocument.edit(EDITED, "the live edit");
    dom.draftDismiss.click();
    await settle();
    expect(ctx.placementNote).toBe(DRAFT_EDIT_NOT_APPLIED);
    expect(onDisk(files, "hosted")).toEqual(OLDER);
  });

  // Why: an edit made before the draft read finished waits with no offer
  // on screen yet; a short note says the page is reading, so the edit
  // seemingly doing nothing is explained.
  it("says it is reading saved work when an edit waits before the offer", async () => {
    let open: () => void = () => undefined;
    const openGate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const { store } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
      [objectKey("hosted")]: recordText(OLDER),
    });
    const { ctx, dom, setup } = wire(store, { openGate });
    ctx.tourDocument.open(PUBLISHED);
    setup.presentDraftForTour(TOUR);
    ctx.tourDocument.edit(EDITED, "the live edit");
    expect(ctx.placementNote).toBe(DRAFT_BEING_READ);
    open();
    await settle();
    expect(dom.draftOfferText.textContent).toContain(DRAFT_EDIT_WAITS);
  });

  it("writes a deletion made while the draft opened over the older edit the draft held, once Delete it decided it", async () => {
    const { store, files } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
      [objectKey("hosted")]: recordText(OLDER),
    });
    const { ctx, dom, setup } = wire(store);
    ctx.tourDocument.open(PUBLISHED);
    setup.presentDraftForTour(TOUR);
    ctx.tourDocument.remove("hosted", "the hosted pin");
    await settle();
    expect(files.has(deletedKey("hosted")), "the deletion waits").toBe(false);

    dom.draftDiscard.click();
    await settle();
    expect(files.has(deletedKey("hosted"))).toBe(true);
    expect(files.has(objectKey("hosted"))).toBe(false);
  });

  it("lands a quick delete after the slow write of the placement it deletes", async () => {
    const { store, files, releaseHeldKeys } = memoryStore(
      {},
      { holdKeys: (key) => key.startsWith("object:") },
    );
    const { ctx, dom, setup } = wire(store, { placeable: true });
    setup.presentDraftForTour(TOUR);
    await settle();
    dom.pinLabel.value = "Gate";
    dom.pinSave.click();
    const id = String(ctx.tourDocument.entries()[0]?.object.id);
    // Deleted before its write has landed.
    dom.objectList.listHandlers!.remove(id);
    await settle();
    releaseHeldKeys();
    await settle();

    expect(
      files.has(objectKey(id)),
      "the delete must land after the write it follows",
    ).toBe(false);
  });
});

describe("the print step hears codes a draft restores (follow-up F16)", () => {
  // Why this test matters: the print panel continues the numbering after
  // the tour's codes, but read them once per open; a draft's codes restored
  // afterwards left the next poster's number behind, so it could repeat one.
  it("tells the page when a restored draft brings codes back", async () => {
    const a = { id: "aaaaaaaaaaa1", json: '{"a":1}' };
    const { store } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16 }),
      [CODES_KEY]: JSON.stringify({ level: a, levels: [a] }),
    });
    let heard = 0;
    const { dom, setup } = wire(store, {
      onCodesChanged: () => {
        heard += 1;
      },
    });
    setup.presentDraftForTour(TOUR);
    await settle();
    expect(heard).toBe(0);
    dom.draftRestore.click();
    await settle();
    expect(heard).toBeGreaterThan(0);
    expect(setup.measuredCodeIds()).toContain(a.id);
  });
});

describe("a draft with several codes (code book plan M4c-1)", () => {
  // Why this test matters: a draft kept ONE level, the code in hand, so a
  // crash after measuring a second code lost the first one's measurement.
  // A restored draft's codes all go back into the code book, and the next
  // write of the draft's codes keeps them all.
  it("restores every code a draft kept, and the next write of its codes keeps them", async () => {
    const a = { id: "aaaaaaaaaaa1", json: '{"a":1}' };
    const b = { id: "bbbbbbbbbbb2", json: '{"b":1}' };
    const { store, codesPuts } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16 }),
      [CODES_KEY]: JSON.stringify({ level: b, levels: [a, b] }),
    });
    const { dom, setup } = wire(store);
    setup.presentDraftForTour(TOUR);
    await settle();
    expect(dom.draftOffer.hidden).toBe(false);
    dom.draftRestore.click();
    await settle();
    expect(setup.codes.inHand()).toEqual(b);
    // The tour opened again: with a code in hand its codes are re-stated.
    setup.presentDraftForTour(TOUR);
    await settle();
    // The last write, not the file: the file was seeded with them.
    const codes = JSON.parse(String(codesPuts.at(-1))) as {
      level: unknown;
      levels: unknown;
    };
    expect(codes.level).toEqual(b);
    expect(codes.levels).toEqual([a, b]);
  });
});

describe("the waiting draft's codes and the spent rule (characterization, codes-in-store plan M3a)", () => {
  // Why these tests matter: plan 2026-10-20-1159 M3a moves the codes into
  // the store and names this state as the draft's, not the code book's:
  // the stored draft's codes while nobody answered its offer (the open's
  // holder in creator-draft.ts) and the spent rule's reads of the hosted
  // codes. Pinned against the code before the move, and kept through it:
  // M3b moved the codes from the meta into the draft's codes record
  // (`CODES_KEY`), so only where they are seeded and read changed. A
  // wrong turn in either loses a measured poster from disk, or keeps a
  // spent draft offered forever.
  const HOSTED = pin("hosted");
  const PUBLISHED = tourOf([HOSTED]);
  const a = { id: "aaaaaaaaaaa1", json: '{"a":1}' };
  const b = { id: "bbbbbbbbbbb2", json: '{"b":1}' };
  const lastMeta = (metaPuts: readonly string[]) =>
    JSON.parse(String(metaPuts.at(-1))) as {
      rejected: readonly string[];
    };
  const lastCodes = (codesPuts: readonly string[]) =>
    JSON.parse(String(codesPuts.at(-1))) as {
      level: unknown;
      levels: unknown;
    };

  // Why: every write of the codes re-states the waiting draft's codes
  // AFTER this page's, and a code this page holds under the same id is
  // newer and wins. "Delete it" rejects them with the draft: the meta it
  // commits rejects the draft's ids, and the codes written after it name
  // this page's codes only, so the rejected measurement is not offered
  // again.
  it("re-states the waiting draft's codes after this page's, the page's winning, until Delete it rejects them", async () => {
    const { store, metaPuts, codesPuts } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16 }),
      [CODES_KEY]: JSON.stringify({ level: a, levels: [a, b] }),
      [objectKey("placed")]: recordText(pin("placed")),
    });
    const { dom, setup } = wire(store);
    const liveA = { id: a.id, json: '{"a":"live"}' };
    // Taken before the open: a write of the codes follows the read.
    setup.codes.setInHand(liveA, null);
    setup.presentDraftForTour(TOUR);
    await settle();
    expect(dom.draftOffer.hidden, "the draft is offered").toBe(false);
    const offered = lastCodes(codesPuts);
    expect(offered.level, "the hand outranks the stored level").toEqual(liveA);
    expect(offered.levels).toEqual([liveA, b]);

    dom.draftDiscard.click();
    await settle();
    const discarded = lastCodes(codesPuts);
    expect(discarded.level).toEqual(liveA);
    expect(discarded.levels, "the rejected draft's code b is gone").toEqual([
      liveA,
    ]);
    expect(lastMeta(metaPuts).rejected).toEqual(["placed", SETTINGS_REJECTED]);
  });

  // Why: with no code measured on this page, "Delete it" rejects the
  // draft's codes with the rest of it and removes their file; nothing of
  // the draft stays behind. The e2e "a draft is offered again after Not
  // now, and gone after Delete it" asserts the same on real OPFS.
  it("rejects and removes the codes at Delete it when this page holds no code", async () => {
    const { store, files, codesPuts } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16 }),
      [CODES_KEY]: JSON.stringify({ level: a, levels: [a, b] }),
      [objectKey("placed")]: recordText(pin("placed")),
    });
    const { dom, setup } = wire(store);
    setup.presentDraftForTour(TOUR);
    await settle();
    expect(dom.draftOffer.hidden, "the draft is offered").toBe(false);

    dom.draftDiscard.click();
    await settle();
    expect(rejectedOf(String(files.get(META_KEY)))).toContain(CODES_REJECTED);
    expect(codesPuts, "no record is written over them").toEqual([]);
    expect(files.has(CODES_KEY)).toBe(false);
  });

  // Why (plan M3b): the codes of a rejected draft go only once its
  // rejection LANDED - the meta is the commit point. A "Delete it" whose
  // commit is refused leaves the draft on disk, offered again, so its
  // codes stay on disk and a later write of the codes still re-states
  // them; before, the refused discard had forgotten them, and the next
  // write dropped the draft's measured code.
  it("keeps the waiting draft's codes when Delete it does not land", async () => {
    let refuseMeta = false;
    const { store, files, codesPuts } = memoryStore(
      {
        [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16 }),
        [CODES_KEY]: JSON.stringify({ level: a, levels: [a, b] }),
        [objectKey("placed")]: recordText(pin("placed")),
      },
      { failKeys: (key) => refuseMeta && key === META_KEY },
    );
    const { dom, setup } = wire(store);
    setup.presentDraftForTour(TOUR);
    await settle();
    expect(dom.draftOffer.hidden, "the draft is offered").toBe(false);
    refuseMeta = true;
    dom.draftDiscard.click();
    await settle();
    expect(codesPuts, "nothing written over the draft's codes").toEqual([]);
    expect(JSON.parse(String(files.get(CODES_KEY)))).toEqual({
      level: a,
      levels: [a, b],
    });
    const liveC = { id: "ccccccccccc3", json: '{"c":1}' };
    setup.codes.setInHand(liveC, null);
    await settle();
    expect(lastCodes(codesPuts)).toEqual({
      level: liveC,
      levels: [liveC, a, b],
    });
  });

  // Why: "Not now" is not "Delete it": the draft is offered again at the
  // next open, so a write made meanwhile - here a claim of an id the disk
  // rejects - must leave its measured code on disk.
  it("keeps re-stating them after Not now", async () => {
    const { store, files } = memoryStore({
      [META_KEY]: JSON.stringify({
        tourUrl: TOUR,
        sizeM: 0.16,
        rejected: ["hosted"],
      }),
      [CODES_KEY]: JSON.stringify({ level: a, levels: [a] }),
      [objectKey("placed")]: recordText(pin("placed")),
    });
    const page = wire(store);
    page.ctx.tourDocument.open(PUBLISHED);
    page.setup.presentDraftForTour(TOUR);
    await settle();
    expect(page.dom.draftOffer.hidden, "the draft is offered").toBe(false);
    page.dom.draftDismiss.click();
    page.dom.objectList.listHandlers!.editText("hosted", "a new text");
    await settle();
    const meta = JSON.parse(String(files.get(META_KEY))) as {
      rejected: readonly string[];
    };
    const codes = JSON.parse(String(files.get(CODES_KEY))) as {
      level: unknown;
      levels: unknown;
    };
    expect(codes.level).toEqual(a);
    expect(codes.levels).toEqual([a]);
    expect(meta.rejected, "the claim took the id back").not.toContain("hosted");
    // The claim above writes the meta only, so it cannot tell whether
    // "Not now" let go of the draft's codes. A write of the CODES does: it
    // must still re-state the offered draft's code after this page's.
    const other = { id: "ccccccccccc3", json: '{"c":1}' };
    page.setup.codes.setInHand(other, null);
    await settle();
    expect(JSON.parse(String(files.get(CODES_KEY)))).toEqual({
      level: other,
      levels: [other, a],
    });
  });

  /** The open tour's zip as `hostedLevelJson` reads it: `qr/<id>.json`
   *  entries, each read by `read`. */
  function hostedZip(
    ids: readonly string[],
    read: (filename: string) => Promise<string>,
  ): never {
    return {
      entries: ids.map((id) => ({ filename: `qr/${id}.json` })),
      loadEntryText: read,
    } as never;
  }

  // Why: the spent rule reads, per draft code, what the HOSTED zip stores
  // - its content, not the presence of the id (`hostedLevelJson`). A
  // draft whose objects and code the zip holds as they are is spent: its
  // ids and its codes are rejected at the commit point and their files
  // go, so the next open offers nothing.
  it("treats a draft whose code the hosted zip holds as it is as spent, rejecting its ids and its codes", async () => {
    const { store, files, metaPuts, codesPuts } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16 }),
      [CODES_KEY]: JSON.stringify({ level: a, levels: [a] }),
      [objectKey("hosted")]: recordText(HOSTED),
    });
    const { ctx, dom, setup } = wire(store);
    ctx.tourDocument.open(PUBLISHED);
    ctx.session = hostedZip([a.id], () => Promise.resolve(a.json));
    dom.draftOffer.hidden = true;
    setup.presentDraftForTour(TOUR);
    await settle();
    expect(dom.draftOffer.hidden, "a spent draft is never offered").toBe(true);
    expect(lastMeta(metaPuts).rejected).toEqual([
      "hosted",
      SETTINGS_REJECTED,
      CODES_REJECTED,
    ]);
    expect(codesPuts, "no code is written again").toEqual([]);
    expect(files.has(CODES_KEY)).toBe(false);
    expect(files.has(objectKey("hosted"))).toBe(false);
  });

  // Why: anything short of the same content is not proof the code reached
  // the file visitors get - a re-measure keeps its id (the id hashes the
  // printed text), and an unreadable entry proves nothing (the safe
  // direction is to KEEP the draft, `hostedLevelJson`). Each case offers
  // the draft, with its code, and deletes nothing.
  it.each([
    [
      "holds another text for it",
      hostedZip([a.id], () => Promise.resolve('{"a":"older"}')),
    ],
    ["does not hold it", hostedZip([], () => Promise.resolve(a.json))],
    [
      "cannot read it",
      hostedZip([a.id], () => Promise.reject(new Error("range read failed"))),
    ],
  ])(
    "keeps and offers a draft when the hosted zip %s",
    async (_case, session) => {
      const { store, files, metaPuts } = memoryStore({
        [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16 }),
        [CODES_KEY]: JSON.stringify({ level: a, levels: [a] }),
        [objectKey("hosted")]: recordText(HOSTED),
      });
      const { ctx, dom, setup } = wire(store);
      ctx.tourDocument.open(PUBLISHED);
      ctx.session = session;
      dom.draftOffer.hidden = true;
      setup.presentDraftForTour(TOUR);
      await settle();
      expect(dom.draftOffer.hidden, "the draft is offered").toBe(false);
      // The open stamps the meta (this version's draft from now on), and
      // that write rejects nothing: no commit point.
      expect(
        metaPuts.flatMap((m) => rejectedOf(m)),
        "no commit point: nothing is rejected",
      ).toEqual([]);
      expect(files.has(objectKey("hosted"))).toBe(true);
      dom.draftRestore.click();
      expect(setup.codes.inHand()).toEqual(a);
    },
  );

  // Why: the page's earlier work is queued into the store before the
  // hosted comparison, which reads the zip over the network (a range read
  // can take long, or never end). Waiting for it, the leave question said
  // nothing was backed up although the work already was.
  it("reports the draft as backing up once the earlier work is queued, before a slow hosted read ends", async () => {
    const { store } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16 }),
      [CODES_KEY]: JSON.stringify({ level: a, levels: [a] }),
      [objectKey("hosted")]: recordText(HOSTED),
    });
    const { ctx, setup } = wire(store);
    ctx.tourDocument.open(PUBLISHED);
    ctx.session = hostedZip([a.id], () => new Promise<string>(() => undefined));
    setup.presentDraftForTour(TOUR);
    await settle();
    expect(setup.leaveQuestion()).toContain("Your changes stay on this phone");
  });
});

describe("the draft keeps a moved station's pose (tour editor plan §19 #1)", () => {
  // Why these tests matter: a station moved with its re-measured code
  // moves rigidly with its items (D17). The draft used to keep only the
  // items' records, so a reload put them back at their moved spots inside
  // the UNMOVED station - a tour that no longer matched what the creator
  // saw. The pose now lives in the draft's settings record, as on the
  // desktop, and a restore moves the frame before its items land in it.
  const HOSTED = pin("hosted");
  const STATION = stationIdOf("hosted");
  const MOVED = {
    lat: 47.5001,
    lon: 8.7001,
    alt: 401,
    rotation: [0, 0, 0, 1] as [number, number, number, number],
  };
  const PUBLISHED = tourOf([HOSTED]);
  const openedPoses = PUBLISHED.stations.map(({ id, geo }) => ({ id, geo }));
  const record = (stations: readonly { id: string; geo: unknown }[]) =>
    JSON.stringify({ needsNoGps: false, stations });
  const metaOnly = () => ({
    [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
  });

  /** The tour opened on `store` in a fresh page, its draft read. */
  async function opened(store: DraftFileStore) {
    const page = wire(store);
    page.ctx.tourDocument.open(PUBLISHED);
    page.dom.draftOffer.hidden = true;
    page.setup.presentDraftForTour(TOUR);
    await settle();
    return page;
  }

  const stationGeo = (page: ReturnType<typeof wire>) =>
    page.ctx.tourDocument.state().stations.find((s) => s.id === STATION)?.geo;

  it("writes the moved station's pose into the draft's settings record", async () => {
    const { store, files } = memoryStore(metaOnly());
    const page = await opened(store);
    page.ctx.tourDocument.moveStation(STATION, MOVED, "a station");
    await settle();

    const stored = JSON.parse(String(files.get(SETTINGS_KEY))) as {
      stations?: { id: string; geo: unknown }[];
    };
    expect(stored.stations?.find((s) => s.id === STATION)?.geo).toEqual(MOVED);
  });

  it("puts the moved station back on a reload, its item inside it", async () => {
    const { store } = memoryStore(metaOnly());
    const first = await opened(store);
    first.ctx.tourDocument.moveStation(STATION, MOVED, "a station");
    await settle();
    const movedItem = first.ctx.tourDocument
      .objects()
      .find((o) => o.object.id === "hosted")?.object;

    const later = await opened(store);
    expect(later.dom.draftOffer.hidden, "the move is offered").toBe(false);
    later.dom.draftRestore.click();

    expect(stationGeo(later), "the frame moved back").toEqual(MOVED);
    expect(
      later.ctx.tourDocument.objects().find((o) => o.object.id === "hosted")
        ?.object.geo,
      "the item stands where the moved station put it",
    ).toEqual(movedItem?.geo);
  });

  it("offers a record whose only change is a station's pose, and keeps it", async () => {
    const { store, files } = memoryStore({
      ...metaOnly(),
      [SETTINGS_KEY]: record([{ id: STATION, geo: MOVED }]),
    });
    const page = await opened(store);

    expect(page.dom.draftOffer.hidden, "a moved station is work").toBe(false);
    expect(page.dom.draftOfferText.textContent).toContain("1 change");
    expect(files.has(SETTINGS_KEY), "and it is not swept").toBe(true);
    page.dom.draftRestore.click();
    expect(stationGeo(page)).toEqual(MOVED);
  });

  // Why: a record that a Finish wrote is in a file. One that none wrote and
  // that the opened file has already is a change back to what an older file of
  // the tour holds, made over a newer one.
  it.each([
    ["once a Finish wrote it", true],
    ["not before a Finish wrote it", false],
  ])(
    "removes a record the opened tour already carries, as spent, %s",
    async (_what, saved) => {
      const { store, files } = memoryStore({
        ...metaOnly(),
        [SETTINGS_KEY]: JSON.stringify({
          ...(JSON.parse(record(openedPoses)) as object),
          ...(saved ? { saved } : {}),
        }),
      });
      const page = await opened(store);

      expect(page.dom.draftOffer.hidden).toBe(true);
      expect(files.has(SETTINGS_KEY)).toBe(!saved);
    },
  );

  it("removes the record with the draft on Delete it", async () => {
    const { store, files } = memoryStore({
      ...metaOnly(),
      [SETTINGS_KEY]: record([{ id: STATION, geo: MOVED }]),
    });
    const page = await opened(store);
    page.dom.draftDiscard.click();
    await settle();

    expect(files.has(SETTINGS_KEY)).toBe(false);
    expect(stationGeo(page), "nothing moved").toEqual(
      PUBLISHED.stations[0]?.geo,
    );
  });

  it("keeps the draft's older pose at Restore, drops the move that waited, and keeps the move made again", async () => {
    // A station moved while the draft is read waits for the answer;
    // Restore puts the draft's older pose back and drops the move (built
    // before the draft came back), saying so; made again, it lands.
    const OLDER = { ...MOVED, lat: 47.5002 };
    const { store, files } = memoryStore({
      ...metaOnly(),
      [SETTINGS_KEY]: record([{ id: STATION, geo: OLDER }]),
    });
    const page = wire(store);
    page.ctx.tourDocument.open(PUBLISHED);
    page.setup.presentDraftForTour(TOUR);
    page.ctx.tourDocument.moveStation(STATION, MOVED, "a station");
    await settle();
    expect(page.dom.draftOffer.hidden, "the older pose is offered").toBe(false);
    page.dom.draftRestore.click();
    await settle();
    expect(stationGeo(page), "the draft's pose stays").toEqual(OLDER);
    expect(page.ctx.placementNote).toContain(DRAFT_EDIT_MAKE_AGAIN);
    page.ctx.tourDocument.moveStation(STATION, MOVED, "a station");
    await settle();

    const stored = JSON.parse(String(files.get(SETTINGS_KEY))) as {
      stations?: { id: string; geo: unknown }[];
    };
    expect(stored.stations?.find((s) => s.id === STATION)?.geo).toEqual(MOVED);
    expect(stationGeo(page)).toEqual(MOVED);
  });

  it("offers the other stations' poses beside a station this page moved, and restores them", async () => {
    // Why: a station moved while the offer stands must not make the draft
    // read as spent; the move waits, Restore puts every offered pose back
    // and drops the move, which made again lands.
    const OTHER = stationIdOf("other");
    const OTHER_MOVED = { ...MOVED, lat: 47.5005 };
    const TWO = tourOf([HOSTED, pin("other")]);
    const { store, files } = memoryStore({
      ...metaOnly(),
      [SETTINGS_KEY]: record([
        { id: STATION, geo: { ...MOVED, lat: 47.5002 } },
        { id: OTHER, geo: OTHER_MOVED },
      ]),
    });
    const page = wire(store);
    page.ctx.tourDocument.open(TWO);
    page.setup.presentDraftForTour(TOUR);
    page.ctx.tourDocument.moveStation(STATION, MOVED, "a station");
    await settle();

    expect(page.dom.draftOffer.hidden, "the poses are work").toBe(false);
    expect(page.dom.draftOfferText.textContent).toContain("2 changes");
    page.dom.draftRestore.click();
    await settle();
    const geoOf = (id: string) =>
      page.ctx.tourDocument.state().stations.find((s) => s.id === id)?.geo;
    expect(geoOf(STATION), "the draft's pose is back").toEqual({
      ...MOVED,
      lat: 47.5002,
    });
    page.ctx.tourDocument.moveStation(STATION, MOVED, "a station");
    await settle();
    expect(geoOf(STATION), "the move made again landed").toEqual(MOVED);
    expect(geoOf(OTHER), "the offered pose is back").toEqual(OTHER_MOVED);
    const stored = JSON.parse(String(files.get(SETTINGS_KEY))) as {
      stations?: { id: string; geo: unknown }[];
    };
    expect(stored.stations?.find((s) => s.id === OTHER)?.geo).toEqual(
      OTHER_MOVED,
    );
  });

  // Why the next two matter (the r880 milestone review, HIGH-2): a name
  // is a settings change too. The kept name re-applied at every open, or
  // any rename while the pose is still offered, wrote the whole record
  // WITHOUT the station poses - and the moved station was lost again.
  const storedPose = (files: Map<string, unknown>) =>
    (
      JSON.parse(String(files.get(SETTINGS_KEY))) as {
        stations?: { id: string; geo: unknown }[];
      }
    ).stations?.find((s) => s.id === STATION)?.geo;

  it("keeps the stored pose when a kept name renames the tour at the open", async () => {
    const { store, files } = memoryStore({
      ...metaOnly(),
      [SETTINGS_KEY]: record([{ id: STATION, geo: MOVED }]),
    });
    const page = wire(store);
    page.ctx.tourDocument.open(PUBLISHED);
    // What the name field does on an open: the kept name, re-applied.
    expect(page.setup.renameTour("Castle walk")).toBeNull();
    page.setup.presentDraftForTour(TOUR);
    await settle();

    expect(page.dom.draftOffer.hidden, "the pose is still offered").toBe(false);
    expect(storedPose(files), "and still stored").toEqual(MOVED);
    page.dom.draftRestore.click();
    expect(stationGeo(page)).toEqual(MOVED);
    expect(page.ctx.tourDocument.manifest()?.title).toBe("Castle walk");
  });

  it("keeps an offered pose through a rename, for a reload", async () => {
    const { store, files } = memoryStore({
      ...metaOnly(),
      [SETTINGS_KEY]: record([{ id: STATION, geo: MOVED }]),
    });
    const first = await opened(store);
    expect(first.dom.draftOffer.hidden).toBe(false);
    expect(first.setup.renameTour("Castle walk")).toBeNull();
    await settle();
    expect(storedPose(files), "the rename kept the pose").toEqual(MOVED);

    const later = await opened(store);
    expect(later.dom.draftOffer.hidden, "offered again").toBe(false);
    later.dom.draftRestore.click();
    expect(stationGeo(later)).toEqual(MOVED);
  });

  it("drops the carried pose on Delete it, keeping the live name", async () => {
    const { store, files } = memoryStore({
      ...metaOnly(),
      [SETTINGS_KEY]: record([{ id: STATION, geo: MOVED }]),
    });
    const page = await opened(store);
    expect(page.setup.renameTour("Castle walk")).toBeNull();
    page.dom.draftDiscard.click();
    await settle();

    expect(storedPose(files), "the rejected pose is gone").toBeUndefined();
    expect(
      (JSON.parse(String(files.get(SETTINGS_KEY))) as { details?: unknown })
        .details,
      "the name, live work, stays",
    ).toMatchObject({ title: "Castle walk" });
  });

  // Why: a write of the record still queued when the tour closes must
  // write what the tour held when it was issued: the restored pose and
  // the last name, not the closed (empty) state.
  it("a settings write queued for a tour that then closed keeps that tour's poses", async () => {
    const { store, files, releaseHeldKeys } = memoryStore(
      { ...metaOnly(), [SETTINGS_KEY]: record([{ id: STATION, geo: MOVED }]) },
      { holdKeys: (key) => key === SETTINGS_KEY },
    );
    const page = await opened(store);
    expect(page.dom.draftOffer.hidden).toBe(false);
    page.dom.draftRestore.click();
    expect(page.setup.renameTour("Castle walk")).toBeNull();
    expect(page.setup.renameTour("Castle walk two")).toBeNull();
    await settle();
    // The tour closes while the writes wait behind each other.
    page.setup.resetFinishStep();
    for (let i = 0; i < 4; i += 1) {
      releaseHeldKeys();
      await settle();
    }

    expect(storedPose(files), "the closed tour's pose kept").toEqual(MOVED);
    expect(
      (JSON.parse(String(files.get(SETTINGS_KEY))) as { details?: unknown })
        .details,
    ).toMatchObject({ title: "Castle walk two" });
  });

  it("a Delete it that lands after another tour opened writes nothing of that tour into its own", async () => {
    // Why: the settings rewrite after "Delete it" ran once its commit had
    // landed, reading the page's CURRENT document and holder - so when the
    // creator had closed tour A and opened B meanwhile, B's record and B's
    // undecided poses went into A's namespace. The rewrite now reads the
    // tap's holder and waits on A still being the open tour, as the
    // failure branch already did.
    const OTHER = "https://example.test/other.zip";
    const MOVED_B = { ...MOVED, lat: 47.5009 };
    const a = memoryStore(
      { ...metaOnly(), [SETTINGS_KEY]: record([{ id: STATION, geo: MOVED }]) },
      { holdKeys: (key) => key === META_KEY },
    );
    const b = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: OTHER, sizeM: 0.16, level: null }),
      [SETTINGS_KEY]: record([{ id: STATION, geo: MOVED_B }]),
    });
    const page = wire(a.store, {
      storeFor: (key) => (key.includes("other.zip") ? b.store : a.store),
    });
    page.ctx.tourDocument.open(PUBLISHED);
    page.dom.draftOffer.hidden = true;
    page.setup.presentDraftForTour(TOUR);
    await settle();
    expect(page.setup.renameTour("Tour A")).toBeNull();
    await settle();
    // "Delete it" on A: its commit (the meta write) is held.
    page.dom.draftDiscard.click();
    await settle();
    // A closes and B opens, with its own undecided pose and a new name.
    page.setup.resetFinishStep();
    page.ctx.tourDocument.close();
    page.ctx.tourDocument.open(PUBLISHED);
    page.setup.presentDraftForTour(OTHER);
    await settle();
    expect(page.setup.renameTour("Tour B")).toBeNull();
    await settle();
    // A's commit lands now.
    a.releaseHeldKeys();
    await settle();

    const stored = JSON.parse(String(a.files.get(SETTINGS_KEY))) as {
      details?: { title?: string };
      stations?: { id: string; geo: unknown }[];
    };
    expect(stored.details?.title, "never B's record").not.toBe("Tour B");
    expect(
      stored.stations?.find((s) => s.id === STATION)?.geo,
      "never B's pose",
    ).not.toEqual(MOVED_B);
  });

  it("a Delete it that lands after the tour closed still removes the rejected poses", async () => {
    // Why: the guard above (never write another tour's record) also dropped
    // the plain removal when the creator tapped "Delete it" and closed the
    // tour at once - so the record outlived its draft and the next open
    // offered the rejected pose again. With no settings work since the tap
    // and the tour not reopened, the removal is issued at once.
    const { store, files, releaseHeldKeys } = memoryStore(
      { ...metaOnly(), [SETTINGS_KEY]: record([{ id: STATION, geo: MOVED }]) },
      { holdKeys: (key) => key === META_KEY },
    );
    const page = wire(store);
    page.ctx.tourDocument.open(PUBLISHED);
    page.setup.presentDraftForTour(TOUR);
    await settle();
    expect(page.dom.draftOffer.hidden, "the pose is offered").toBe(false);
    // The open's own meta write (its stamp) lands; the hold is for the
    // tap's commit.
    releaseHeldKeys();
    await settle();
    page.dom.draftDiscard.click();
    await settle();
    page.setup.resetFinishStep();
    page.ctx.tourDocument.close();
    releaseHeldKeys();
    await settle();

    expect(files.has(SETTINGS_KEY), "the record went with the draft").toBe(
      false,
    );
    page.ctx.tourDocument.open(PUBLISHED);
    page.setup.presentDraftForTour(TOUR);
    await settle();
    expect(page.dom.draftOffer.hidden, "nothing rejected is offered").toBe(
      true,
    );
  });

  // Why: "Delete it" deletes the draft, then applies the edit that waited
  // for it: a rename made while the removal runs lands after it, in the
  // record, and is never taken with the draft.
  it("a rename made while Delete it runs waits for it, and lands after it", async () => {
    const { store, files, releaseHeldKeys } = memoryStore(
      { ...metaOnly(), [SETTINGS_KEY]: record([{ id: STATION, geo: MOVED }]) },
      { holdKeys: (key) => key === META_KEY },
    );
    const page = wire(store);
    page.ctx.tourDocument.open(PUBLISHED);
    page.setup.presentDraftForTour(TOUR);
    await settle();
    const label = page.dom.draftDiscard.textContent;
    page.dom.draftDiscard.click();
    await settle();
    expect(page.dom.draftRestore.disabled, "in progress").toBe(true);
    expect(page.dom.draftDiscard.textContent, "says it runs").toBe(
      DRAFT_DELETING,
    );
    // AR waits for the deletion, and says that is what it waits for.
    expect(page.setup.creatorDraftDecided()).toBe(false);
    expect(page.ctx.placementNote).toBe(DRAFT_DELETE_RUNS);
    expect(page.setup.renameTour("Castle walk")).toBeNull();
    await settle();
    for (let i = 0; i < 4; i += 1) {
      releaseHeldKeys();
      await settle();
    }

    expect(page.dom.draftOffer.hidden, "decided").toBe(true);
    expect(page.dom.draftDiscard.textContent, "its label is back").toBe(label);
    expect(page.setup.creatorDraftDecided()).toBe(true);
    const stored = JSON.parse(String(files.get(SETTINGS_KEY))) as {
      details?: unknown;
      stations?: { id: string; geo: unknown }[];
    };
    expect(stored.details, "the name lands").toMatchObject({
      title: "Castle walk",
    });
    expect(
      stored.stations?.find((s) => s.id === STATION)?.geo,
      "the draft's pose went with it",
    ).not.toEqual(MOVED);
  });

  it("a Delete it that lands after the tour was reopened by the same url, padded, leaves the record to that open", async () => {
    // Why: the draft's namespace is keyed by the trimmed url
    // (`draftKeyForTour`), and a `?qr=` boot passes its payload untouched.
    // Compared raw, a reopen through such a url read as another tour, and
    // the late removal deleted the record the reopen had already read.
    const { store, files, releaseHeldKeys } = memoryStore(
      { ...metaOnly(), [SETTINGS_KEY]: record([{ id: STATION, geo: MOVED }]) },
      { holdKeys: (key) => key === META_KEY },
    );
    const page = wire(store);
    page.ctx.tourDocument.open(PUBLISHED);
    page.setup.presentDraftForTour(TOUR);
    await settle();
    page.dom.draftDiscard.click();
    await settle();
    page.setup.resetFinishStep();
    page.ctx.tourDocument.close();
    page.ctx.tourDocument.open(PUBLISHED);
    page.setup.presentDraftForTour(` ${TOUR} `);
    await settle();
    releaseHeldKeys();
    await settle();

    expect(files.has(SETTINGS_KEY), "the reopen's record stays").toBe(true);
  });

  // Why: a rename made over the undecided draft waits for the answer. If
  // the tour closes before "Delete it" lands, the question ends with the
  // tour: the rename never applied, and the landed removal takes the
  // draft's record.
  it("a Delete it that lands after the tour closed removes the record, and a rename that waited goes with the tour", async () => {
    const { store, files, releaseHeldKeys } = memoryStore(
      { ...metaOnly(), [SETTINGS_KEY]: record([{ id: STATION, geo: MOVED }]) },
      { holdKeys: (key) => key === META_KEY },
    );
    const page = wire(store);
    page.ctx.tourDocument.open(PUBLISHED);
    page.setup.presentDraftForTour(TOUR);
    await settle();
    expect(page.setup.renameTour("Castle walk")).toBeNull();
    await settle();
    expect(page.dom.draftOfferText.textContent).toContain(DRAFT_EDIT_WAITS);
    page.dom.draftDiscard.click();
    await settle();
    page.setup.resetFinishStep();
    page.ctx.tourDocument.close();
    for (let i = 0; i < 4; i += 1) {
      releaseHeldKeys();
      await settle();
    }

    expect(files.has(SETTINGS_KEY)).toBe(false);
  });

  it("keeps the offered pose when Delete it does not land, for a rename after it", async () => {
    // Why (the r880 fix re-review, L3): "Delete it" dropped the undecided
    // poses at the tap, before its commit point - so a rejection that did
    // not land (the draft "is still there, and will be offered again")
    // left a later rename to write the record without the moved station.
    const { store, files } = memoryStore(
      { ...metaOnly(), [SETTINGS_KEY]: record([{ id: STATION, geo: MOVED }]) },
      { failKeys: (key) => key === META_KEY },
    );
    const page = await opened(store);
    page.dom.draftDiscard.click();
    await settle();
    expect(page.ctx.placementNote).toContain("Could not delete");
    expect(page.setup.renameTour("Castle walk")).toBeNull();
    await settle();

    expect(storedPose(files), "the pose is still the draft's").toEqual(MOVED);
  });

  // Why: a placement beyond every station's radius starts a station the
  // opened tour lacks, and the draft keeps it whole (`createdStations`)
  // so a reload puts the pin back in THAT station. A placement made while
  // the offer stands waits for the answer; Restore brings the stored
  // station back and drops the placement, and the pin placed again gets
  // its own station beside it.
  it("keeps the stored draft's created stations through a placement made before it is restored", async () => {
    const far = (id: string, lat: number): TourObject => ({
      ...pin(id),
      geo: { ...pin(id).geo, lat },
    });
    const stationOf = (page: ReturnType<typeof wire>, id: string) =>
      page.ctx.tourDocument.objects().find((o) => o.object.id === id)?.object
        .station;
    const createdIds = (files: Map<string, unknown>) =>
      (
        JSON.parse(String(files.get(SETTINGS_KEY))) as {
          createdStations?: { id: string }[];
        }
      ).createdStations?.map((f) => f.id) ?? [];
    const { store, files } = memoryStore(metaOnly());
    const first = await opened(store);
    first.ctx.tourDocument.place(far("far1", 47.51), {}, "a pin");
    await settle();
    const s1 = stationOf(first, "far1");
    expect(s1, "the pin started a station").toBeDefined();
    expect(createdIds(files)).toEqual([s1]);

    // A reload: the offer stands unanswered while a new pin is placed.
    const second = await opened(store);
    expect(second.dom.draftOffer.hidden, "the pin is offered").toBe(false);
    second.ctx.tourDocument.place(far("far3", 47.52), {}, "a pin");
    await settle();
    expect(createdIds(files), "the placement waits").toEqual([s1]);
    second.dom.draftRestore.click();
    await settle();
    expect(stationOf(second, "far1")).toBe(s1);
    expect(stationOf(second, "far3"), "the waiting pin was dropped").toBe(
      undefined,
    );
    second.ctx.tourDocument.place(far("far3", 47.52), {}, "a pin");
    await settle();
    const s3 = stationOf(second, "far3");
    expect(s3, "the waiting pin landed").toBeDefined();
    expect([...createdIds(files)].sort()).toEqual([s1, s3].sort());

    // Another reload, and Restore: both pins are back in their stations.
    const third = await opened(store);
    third.dom.draftRestore.click();
    await settle();
    expect(stationOf(third, "far1")).toBe(s1);
    expect(stationOf(third, "far3")).toBe(s3);
  });
});

// Why (owner decision D8 of the editor round-2 plan, 2026-10-18): places
// closer than about 40 m cannot be separated by any automatic radius, so a
// chip in the phone's AR authoring makes the NEXT placed item start its own
// station. These drive the chip and the pin's Save as the page does: the
// armed state on the chip (aria-pressed), the one-shot, the arm surviving a
// placement that did not happen, the note naming the result, and the arm
// gone at the end of the AR visit.
describe("'New station here' (D8)", () => {
  /** A tour whose one station is anchored where the reticle's pin lands
   *  (the fake reticle and zero put it at about 47.5, 8.7): any pin placed
   *  here is within R of it. */
  async function placeable() {
    const { store } = memoryStore();
    const wired = wire(store, { placeable: true });
    wired.ctx.tourDocument.open(tourOf([pin("hosted")]));
    wired.setup.presentDraftForTour(TOUR);
    await settle();
    wired.setup.renderAuthorReadout();
    return wired;
  }

  function stationsOf(ctx: ReturnType<typeof createTourViewerSession>) {
    return (
      manifestToWrite(ctx.tourDocument.state())?.stations.map((s) =>
        stationBlocks(s).map((i) =>
          i.kind === "shortText" ? i.caption : i.id,
        ),
      ) ?? []
    );
  }

  it("shows its armed state, and a second tap disarms it", async () => {
    const { ctx, dom } = await placeable();
    const chip = dom.newStationButton;
    expect(chip.hidden).toBe(false);
    expect(chip.disabled).toBe(false);
    expect(chip.attributes["aria-pressed"]).toBe("false");
    chip.click();
    expect(chip.attributes["aria-pressed"]).toBe("true");
    expect(ctx.tourDocument.newStationArmed()).toBe(true);
    expect(ctx.placementNote).toBe("The next item starts a new station here.");
    chip.click();
    expect(chip.attributes["aria-pressed"]).toBe("false");
    expect(ctx.tourDocument.newStationArmed()).toBe(false);
    expect(ctx.placementNote).toBeNull();
  });

  it("makes the next pin start its own station within the radius, says so, and disarms", async () => {
    const { ctx, dom } = await placeable();
    // Unarmed, a pin here joins the hosted station.
    dom.pinLabel.value = "Joins";
    dom.pinSave.click();
    await settle();
    expect(stationsOf(ctx)).toEqual([["pin hosted", "Joins"]]);

    dom.newStationButton.click();
    dom.pinLabel.value = "Own";
    dom.pinSave.click();
    await settle();
    expect(stationsOf(ctx)).toEqual([["pin hosted", "Joins"], ["Own"]]);
    expect(ctx.placementNote).toMatch(
      /^Pin "Own" placed - New station started: Station 2 · /,
    );
    expect(ctx.tourDocument.newStationArmed()).toBe(false);
    expect(dom.newStationButton.attributes["aria-pressed"]).toBe("false");

    // One-shot: the next pin follows the rule (the nearer, newer station).
    dom.pinLabel.value = "After";
    dom.pinSave.click();
    await settle();
    expect(stationsOf(ctx)).toEqual([
      ["pin hosted", "Joins"],
      ["Own", "After"],
    ]);
  });

  // Why: the troubleshooting recording logs a placement "exactly as the
  // manifest will carry it"; a log without the station the arm gave it
  // could not explain afterwards why the pin started a station of its own.
  it("logs the placement into the recording with the station it starts", async () => {
    const { ctx, dom, dispatched } = await placeable();
    dom.newStationButton.click();
    dom.pinLabel.value = "Own";
    dom.pinSave.click();
    await settle();
    const entry = ctx.tourDocument.entries()[0]!.object;
    expect(entry.station).toBeDefined();
    const logged = dispatched.filter(
      (a) => (a as { type: string }).type === "tourAuthoring/objectPlaced",
    ) as { payload: { object: TourObject } }[];
    expect(logged.map((a) => a.payload.object)).toEqual([entry]);
  });

  it("stays armed when the placement does not happen, so the creator can try again", async () => {
    const { ctx, dom, setup } = await placeable();
    dom.newStationButton.click();
    // No text typed: nothing placed.
    dom.pinLabel.value = "";
    dom.pinSave.click();
    await settle();
    expect(ctx.placementNote).toBe("Type the text first.");
    expect(ctx.tourDocument.newStationArmed()).toBe(true);
    // The label input cancelled: nothing placed.
    setup.adds.startText("pin");
    dom.pinCancel.click();
    expect(ctx.tourDocument.newStationArmed()).toBe(true);
    // No surface under the ring: nothing placed.
    ctx.reticle = {
      isVisible: () => false,
      getWorldPosition: (v: Vector3) => v,
    } as never;
    dom.pinLabel.value = "Gate";
    dom.pinSave.click();
    await settle();
    expect(ctx.tourDocument.newStationArmed()).toBe(true);
    expect(dom.newStationButton.attributes["aria-pressed"]).toBe("true");
    expect(stationsOf(ctx)).toEqual([["pin hosted"]]);
  });

  it("an undo of that placement takes the new station away", async () => {
    const { ctx, dom } = await placeable();
    dom.newStationButton.click();
    dom.pinLabel.value = "Own";
    dom.pinSave.click();
    await settle();
    expect(stationsOf(ctx)).toHaveLength(2);
    expect(ctx.tourDocument.undo()).toMatchObject({ kind: "undone" });
    expect(stationsOf(ctx)).toEqual([["pin hosted"]]);
  });

  /** `placeable` with an older draft on offer, armed, and a pin placed
   *  that waits for the answer. */
  async function armedWhileOffered() {
    const { store } = memoryStore({
      [META_KEY]: JSON.stringify({ tourUrl: TOUR, sizeM: 0.16, level: null }),
      [objectKey("old-pin")]: recordText(pin("old-pin")),
    });
    const wired = wire(store, { placeable: true });
    wired.ctx.tourDocument.open(tourOf([pin("hosted")]));
    wired.setup.presentDraftForTour(TOUR);
    await settle();
    expect(wired.dom.draftOffer.hidden, "the draft is offered").toBe(false);
    wired.dom.newStationButton.click();
    wired.dom.pinLabel.value = "Own";
    wired.dom.pinSave.click();
    await settle();
    expect(stationsOf(wired.ctx), "the pin waits").toEqual([["pin hosted"]]);
    expect(wired.ctx.tourDocument.newStationArmed(), "taken").toBe(false);
    return wired;
  }

  // Why the next three matter: the pin took the arm at its tap, and a pin
  // that waits for the draft question keeps it taken while it waits. When
  // the answer drops it (Not now, Restore) it was never placed, so the arm
  // comes back as for any placement that did not happen; left taken, the
  // creator's next pin silently joins a station they asked not to join.
  it("comes back when Not now drops the pin that waited", async () => {
    const { ctx, dom } = await armedWhileOffered();
    dom.draftDismiss.click();
    await settle();
    expect(ctx.tourDocument.newStationArmed()).toBe(true);
    expect(dom.newStationButton.attributes["aria-pressed"]).toBe("true");
  });

  it("comes back when Restore drops the pin that waited", async () => {
    const { ctx, dom } = await armedWhileOffered();
    dom.draftRestore.click();
    await settle();
    expect(ctx.tourDocument.newStationArmed()).toBe(true);
    expect(dom.newStationButton.attributes["aria-pressed"]).toBe("true");
  });

  it("stays taken when Delete it lands the pin that waited, in its own station", async () => {
    const { ctx, dom } = await armedWhileOffered();
    dom.draftDiscard.click();
    await settle();
    expect(stationsOf(ctx)).toEqual([["pin hosted"], ["Own"]]);
    expect(ctx.tourDocument.newStationArmed()).toBe(false);
    expect(dom.newStationButton.attributes["aria-pressed"]).toBe("false");
  });

  it("is disarmed when the AR visit ends: the chip is the session's", async () => {
    const { ctx, dom, setup } = await placeable();
    dom.newStationButton.click();
    setup.endAuthorVisit();
    expect(ctx.tourDocument.newStationArmed()).toBe(false);
  });
});

// (Tests that the status line said the bake at open - that it ran, and a
// decline - stood here: the open bakes no walk any more, so the line has
// nothing to say about it.)

describe("the readout and a dispatch that changed only the creator's code state (r902 review #1)", () => {
  // Why these tests matter: on the phone a held code's sightings reach the
  // store about once per stable QR frame - the code in hand's and every
  // stored code's - and each dispatch ran this readout in full (the size
  // offer, the buttons, the object list, the refusal judge). Of that state
  // the readout reads only the hand, its measurement and WHICH code the
  // visit has seen (the entry hint), so a dispatch that changed nothing
  // else of the store and none of those must not run it. The status line
  // is the probe: every render writes it.
  const UNTOUCHED = "(not rendered)";
  const sighting = (levelId: string, x: number) => ({
    text: `code ${levelId}`,
    levelId,
    odomPose: {
      position: [x, 0, 0] as [number, number, number],
      rotation: [0, 0, 0, 1] as [number, number, number, number],
    },
  });

  function wired() {
    const wiring = wire(memoryStore().store, { oneStore: true });
    const store = wiring.pageStore;
    if (store === undefined) throw new Error("the harness made no store");
    const rendered = (act: () => void): boolean => {
      wiring.dom.status.textContent = UNTOUCHED;
      act();
      return wiring.dom.status.textContent !== UNTOUCHED;
    };
    return { ...wiring, store, rendered };
  }

  it("does not re-render for the same code seen again, nor for a stored code's sighting", () => {
    const { setup, rendered } = wired();
    setup.codes.setSighting(sighting("lvl", 0));
    expect(
      rendered(() => {
        setup.codes.setSighting(sighting("lvl", 1));
      }),
    ).toBe(false);
    expect(
      rendered(() => {
        setup.codes.noteStoredSighting("lvl", 0, sighting("lvl", 2));
      }),
    ).toBe(false);
  });

  it("re-renders when the visit sees a code first, another code, or none any more", () => {
    const { setup, rendered } = wired();
    expect(
      rendered(() => {
        setup.codes.setSighting(sighting("lvl", 0));
      }),
    ).toBe(true);
    expect(
      rendered(() => {
        setup.codes.setSighting(sighting("other", 0));
      }),
    ).toBe(true);
    expect(
      rendered(() => {
        setup.codes.endVisit();
      }),
    ).toBe(true);
  });

  it("re-renders for the hand, and for any dispatch that is not the codes' alone", () => {
    const { setup, store, rendered } = wired();
    expect(
      rendered(() => {
        setup.codes.setInHand({ id: "lvl", json: "{}" }, null);
      }),
    ).toBe(true);
    // A dispatch no reducer answers changes nothing at all: it rendered
    // before the codes moved into the store, and still does.
    expect(
      rendered(() => {
        store.dispatch({ type: "test/unanswered" });
      }),
    ).toBe(true);
  });
});
