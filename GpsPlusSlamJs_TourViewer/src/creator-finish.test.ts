/**
 * Why these tests matter: this is the one path that writes the file the
 * WORLD downloads. A draft defect costs a creator their walk; a defect
 * here ships a broken tour to every visitor, and the creator has already
 * uploaded it by the time anyone finds out.
 *
 * A mutation sweep over the finish path on 2026-09-11 neutered fourteen
 * sites one at a time, against the unit suite and then against the browser
 * suite. **Nine survived both.** The browser tests cover the headline
 * contracts - a second finish rebuilds from the last rebuild, a placed
 * photo's bytes reach the zip, the manifest advances - and nothing at all
 * covered the three guards below, each of which decides the PATHS inside
 * the archive rather than the flow around it.
 *
 * All three were written in response to a real defect, and all three could
 * be deleted today with both suites still green:
 *
 * - the manifest path is reused from the session rather than derived again
 *   (the writer and the reader drifted apart exactly once, PR #435)
 * - a wrapped zip's existing level file is overwritten in place rather
 *   than a second copy added at the root
 * - objects are appended WITHOUT duplicate ids, because the serializer
 *   rejects duplicates and one restored object already in the manifest
 *   made every finish throw with no escape inside the app (M5 review #4)
 *
 * These assert the rebuilt archive's actual central directory rather than
 * the arguments handed to the rebuilder - the same discipline as the
 * framework's own packer tests, and the reason is the same: what a visitor
 * gets is the file, not the call.
 */
import {
  finishErrorLine,
  finishFailed,
  finishRunning,
} from "./finish-status.js";
import { tourManifestIs } from "./test-support/open-tour.js";
import { describe, expect, it, vi } from "vitest";
import { Group, Matrix4, Object3D, Quaternion, Vector3 } from "three";
import { existsSync, readFileSync } from "node:fs";
import {
  DecompressionBudget,
  loadActionsFromZip,
  packFilesAsZip,
} from "gps-plus-slam-app-framework/storage";
import {
  readStoredCentralDirectory,
  readStoredEntryBytes,
} from "gps-plus-slam-app-framework/test-utils/zip-central-directory";
import {
  parseTourManifest,
  serializeTourManifest,
  type TourPicture,
  type TourPin,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import type {
  TourManifest,
  TourObject,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { MIN_ALIGNMENT_SAMPLES } from "gps-plus-slam-app-framework/ar/qr/qr-mint-level";
import { wireCreatorSetup } from "./creator-setup.js";
import type { CreatorSetupDom } from "./creator-setup.js";
import {
  createTourViewerSession,
  createTourViewerStore,
} from "./tour-viewer-session.js";
import { objectPoseNue } from "./content-placement.js";
import {
  buildListedTourFixture,
  buildSignedTourFixture,
  generateFixtureKey,
} from "gps-plus-slam-app-framework/test-utils/tour-signing-fixture";
import { openTourFile, type TourSession } from "./tour-session.js";
import type { VisitPlacement } from "./visit-settle.js";
import { describeTourTrust } from "./tour-trust-view.js";
import { linkTrustKey, type TrustStorage } from "./tour-trust.js";
import { FINISH_LABELS } from "./qr-author-mode.js";
import { readZipBlobEntry } from "./zip-blob.js";
import { tourOf, withWorldObjects } from "./test-support/tour-of.js";
import { tourObjects } from "gps-plus-slam-app-framework/ar/tour-station-pose";

/** The element surface `creator-setup` writes to, and nothing else. */
interface FakeEl {
  hidden: boolean;
  textContent: string;
  disabled: boolean;
  value: string;
  checked: boolean;
  open: boolean;
  /** The status line's AR clamp flag (`data-clamped`). */
  dataset: Record<string, string>;
  handlers: Map<string, () => void>;
  addEventListener: (type: string, handler: () => void) => void;
  click: () => void;
  bind: () => void;
  render: () => void;
}

function el(): FakeEl {
  const handlers = new Map<string, () => void>();
  return {
    hidden: false,
    textContent: "",
    disabled: false,
    value: "",
    checked: false,
    open: false,
    dataset: {},
    handlers,
    addEventListener: (type, handler) => handlers.set(type, handler),
    click: () => handlers.get("click")?.(),
    // The object list's view (authoring plan M4): a stand-in - its model
    // is tested in object-list.test.ts, its DOM by the Playwright suite.
    bind: () => undefined,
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
  "pinButton",
  "pinLabel",
  "pinSave",
  "pinCancel",
  "photoButton",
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

function pin(id: string): TourPin {
  return {
    id,
    kind: "shortText",
    view: "pin",
    caption: `pin ${id}`,
    createdAtIso: "2026-09-11T00:00:01.000Z",
    geo: { lat: 47.5, lon: 8.7, alt: 400, headingDeg: 0 },
  };
}

const LEVEL_ID = "abc123";
/** The WRAPPED shape - every entry under one top folder, which is what a
 *  zip made by "compress this folder" looks like and what the tolerated
 *  layout is. The root-relative shape is the easy case; this is the one
 *  the path guards exist for. */
const WRAP = "mytour/";

/**
 * A hosted archive in the wrapped shape, carrying one object already and a
 * level file for `LEVEL_ID`.
 */
async function hostedArchive(
  existing: readonly TourObject[],
  content: readonly { path: string; data: string }[] = [],
): Promise<Blob> {
  const manifest = tourOf([...existing]);
  return packFilesAsZip([
    { path: `${WRAP}tour.json`, data: serializeTourManifest(manifest) },
    { path: `${WRAP}qr/${LEVEL_ID}.json`, data: '{"old":true}' },
    ...content,
  ]);
}

/** The slice of an open session the finish handler actually reaches for. */
function fakeSession(
  blob: Blob,
  hostedName: string | null = null,
  budget?: DecompressionBudget,
  /** Further entries the hosted zip carries (its `hostedContent`). */
  extraNames: readonly string[] = [],
): unknown {
  return {
    budget,
    archive: { url: "https://example.test/mytour.zip", size: blob.size },
    hostedFileName: () => hostedName,
    entries: [
      { filename: `${WRAP}tour.json` },
      { filename: `${WRAP}qr/${LEVEL_ID}.json` },
      ...extraNames.map((filename) => ({ filename })),
    ],
    manifestWrap: WRAP,
    integrity: { kind: "none" },
    readWholeArchive: () => Promise.resolve(blob),
    loadEntry: () => Promise.resolve(new Blob([])),
    loadEntryText: () => Promise.resolve(""),
  };
}

function alignedArStore(alignment?: number[]): unknown {
  const state = {
    gpsData: {
      zero: { lat: 47.5, lon: 8.7 },
      gpsEvents: {
        // A three.js matrix object unless a test hands the store's real
        // shape (16 numbers): the settle reads only the latter, so the
        // tests about paths inside the zip see no settle at all.
        alignmentMatrix: alignment ?? new Matrix4(),
        gpsPositions: Array.from({ length: MIN_ALIGNMENT_SAMPLES }, () => ({
          latitude: 47.5,
          longitude: 8.7,
        })),
      },
    },
  };
  // `dispatch` records what the finish logs into the troubleshooting
  // recording (`tourAuthoring/finished`); nothing reads it back into state.
  const dispatched: unknown[] = [];
  return {
    getState: () => state,
    subscribe: () => () => undefined,
    dispatch: (action: unknown) => dispatched.push(action),
    dispatched,
  };
}

/**
 * Wire a creator whose tour is OPEN, measured, and settled - the three
 * preconditions the finish refuses without - and whose session is the
 * wrapped archive above.
 */
async function wireFinishable(options: {
  hosted: readonly TourObject[];
  /** Content files the hosted zip carries (a photo's `content/<id>.jpg`). */
  hostedContent?: readonly { path: string; data: string }[];
  /** Ids deleted before the Finish (tombstones, M4). */
  deleted?: readonly string[];
  placed: readonly TourObject[];
  hostedName?: string | null;
  /** Runs while the finish awaits the AR session's end. */
  onDisable?: (ctx: ReturnType<typeof createTourViewerSession>) => void;
  /** The store's alignment as 16 numbers (enables the settle). */
  alignment?: number[];
  /** The open session's decompression budget (K0 milestone review R1). */
  budget?: DecompressionBudget;
  /** Objects placed in the RUNNING visit (0), at these odometry spots. */
  placedInVisit?: readonly {
    object: TourObject;
    local: [number, number, number];
  }[];
  /** A REAL open session in place of the fake one (its archive must carry
   *  `options.hosted` in `${WRAP}tour.json` and the level file). */
  session?: TourSession;
  /** Merged over the seams (the save hand-off, UI round 1, U2). */
  seamsExtras?: Record<string, unknown>;
  /** The AR controller's status (default "running"). */
  arStatus?: string;
  /** Merged over the fake session (a recording's readers, scan-pass S1). */
  sessionExtras?: Record<string, unknown>;
  /** Merged over the in-memory manifest the Finish starts from. */
  manifestExtras?: Partial<TourManifest>;
  /** No code in hand (a desk edit, code book plan M4d). */
  noCodeInHand?: boolean;
  /** Told every step the finish opens. */
  onOpenStep?: (step: string) => void;
  /** The tour's name as typed in step 3 (the poster title). */
  tourTitle?: string | null;
  /** The page's last word before a Finish starts (its name field). */
  beforeFinish?: (ctx: ReturnType<typeof createTourViewerSession>) => void;
}) {
  const blob = await hostedArchive(options.hosted, options.hostedContent);
  const dom = fakeDom();
  // Mutable, so a test can end the session the way the back gesture does.
  const arStatus = { value: options.arStatus ?? "running" };
  const ctx = createTourViewerSession();
  ctx.session = (options.session ?? {
    ...(fakeSession(
      blob,
      options.hostedName ?? null,
      options.budget,
      (options.hostedContent ?? []).map((c) => c.path),
    ) as object),
    ...options.sessionExtras,
  }) as never;
  tourManifestIs(ctx, "settled");
  const tour = ctx.tourDocument;
  // Opened as the page opens a creator's tour (`archive-open.ts`); a
  // recording's camera captures start no station.
  tour.open(tourOf([...options.hosted], options.manifestExtras));
  for (const id of options.deleted ?? []) {
    if (tour.remove(id, "a deletion") === null) {
      throw new Error(`the tour does not carry ${id} to delete`);
    }
  }
  // An object the tour carries is an edit of it, any other a placement;
  // the document refuses either outside its station's reach, which would
  // make a test pass for the wrong reason, so a refusal fails it here.
  const hostedIds = new Set(options.hosted.map((o) => o.id));
  const put = (object: TourObject, placement?: VisitPlacement) => {
    const changed = hostedIds.has(object.id)
      ? tour.move(object, "an edit", placement)
      : tour.place(
          object,
          placement === undefined ? {} : { placement },
          "a placement",
        );
    if (changed === null) throw new Error(`refused: ${object.id}`);
  };
  for (const object of options.placed) put(object);
  // The name typed in step 3's field, as the page hands it over
  // (`renameTour`).
  if (options.tourTitle !== undefined && options.tourTitle !== null) {
    const renamed = tour.rename(options.tourTitle);
    if (renamed.kind === "refused") throw new Error(renamed.reason);
  }
  for (const { object, local } of options.placedInVisit ?? []) {
    put(object, {
      visit: 0,
      facing: "room" as const,
      local: { position: local, rotation: [0, 0, 0, 1] as const },
    });
  }
  const arStore = alignedArStore(options.alignment) as {
    dispatched: unknown[];
  };
  const setup = wireCreatorSetup({
    ctx,
    mode: "creator",
    arStore: arStore as never,
    arController: {
      getState: () => ({ status: arStatus.value }),
      disable: () => {
        options.onDisable?.(ctx);
        // The session ends, as it does on a phone: the Finish saves on the
        // page (field test 2, F4).
        arStatus.value = "ready";
        return Promise.resolve();
      },
    } as never,
    seams: {
      // The page's timers (a visit's wait for a first fix among them):
      // never fired here.
      schedule: () => () => undefined,
      canShareZip: () => false,
      // The Finish saves the rebuilt zip by itself (field test 2, F4).
      downloadZip: () => Promise.resolve(true),
      getScene: () => null,
      ...options.seamsExtras,
    } as never,
    wizard: {
      openStep: (step: string) => options.onOpenStep?.(step),
      revealStep: () => undefined,
    } as never,
    dom: dom as unknown as CreatorSetupDom,
    openDraftStore: () => Promise.resolve(undefined),
    beforeFinish: () => options.beforeFinish?.(ctx),
  });
  if (options.noCodeInHand !== true) {
    setup.codes.setInHand({ id: LEVEL_ID, json: '{"measured":true}' }, null);
  }
  return { dom, ctx, setup, dispatched: arStore.dispatched, arStatus };
}

type FinishSession = ReturnType<typeof createTourViewerSession>;

/** The file the last Finish made, as the page keeps it for its save: its
 *  bytes, its name, the tour it carries and whether a save delivered it;
 *  null before one was made. */
function zipOf(ctx: FinishSession): {
  readonly blob: Blob;
  readonly filename: string;
  readonly written: TourManifest;
  readonly delivered?: boolean;
} | null {
  const saves = ctx.saves;
  const newest = saves?.newest() ?? null;
  return saves === null || newest === null
    ? null
    : {
        blob: newest.blob,
        filename: saves.fileName,
        written: newest.written,
        ...(newest.delivered ? { delivered: true } : {}),
      };
}

/**
 * Wait for the finish's unawaited async body to reach an END STATE.
 *
 * A fixed count of turns would be a timing wait: this one has to outlast
 * a real zip rebuild - blob reads plus assembly - so "200 turns is
 * enough" is an assumption about machine speed, and its failure mode is
 * a false red on a loaded box that reports `no zip` rather than
 * `too slow` (PR #465 review). Polling the end state keeps an upper
 * bound while returning the moment the finish lands.
 */
async function settle(ctx: FinishSession): Promise<void> {
  for (let i = 0; i < 600; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    const state = ctx.tourDocument.state();
    if (!finishRunning(state) && (zipOf(ctx) !== null || finishFailed(state))) {
      return;
    }
  }
}

/** The entry names of a rebuilt archive, read from its central directory. */
async function entryNamesOf(blob: Blob): Promise<string[]> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return readStoredCentralDirectory(bytes).map((e) => e.name);
}

describe("the finish rebuilds the open archive under its session's budget (K0 milestone review R1)", () => {
  it("fails the finish with the cap's sentence when the hosted zip passes the session's budget", async () => {
    // A tour from any link can carry a deflate bomb; the Finish used to
    // inflate every carried entry with no limit. A budget too small for
    // the archive stands in for one, so the test needs no bomb.
    const { dom, ctx } = await wireFinishable({
      hosted: [pin("already-there")],
      placed: [pin("new-one")],
      // A carried entry: the finish replaces tour.json and the level, so
      // only a file it keeps is inflated from the hosted zip.
      hostedContent: [{ path: `${WRAP}content/kept.jpg`, data: "0123456789" }],
      budget: new DecompressionBudget({ maxEntryBytes: 4, maxTotalBytes: 4 }),
    });

    dom.finishButton.click();
    await settle(ctx);

    expect(zipOf(ctx)).toBeNull();
    expect(finishErrorLine(ctx.tourDocument.state())).toMatch(
      /too large once unpacked/,
    );
  });
});

/** A hosted tour WITH a manifest (signed or not), opened as a real session
 *  from a file: the shape a Finish of a K1 tour starts from. */
async function listedHostedSession(signed: boolean, withLevel = true) {
  const files = {
    "tour.json": serializeTourManifest(tourOf([pin("already-there")])),
    ...(withLevel ? { [`qr/${LEVEL_ID}.json`]: '{"old":true}' } : {}),
    "content/kept.jpg": "0123456789",
  };
  const options = { wrap: WRAP, version: 3 };
  const fixture = signed
    ? await buildSignedTourFixture(files, await generateFixtureKey(), options)
    : await buildListedTourFixture(files, options);
  const session = await openTourFile(
    new File([fixture.zip], "mytour.zip", { type: "application/zip" }),
  );
  expect(session.integrity.kind).toBe("listed");
  return { fixture, session };
}

/** An in-memory `localStorage` stand-in for the trust records. */
function memoryStorage(): TrustStorage {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
  };
}

describe("the finish continues a listed tour's series, unsigned (K1 milestone review R7)", () => {
  // Why these tests matter: the Finish rewrites tour.json and the level
  // file, so the OLD list and any signature over it no longer match. It
  // used to drop manifest.json altogether - and with it the series id's
  // only home: the next version was a stranger to every phone that knew the
  // series, and a file-opened draft lost its key. Now the list continues:
  // the same series, the next version, the hashes of what the zip really
  // holds. Only the signature goes (K2 re-signs on export), so a phone that
  // knew the signed tour still warns that this copy is not signed.
  it.each([
    ["an unsigned", false],
    ["a signed", true],
  ])(
    "%s tour: the new zip opens as the next version of the same series, unsigned, every file listed",
    async (_label, signed) => {
      const { fixture, session } = await listedHostedSession(signed);
      const { dom, ctx } = await wireFinishable({
        hosted: [pin("already-there")],
        placed: [pin("new-one")],
        session,
      });
      dom.finishButton.click();
      await settle(ctx);
      expect(finishErrorLine(ctx.tourDocument.state())).toBeNull();

      const blob = zipOf(ctx)!.blob;
      const names = await entryNamesOf(blob);
      expect(names).not.toContain(`${WRAP}manifest.sig.json`);
      const next = await openTourFile(
        new File([blob], "mytour.zip", { type: "application/zip" }),
      );
      expect(next.integrity).toMatchObject({
        kind: "listed",
        signature: null,
        manifest: {
          seriesId: fixture.manifest.seriesId,
          version: fixture.manifest.version + 1,
        },
      });
      // Every file the zip holds is listed with its real hash.
      await expect(next.wholeArchiveCheck).resolves.toBe("checked");
      // The draft stays attached: a file is keyed by its series.
      expect(next.archive.url).toBe(session.archive.url);
      await next.close();
      await session.close();
    },
  );

  it("a code new to a wrapped listed tour gets its level inside the tour's folder, where the list names it", async () => {
    const { session } = await listedHostedSession(false, false);
    const { dom, ctx } = await wireFinishable({
      hosted: [pin("already-there")],
      placed: [],
      session,
    });
    dom.finishButton.click();
    await settle(ctx);
    expect(finishErrorLine(ctx.tourDocument.state())).toBeNull();
    const blob = zipOf(ctx)!.blob;
    expect(await entryNamesOf(blob)).toContain(`${WRAP}qr/${LEVEL_ID}.json`);
    const next = await openTourFile(
      new File([blob], "mytour.zip", { type: "application/zip" }),
    );
    expect(next.integrity.kind).toBe("listed");
    await next.close();
    await session.close();
  });

  it("a phone that knew the SIGNED tour at a link warns that the finished copy is not signed", async () => {
    const { session } = await listedHostedSession(true);
    const storage = memoryStorage();
    const link = linkTrustKey("https://host.example/mytour.zip");
    await describeTourTrust({
      integrity: session.integrity,
      sources: [link],
      storage,
      nowMs: 1,
    });
    const { dom, ctx } = await wireFinishable({
      hosted: [pin("already-there")],
      placed: [pin("new-one")],
      session,
    });
    dom.finishButton.click();
    await settle(ctx);
    const next = await openTourFile(
      new File([zipOf(ctx)!.blob], "mytour.zip", {
        type: "application/zip",
      }),
    );
    const lines = await describeTourTrust({
      integrity: next.integrity,
      sources: [link],
      storage,
      nowMs: 2,
    });
    expect(lines.join("\n")).toMatch(/This copy is not signed/);
    await next.close();
    await session.close();
  });

  it("a Finish publishes tour.json version 3, minor 0 (tour editor plan W3; older builds refuse it with 'update the app', D5)", async () => {
    const { dom, ctx } = await wireFinishable({
      hosted: [pin("already-there")],
      placed: [pin("new-one")],
    });
    dom.finishButton.click();
    await settle(ctx);
    const bytes = readStoredEntryBytes(
      new Uint8Array(await zipOf(ctx)!.blob.arrayBuffer()),
      `${WRAP}tour.json`,
    );
    expect(JSON.parse(new TextDecoder().decode(bytes))).toMatchObject({
      version: 5,
      minor: 0,
    });
  });
});

describe("what the finish actually writes into the published zip", () => {
  it("keeps the manifest and the level INSIDE the wrap, adding no root copies", async () => {
    // Why this test matters: the reader derives the wrap when it opens the
    // archive, and the writer reuses that value. Deriving it a second time
    // here is how the two drifted apart once already (PR #435) - and the
    // result is a tour.json at the root of a wrapped zip, which the reader
    // never looks at. The published tour then has no objects at all, and
    // nothing fails visibly to say so.
    const { dom, ctx } = await wireFinishable({
      hosted: [pin("already-there")],
      placed: [pin("new-one")],
    });

    dom.finishButton.click();
    await settle(ctx);

    const rebuilt = zipOf(ctx)?.blob;
    expect(rebuilt, "the finish should have produced a zip").toBeDefined();
    const names = await entryNamesOf(rebuilt!);

    expect(names, "the manifest stays where the reader looks for it").toContain(
      `${WRAP}tour.json`,
    );
    expect(names, "and no second copy appears at the root").not.toContain(
      "tour.json",
    );
    expect(
      names,
      "the measured level overwrites the one already in the wrap",
    ).toContain(`${WRAP}qr/${LEVEL_ID}.json`);
    expect(
      names.filter((n) => n.endsWith(`${LEVEL_ID}.json`)),
      "exactly one level file for this id - a second would go stale on every finish",
    ).toHaveLength(1);
  });

  it("appends without duplicating an id the manifest already carries", async () => {
    // Why this test matters: the serializer REJECTS duplicate ids, so a
    // restored draft object that the hosted manifest already carries makes
    // every finish throw - for as long as the draft stays restored, with
    // no way out from inside the app (M5 review #4). The de-duplication is
    // what prevents that, and until this test nothing covered it in either
    // suite.
    const duplicated = pin("already-there");
    const { dom, ctx } = await wireFinishable({
      hosted: [duplicated],
      placed: [duplicated, pin("genuinely-new")],
    });

    dom.finishButton.click();
    await settle(ctx);

    expect(
      finishErrorLine(ctx.tourDocument.state()),
      "a duplicate id must not make the finish fail",
    ).toBeNull();
    const rebuilt = zipOf(ctx)?.blob;
    expect(rebuilt).toBeDefined();

    const names = await entryNamesOf(rebuilt!);
    expect(names).toContain(`${WRAP}tour.json`);

    // And the manifest the ARCHIVE CARRIES lists each id exactly once.
    // Read from the bytes, not from `ctx.tourDocument`: the in-memory
    // copy is the object the writer built, which this file's header
    // rejects as proof. A finish that de-duplicated its own state while
    // serializing a different list would pass the weaker assertion and
    // ship a zip full of duplicates (PR #465 review).
    const bytes = readStoredEntryBytes(
      new Uint8Array(await rebuilt!.arrayBuffer()),
      `${WRAP}tour.json`,
    );
    expect(bytes, "the archive must carry a manifest").toBeDefined();
    const written = parseTourManifest(
      JSON.parse(new TextDecoder().decode(bytes)),
    );
    const ids = tourObjects(written).map((o) => o.id);
    expect(ids).toEqual(["already-there", "genuinely-new"]);
    expect(
      new Set(ids).size,
      "every id appears exactly once in the PUBLISHED manifest",
    ).toBe(ids.length);
  });
});

/** The manifest the rebuilt ARCHIVE carries, read from its bytes. */
async function publishedManifest(blob: Blob) {
  const bytes = readStoredEntryBytes(
    new Uint8Array(await blob.arrayBuffer()),
    `${WRAP}tour.json`,
  );
  expect(bytes, "the archive must carry a manifest").toBeDefined();
  return withWorldObjects(
    parseTourManifest(JSON.parse(new TextDecoder().decode(bytes))),
  );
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
    createdAtIso: "2026-09-11T00:00:01.000Z",
    geo: { lat: 47.5, lon: 8.7, alt: 400, rotation: [0, 0, 0, 1] },
  };
}

describe("edits and deletions reach the published zip (authoring plan 2026-09-28-0953 §3.4, M4)", () => {
  // Why these tests matter: the finish used to APPEND, skipping ids the
  // manifest already had - so an edit of a hosted pin was silently dropped
  // at Finish, a delete could not be written at all, and nothing could
  // take a deleted photo's jpg out of the archive.

  it("replaces an edited hosted object in place, keeping its position in the list", async () => {
    const edited: TourObject = { ...pin("b"), caption: "the new text" };
    const { dom, ctx } = await wireFinishable({
      hosted: [pin("a"), pin("b"), pin("c")],
      placed: [edited],
    });
    dom.finishButton.click();
    await settle(ctx);
    expect(finishErrorLine(ctx.tourDocument.state())).toBeNull();
    const written = await publishedManifest(zipOf(ctx)!.blob);
    expect(written.objects.map((o) => o.id)).toEqual(["a", "b", "c"]);
    expect(written.objects[1]).toMatchObject({
      id: "b",
      caption: "the new text",
    });
    // The edit is in the zip, so it leaves the list of work to write.
    expect(ctx.tourDocument.entries()).toEqual([]);
  });

  it("drops a deleted object and takes a deleted photo's jpg out of the archive", async () => {
    const { dom, ctx } = await wireFinishable({
      hosted: [pin("a"), photo("gone"), photo("kept")],
      hostedContent: [
        { path: `${WRAP}content/gone.jpg`, data: "gone" },
        { path: `${WRAP}content/kept.jpg`, data: "kept" },
      ],
      placed: [],
      deleted: ["gone", "a"],
    });
    dom.finishButton.click();
    await settle(ctx);
    expect(finishErrorLine(ctx.tourDocument.state())).toBeNull();
    const blob = zipOf(ctx)!.blob;
    const written = await publishedManifest(blob);
    expect(written.objects.map((o) => o.id)).toEqual(["kept"]);
    const names = await entryNamesOf(blob);
    expect(names).not.toContain(`${WRAP}content/gone.jpg`);
    expect(names).toContain(`${WRAP}content/kept.jpg`);
    // Applied: the next Finish has nothing left to delete.
    expect(ctx.tourDocument.deleted()).toEqual([]);
  });
});

describe("a finished photo keeps its bytes for its preview (code book plan M2)", () => {
  // Why this test matters: the Finish takes a photo out of the page's work,
  // while the HOSTED zip does not carry its bytes until the creator uploads
  // the rebuilt one. The Finish hands the bytes to the previews; without
  // that, the next visit's preview asks the hosted zip, finds nothing, and
  // the photo is gone from the scene. Node cannot decode a texture, but the
  // zip read happens before any decode, so it is what this test watches
  // (the sampled mutant "finished photo bytes dropped" was a known gap).
  it("renders the next visit's preview from the kept bytes, not the hosted zip", async () => {
    const zipReads: string[] = [];
    const scene = new Group();
    const { dom, ctx, setup } = await wireFinishable({
      hosted: [pin("a")],
      placed: [],
      seamsExtras: {
        getScene: () => scene,
        getArWorldGroup: () => null,
        createLabel: () => ({
          object: new Object3D(),
          dispose: () => undefined,
        }),
      },
      sessionExtras: {
        loadContentEntry: (name: string) => {
          zipReads.push(name);
          return Promise.resolve(new Blob([]));
        },
      },
    });
    ctx.tourDocument.place(
      photo("new"),
      { blob: new Blob(["jpg"]) },
      "a photo",
    );
    dom.finishButton.click();
    await settle(ctx);
    expect(finishErrorLine(ctx.tourDocument.state())).toBeNull();
    // Written, so it left the list of work to write.
    expect(ctx.tourDocument.entries()).toEqual([]);
    setup.beginAuthorVisit();
    // Until the preview landed (a hosted photo is drawn in its station's
    // frame, a few awaits deep), bounded; its bytes were read by then.
    for (let i = 0; i < 50 && !ctx.placedPreviews.has("new"); i += 1) {
      await Promise.resolve();
    }
    expect(zipReads).toEqual([]);
    // The positive control (M2 review #6): the preview WAS rendered, so the
    // empty list above is not a preview that was never attempted.
    expect(ctx.placedPreviews.has("new")).toBe(true);
  });
});

describe("the rebuilt zip's name (Drive replace plan §2 decision 3)", () => {
  // Why this matters: Drive offers "Replace" only when the uploaded file has
  // the SAME name as the one in Drive, and a Drive link carries no name -
  // the host's content-disposition does. A wrong name uploads a silent
  // second file, and the printed code keeps pointing at the old one.
  it("takes the name the host sent", async () => {
    const { dom, ctx } = await wireFinishable({
      hosted: [],
      placed: [],
      hostedName: "Altstadt Tour.zip",
    });
    dom.finishButton.click();
    await settle(ctx);
    expect(zipOf(ctx)?.filename).toBe("Altstadt Tour.zip");
  });

  it("falls back to the name in the link without one", async () => {
    const { dom, ctx } = await wireFinishable({ hosted: [], placed: [] });
    dom.finishButton.click();
    await settle(ctx);
    expect(zipOf(ctx)?.filename).toBe("mytour.zip");
  });
});

describe("a tour closed while the finish ends the AR session", () => {
  it("does not reveal the closed tour's finish block", async () => {
    // Why this matters (DEC-A3, found by the Drive replace milestone review
    // #7): every other await in the finish re-checks that its tour is still
    // open, but the one that ends the AR session did not. A close in that
    // window hid the block (resetFinishStep) and the finish then showed it
    // again - the closed tour's disabled button, on the page of whatever
    // opens next.
    const { dom, ctx } = await wireFinishable({
      hosted: [],
      placed: [],
      onDisable: (c) => {
        c.session = null;
      },
    });
    dom.finishBlock.hidden = true;
    dom.finishButton.click();
    await settle(ctx);
    for (let i = 0; i < 20; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(dom.finishBlock.hidden).toBe(true);
  });
});

describe("the Finish's status on the panel: running, progress, failure", () => {
  // Why these tests matter: the Finish's status (running, its progress
  // line, its failure) is read by the status line, the AR button's Done,
  // the object list, the placement buttons and the measuring. They pin
  // what a creator sees through the panel alone, so the status can move
  // between holders (session fields, the document's save status) with the
  // same tests green on both sides.

  /** An archive read held until `release`: the Finish waits in "reading". */
  function heldArchive(blob: () => Blob): {
    extras: Record<string, unknown>;
    release: () => void;
  } {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    return {
      extras: { readWholeArchive: () => held.then(blob) },
      release: () => {
        release();
      },
    };
  }

  /** Let the Finish's continuation and its save settle. */
  async function turns(): Promise<void> {
    for (let i = 0; i < 20; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  it("leads the status line with its progress while it runs, through re-renders, and starts no second Finish", async () => {
    let archive: Blob = new Blob([]);
    const hold = heldArchive(() => archive);
    const { dom, ctx, setup } = await wireFinishable({
      hosted: [],
      placed: [pin("new-one")],
      sessionExtras: hold.extras,
    });
    const size = (ctx.session as unknown as { archive: { size: number } })
      .archive.size;
    archive = await hostedArchive([]);
    dom.finishButton.click();
    const reading = FINISH_LABELS.reading(size);
    expect(dom.status.textContent).toBe(reading);
    expect(dom.finishButton.disabled).toBe(true);
    // Every store dispatch re-renders the readout: the progress stays.
    setup.renderAuthorReadout();
    expect(dom.status.textContent).toBe(reading);
    // Done in AR while it runs starts nothing.
    expect(setup.finishNow()).toBe(false);
    hold.release();
    await vi.waitFor(() => {
      expect(dom.status.textContent).not.toBe(reading);
    });
    expect(dom.status.textContent).not.toMatch(/Finishing failed/);
  });

  it("keeps a failure that came after the zip was made and handed over, until the next tap", async () => {
    // The zip a failed Finish made is still saved off AR; that hand-over
    // must not take the failure back: the failure stays on the panel until
    // a tap that starts a Finish. The retry button shows only while a
    // Finish could start: with every change in the zip already, a retry
    // would have nothing to write.
    const saves: string[] = [];
    let failures = 1;
    const status: { set?: (value: string) => void } = {};
    const { dom, setup, arStatus } = await wireFinishable({
      hosted: [],
      placed: [pin("new-one")],
      onDisable: () => {
        if (failures === 0) return;
        failures -= 1;
        status.set?.("ready"); // the session is down, then the end throws
        throw new Error("the session would not end cleanly");
      },
      seamsExtras: {
        downloadZip: (_blob: Blob, filename: string) => {
          saves.push(filename);
          return Promise.resolve(true);
        },
      },
    });
    status.set = (value) => {
      arStatus.value = value;
    };
    const failed = FINISH_LABELS.failed("the session would not end cleanly");
    dom.finishButton.click();
    await vi.waitFor(() => {
      expect(saves).toHaveLength(1);
    });
    await turns();
    expect(dom.status.textContent).toBe(failed);
    setup.renderAuthorReadout();
    expect(dom.status.textContent).toBe(failed);
    // The zip already carries every change: no retry is offered, and the
    // failure line stands.
    expect(dom.finishButton.hidden).toBe(true);
    // A desk edit makes a Finish possible again: the retry comes back, and
    // the tap that starts it clears the failure.
    expect(setup.renameTour("Renamed")).toBeNull();
    setup.renderAuthorReadout();
    expect(dom.status.textContent).toBe(failed);
    expect(dom.finishButton.hidden).toBe(false);
    expect(dom.finishButton.disabled).toBe(false);
    dom.finishButton.click();
    expect(dom.status.textContent).not.toBe(failed);
    await vi.waitFor(() => {
      expect(saves).toHaveLength(2);
    });
    await turns();
    expect(dom.status.textContent).not.toMatch(/Finishing failed/);
  });

  it("stays running when its tour closes until it ends, and then reports no failure", async () => {
    let archive: Blob = new Blob([]);
    const hold = heldArchive(() => archive);
    const { dom, ctx, setup } = await wireFinishable({
      hosted: [],
      placed: [pin("new-one")],
      sessionExtras: hold.extras,
    });
    const size = (ctx.session as unknown as { archive: { size: number } })
      .archive.size;
    archive = await hostedArchive([]);
    dom.finishButton.click();
    const reading = FINISH_LABELS.reading(size);
    // The tour closes as `archive-open.ts` closes it: no session, the
    // document back to no tour.
    ctx.session = null;
    ctx.tourDocument.close();
    setup.renderAuthorReadout();
    expect(dom.status.textContent).toBe(reading);
    expect(setup.finishNow()).toBe(false);
    hold.release();
    await vi.waitFor(() => {
      expect(dom.status.textContent).not.toBe(reading);
    });
    await turns();
    expect(dom.status.textContent).not.toMatch(/Finishing failed/);
  });
});

describe("the troubleshooting recording's log of the finish", () => {
  it("records the manifest the rebuilt zip carries", async () => {
    // Why this test matters (authoring recording plan 2026-09-28-0953,
    // M1a): the Finish is what a troubleshooting session is usually about
    // ("the note is not where I put it"), so the recording must hold what
    // the finish WROTE. (That the tour zip never carries the recording is
    // pinned end to end, with a recording running, in ar-mode.spec.js.)
    const { dom, ctx, dispatched } = await wireFinishable({
      hosted: [pin("already-there")],
      placed: [pin("new-one")],
    });

    dom.finishButton.click();
    await settle(ctx);

    const finished = dispatched.filter(
      (a) => (a as { type: string }).type === "tourAuthoring/finished",
    ) as {
      payload: { levelId: string; manifest: TourManifest };
    }[];
    expect(finished).toHaveLength(1);
    expect(finished[0]!.payload.levelId).toBe(LEVEL_ID);
    expect(tourObjects(finished[0]!.payload.manifest).map((o) => o.id)).toEqual(
      ["already-there", "new-one"],
    );
  });

  // Why this test matters (code book plan §3, M4 milestone review #6): a
  // Finish writes every changed code, but its log named only the code in
  // hand - which may not even be among the levels written. A replay of a
  // "the code is in the wrong place" report needs every level it wrote.
  it("lists every level the Finish wrote in its log", async () => {
    const { dom, ctx, setup, dispatched } = await wireFinishable({
      hosted: [],
      placed: [pin("new-one")],
    });
    // The page reads the book (the first code enters it), then a second
    // code is taken: the hand holds it.
    setup.renderAuthorReadout();
    setup.codes.setInHand({ id: "secondcode01", json: '{"measured":2}' }, null);

    dom.finishButton.click();
    await settle(ctx);

    const finished = dispatched.filter(
      (a) => (a as { type: string }).type === "tourAuthoring/finished",
    ) as { payload: { levelId: string; levelIds: string[] } }[];
    expect(finished).toHaveLength(1);
    expect(finished[0]!.payload.levelId).toBe("secondcode01");
    expect(finished[0]!.payload.levelIds).toEqual([LEVEL_ID, "secondcode01"]);
  });
});

describe("the finish settles the AR visit still running (authoring plan 2026-09-28-0953 §3.2, M2c)", () => {
  // Why these tests matter: a Finish tapped inside AR writes the zip
  // BEFORE the session ends, so the session-end settle comes too late for
  // the zip. The visit is settled at the tap instead - and then must not be
  // settled again a moment later, or the draft's level would differ from
  // the one just written and the draft would be offered again after upload.
  // The geodesy is licence-gated; building a store activates it, as the
  // page does at boot.
  createTourViewerStore();
  const END = new Matrix4()
    .compose(
      new Vector3(4, 400, -3),
      new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 6),
      new Vector3(1, 1, 1),
    )
    .toArray();

  it("writes the objects placed in the running visit with their settled geo", async () => {
    const { dom, ctx, dispatched } = await wireFinishable({
      hosted: [],
      placed: [],
      alignment: END,
      placedInVisit: [{ object: pin("in-visit"), local: [2, 0, -1] }],
    });

    dom.finishButton.click();
    await settle(ctx);

    const types = dispatched.map((a) => (a as { type: string }).type);
    expect(types.indexOf("tourAuthoring/settled")).toBeLessThan(
      types.indexOf("tourAuthoring/finished"),
    );
    const finished = dispatched.find(
      (a) => (a as { type: string }).type === "tourAuthoring/finished",
    ) as { payload: { manifest: TourManifest } };
    const written = tourObjects(finished.payload.manifest)[0]!;
    const expected = new Vector3(2, 0, -1).applyMatrix4(
      new Matrix4().fromArray(END),
    );
    const at = objectPoseNue(written.geo, { lat: 47.5, lon: 8.7 }).positionNue;
    expect(new Vector3(...at).distanceTo(expected)).toBeLessThan(1e-3);
  });

  it("does not settle the same visit again when its session then ends", async () => {
    const { dom, ctx, setup, dispatched } = await wireFinishable({
      hosted: [],
      placed: [],
      alignment: END,
      placedInVisit: [{ object: pin("in-visit"), local: [2, 0, -1] }],
    });
    // The code was measured in this visit, so a second settle would
    // re-mint it - which is exactly what must not happen after the zip.
    setup.codes.setInHand(setup.codes.inHand(), {
      levelId: LEVEL_ID,
      text: "https://example.test/code",
      odomPose: { position: [0, 1.5, -1], rotation: [0, 0, 0, 1] },
      sizeM: 0.16,
      visit: 0,
    });

    dom.finishButton.click();
    await settle(ctx);
    const level = setup.codes.inHand();
    setup.endAuthorVisit();

    const settles = dispatched.filter(
      (a) => (a as { type: string }).type === "tourAuthoring/settled",
    );
    expect(settles).toHaveLength(1);
    expect(setup.codes.inHand()).toEqual(level);
  });
});

describe("the finish writes no debug camera captures", () => {
  // Why these tests matter: the walk's camera captures are debug data, not
  // the tour's content. The open baked them into stations once and the
  // Finish wrote them into tour.json, so every visitor's copy published
  // them; a visitor no longer shows them either. The Finish must write
  // none - for a recording, and for a tour.json that carried them - and
  // replay nothing. (This block pinned that the Finish wrote the baked
  // spots, baked once, and finished without them when the bake declined
  // or the read failed; those cases went with the bake.)
  createTourViewerStore();
  const FIXTURE = new URL(
    "../../GpsPlusSlamJs_PhysicsDemo/playwright-tests/fixtures/sample-recording.zip",
    import.meta.url,
  );

  async function recordingExtras(odomCoordVersion = 5) {
    if (!existsSync(FIXTURE)) {
      throw new Error("creator-finish: the shared sample-recording.zip moved");
    }
    const bytes = new Uint8Array(readFileSync(FIXTURE));
    const actions = (await loadActionsFromZip(bytes)).map((e) => e.action);
    const images = Array.from(
      { length: 6 },
      (_, i) => `images/frame-${String(i + 1).padStart(6, "0")}.jpg`,
    );
    let replays = 0;
    return {
      extras: {
        hasRecording: true,
        entries: [
          { filename: `${WRAP}tour.json` },
          { filename: `${WRAP}qr/${LEVEL_ID}.json` },
          ...images.map((filename) => ({ filename, isImage: true })),
        ],
        loadSessionMeta: () => Promise.resolve({ odomCoordVersion }),
        loadRecordingActions: () => {
          replays += 1;
          return Promise.resolve(actions);
        },
      },
      replays: () => replays,
    };
  }

  async function writtenManifest(
    ctx: FinishSession,
  ): Promise<Record<string, unknown>> {
    const bytes = readStoredEntryBytes(
      new Uint8Array(await zipOf(ctx)!.blob.arrayBuffer()),
      `${WRAP}tour.json`,
    );
    return JSON.parse(new TextDecoder().decode(bytes)) as Record<
      string,
      unknown
    >;
  }

  it("writes no captures for a tour that carries a recording, and replays nothing", async () => {
    const recording = await recordingExtras();
    const { dom, ctx } = await wireFinishable({
      hosted: [],
      placed: [pin("new-one")],
      sessionExtras: recording.extras,
    });
    dom.finishButton.click();
    await settle(ctx);
    expect(finishErrorLine(ctx.tourDocument.state())).toBeNull();
    const written = await writtenManifest(ctx);
    expect(written).toMatchObject({ version: 5, minor: 0 });
    expect(written).not.toHaveProperty("captureSpots");
    // One station: the pin's. None for a frame.
    expect(parseTourManifest(written).stations).toHaveLength(1);
    expect("captureSpots" in (ctx.tourDocument.manifest() ?? {})).toBe(false);
    expect(recording.replays()).toBe(0);
  });

  // (A test that the Finish dropped the captures a tour.json carried, and
  // the station only they kept, stood here. The field is gone from the
  // format: the framework's reader ignores it, so no document holds it and
  // the station is the tour's like any other - `tour-document.test.ts`
  // opens such a file.)
});

describe("the published copy carries only what visitors need (scan-pass plan S1, S-D10)", () => {
  // Why these tests matter: the hosted zip is what every visitor downloads.
  // The Finish leaves the creator's walk out of it - the action stream,
  // session.json and every frame - unless the switch keeps it. Both
  // halves matter: a walk shipped to visitors costs them megabytes and
  // publishes the creator's timestamped route; a walk left out of the
  // only copy a creator keeps is gone. The walk is saved apart from the
  // tour now ("Save the debug data", M2 of the debug-captures plan, E2), so
  // the switch starts unticked: a copy carries the walk only when the
  // creator asks (for a co-author). It started ticked whenever the file
  // carried a walk in M1, and before that only when the recorded photos
  // could not be placed.
  createTourViewerStore();
  const FIXTURE = new URL(
    "../../GpsPlusSlamJs_PhysicsDemo/playwright-tests/fixtures/sample-recording.zip",
    import.meta.url,
  );
  const FRAMES = Array.from(
    { length: 6 },
    (_, i) => `images/frame-${String(i + 1).padStart(6, "0")}.jpg`,
  );
  const WALK = ["session.json", "actions/000001.json", ...FRAMES];
  // A file of the creator's own that no viewer reads: never the walk.
  const README = `${WRAP}README.txt`;

  /** `keepScan`: the creator's tick, or "default" to finish with the
   *  switch as the page sets it for the open tour. */
  async function wireRecordingTour(
    keepScan: boolean | "default",
    odomCoordVersion = 5,
    walk: readonly string[] = WALK,
  ) {
    const bytes = new Uint8Array(readFileSync(FIXTURE));
    const actions = (await loadActionsFromZip(bytes)).map((e) => e.action);
    const wired = await wireFinishable({
      hosted: [],
      placed: [pin("new-one")],
      hostedContent: [...walk, README].map((path) => ({ path, data: "x" })),
      sessionExtras: {
        hasRecording: true,
        entries: [
          { filename: `${WRAP}tour.json` },
          { filename: `${WRAP}qr/${LEVEL_ID}.json` },
          ...[...walk, README].map((filename) => ({
            filename,
            isImage: filename.endsWith(".jpg"),
          })),
        ],
        loadSessionMeta: () => Promise.resolve({ odomCoordVersion }),
        loadRecordingActions: () => Promise.resolve(actions),
      },
    });
    // The page renders once the open settled; the creator ticks after.
    wired.setup.renderAuthorReadout();
    if (keepScan !== "default") wired.dom.keepScanInput.checked = keepScan;
    wired.dom.finishButton.click();
    await settle(wired.ctx);
    return wired;
  }

  it("leaves the walk out by default for a file that carries one, frames and all", async () => {
    // Changed expectation (M2 of the debug-captures plan, E2): the switch
    // started ticked for such a file in M1, so the default copy kept the
    // walk. It starts unticked now, since the walk is saved apart.
    const { ctx, dom } = await wireRecordingTour("default");
    expect(dom.keepScanInput.checked).toBe(false);
    expect(finishErrorLine(ctx.tourDocument.state())).toBeNull();
    const names = await entryNamesOf(zipOf(ctx)!.blob);
    expect(names.filter((n) => WALK.includes(n))).toEqual([]);
    expect(names).toContain(`${WRAP}tour.json`);
    expect(names).toContain(`${WRAP}qr/${LEVEL_ID}.json`);
    expect(names).toContain(README);
    // Whatever the walk's era: an old one starts unticked the same.
    const old = await wireRecordingTour("default", 3);
    expect(old.dom.keepScanInput.checked).toBe(false);
  });

  it("leaves the whole walk out when the creator unticks the switch, frames and all, and says so", async () => {
    // The page's later renders (the Finish renders too) keep the untick.
    const { ctx, dom } = await wireRecordingTour(false);
    expect(finishErrorLine(ctx.tourDocument.state())).toBeNull();
    const names = await entryNamesOf(zipOf(ctx)!.blob);
    // No frame stays: none is the tour's content.
    expect(names.filter((n) => WALK.includes(n))).toEqual([]);
    // A first version dropped every file a visitor does not read, which
    // would have taken a creator's README or licence out of the copy.
    expect(names).toContain(README);
    // The creator is told, because the hosted file may be their only copy,
    // and where to save it apart. (Changed words, M2 of the debug-captures
    // plan: it said "the walk recording" and to keep the original zip.)
    expect(dom.finishStatus.textContent).toContain("leaves out the debug data");
    expect(dom.finishStatus.textContent).toContain("Save the debug data");
    // (It also said the recorded photos could not be placed; nothing
    // places them now, so nothing says so.)
    expect(dom.finishStatus.textContent).not.toContain("photos");
  });

  // (A test that a walk placing nothing was left out without a word about
  // photos stood here: every walk is now just the walk, which the two
  // tests above cover, ticked and unticked.)

  it("offers the debug data the Finish left out, built from the bytes it read, and hands it over on a tap", async () => {
    // Why (M2 of the debug-captures plan, steps 3 and 8): the
    // tour file the creator puts at the link leaves the walk out, so the
    // Done step offers it as a file of its own - from the Finish's own
    // bytes: a link's tour read again after a replace on Drive is another
    // file. The tour is read once, by the Finish.
    const bytes = new Uint8Array(readFileSync(FIXTURE));
    const actions = (await loadActionsFromZip(bytes)).map((e) => e.action);
    let reads = 0;
    const handed: { blob: Blob; filename: string }[] = [];
    const wired = await wireFinishable({
      hosted: [],
      placed: [pin("new-one")],
      hostedContent: [...WALK, README].map((path) => ({ path, data: "x" })),
      hostedName: "castle.zip",
      seamsExtras: {
        downloadZip: (blob: Blob, filename: string) => {
          handed.push({ blob, filename });
          return Promise.resolve(true);
        },
      },
      sessionExtras: {
        hasRecording: true,
        entries: [
          { filename: `${WRAP}tour.json` },
          { filename: `${WRAP}qr/${LEVEL_ID}.json` },
          ...[...WALK, README].map((filename) => ({
            filename,
            isImage: filename.endsWith(".jpg"),
          })),
        ],
        loadSessionMeta: () => Promise.resolve({ odomCoordVersion: 5 }),
        loadRecordingActions: () => Promise.resolve(actions),
      },
    });
    const session = wired.ctx.session as unknown as {
      readWholeArchive: () => Promise<Blob>;
    };
    const read = session.readWholeArchive.bind(session);
    session.readWholeArchive = () => {
      reads += 1;
      return read();
    };
    wired.setup.renderAuthorReadout();
    expect(wired.dom.debugSave.hidden).toBe(true);
    wired.dom.finishButton.click();
    await settle(wired.ctx);
    expect(finishErrorLine(wired.ctx.tourDocument.state())).toBeNull();
    // The tour zip the Finish saved (by itself) leaves the walk out ...
    expect(handed).toHaveLength(1);
    const tourNames = await entryNamesOf(handed[0]!.blob);
    expect(tourNames.filter((n) => WALK.includes(n))).toEqual([]);
    // ... and the Done step offers the walk as the debug data.
    expect(wired.dom.debugSave.hidden).toBe(false);
    wired.dom.debugSaveButton.click();
    for (let i = 0; i < 200 && handed.length < 2; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(handed).toHaveLength(2);
    expect(handed[1]!.filename).toBe("castle-debug.zip");
    const bundleNames = await entryNamesOf(handed[1]!.blob);
    expect(bundleNames.filter((n) => WALK.includes(n)).sort()).toEqual(
      [...WALK].sort(),
    );
    expect(bundleNames).toContain("debug-bundle.json");
    // It names the tour by the id the Finish wrote (r901 review #2): the
    // one name that survives a rename and a retitle.
    const writtenId = zipOf(wired.ctx)?.written.tourId;
    expect(writtenId).toMatch(/^[0-9a-f]{32}$/);
    expect(
      JSON.parse(
        await (
          await readZipBlobEntry(handed[1]!.blob, "debug-bundle.json")
        ).text(),
      ),
    ).toMatchObject({ tourId: writtenId });
    expect(bundleNames).not.toContain(README);
    expect(bundleNames).not.toContain(`${WRAP}tour.json`);
    // Read once, by the Finish: the bundle is never read from the tour.
    expect(reads).toBe(1);
    // The tour closes: the offer goes with it.
    wired.setup.resetFinishStep();
    expect(wired.dom.debugSave.hidden).toBe(true);
  });

  it("forgets the creator's tick with the tour it was given for", async () => {
    // Why (S1 milestone review #9): a "keep the walk" for one tour must not
    // silently apply to the next tour's Finish.
    const { dom, setup } = await wireRecordingTour(true);
    setup.resetFinishStep();
    expect(dom.keepScanInput.checked).toBe(false);
  });

  it("keeps the walk when the creator asks for it", async () => {
    const { ctx, dom } = await wireRecordingTour(true);
    const names = await entryNamesOf(zipOf(ctx)!.blob);
    expect(names.filter((n) => WALK.includes(n)).sort()).toEqual(
      [...WALK].sort(),
    );
    expect(dom.finishStatus.textContent).not.toContain(
      "leaves out the debug data",
    );
  });

  it("offers the choice only for a tour that carries something visitors never read", async () => {
    // On the page, before AR (UI round 1, U2): never over the camera.
    const plain = await wireFinishable({
      hosted: [],
      placed: [],
      arStatus: "ready",
    });
    plain.setup.renderAuthorReadout();
    expect(plain.dom.keepScanRow.hidden).toBe(true);
    const withWalk = await wireFinishable({
      hosted: [],
      placed: [],
      hostedContent: [{ path: "actions/000001.json", data: "x" }],
      arStatus: "ready",
    });
    withWalk.setup.renderAuthorReadout();
    expect(withWalk.dom.keepScanRow.hidden).toBe(false);
    // A recording: its frames are the walk too, and the choice is offered.
    const unbaked = await wireFinishable({
      hosted: [],
      placed: [],
      hostedContent: [
        { path: "session.json", data: "{}" },
        { path: "actions/000001.json", data: "[]" },
        { path: "images/frame-000001.jpg", data: "x" },
      ],
      arStatus: "ready",
    });
    unbaked.setup.renderAuthorReadout();
    expect(unbaked.dom.keepScanRow.hidden).toBe(false);
    // In AR it is gone: the Finish there reads it.
    withWalk.arStatus.value = "running";
    withWalk.setup.renderAuthorReadout();
    expect(withWalk.dom.keepScanRow.hidden).toBe(true);
  });
});

describe("the save cannot be forgotten (UI round 1, U2)", () => {
  // Why these tests matter (owner decision 2026-10-06): the creator's work
  // reaches visitors only once the rebuilt file is SAVED and uploaded.
  // Leaving with an unsaved file asks first; a delivered save stops asking;
  // a session ended without Finish (the back gesture) makes Finish say what
  // is waiting.
  /** Let the Finish's own save, and a tap's, settle. */
  async function saved(): Promise<void> {
    for (let i = 0; i < 20; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  // Why (the 2026-10-08 field test, F4; owner decision D-F4a): the owner
  // ended a visit with only the troubleshooting recording on the phone -
  // the tour zip waited on a button they did not see. The Finish now saves
  // it by itself, once, under the hosted file's name.
  it("saves the rebuilt file by itself at Finish, and stops asking once it is saved", async () => {
    const saves: { blob: Blob; filename: string }[] = [];
    const { dom, ctx, setup } = await wireFinishable({
      hosted: [],
      placed: [pin("new-one")],
      seamsExtras: {
        downloadZip: (blob: Blob, filename: string) => {
          saves.push({ blob, filename });
          return Promise.resolve(true);
        },
      },
    });
    // No draft was ever opened here, so the placed pin waits in memory
    // only: leaving asks until a save delivers the rebuilt file.
    expect(setup.leaveNeedsConfirm()).toBe(true);
    dom.replaceHelp.hidden = true; // as the page starts
    dom.finishButton.click();
    await settle(ctx);
    await saved();
    expect(saves).toHaveLength(1);
    expect(saves[0]!.blob).toBe(zipOf(ctx)?.blob);
    expect(saves[0]!.filename).toBe(zipOf(ctx)?.filename);
    expect(zipOf(ctx)?.delivered).toBe(true);
    expect(setup.leaveNeedsConfirm()).toBe(false);
    expect(dom.finishStatus.textContent).toContain(
      FINISH_LABELS.saved(zipOf(ctx)!.filename),
    );
    expect(dom.replaceHelp.hidden).toBe(false);
    expect(dom.downloadButton.textContent).toBe(FINISH_LABELS.saveAgain);
  });

  // Why (polish round M2, B9): the owner asked for a completion page of
  // its own - the saved status and the host's replace steps - instead of
  // the result appearing at the bottom of the AR step.
  it("lands on step 6, the completion step, once the session has ended", async () => {
    const opened: string[] = [];
    const { dom, ctx } = await wireFinishable({
      hosted: [],
      placed: [pin("new-one")],
      onOpenStep: (step) => opened.push(step),
    });
    dom.finishButton.click();
    await settle(ctx);
    expect(opened).toEqual(["done"]);
    expect(dom.finishBlock.hidden).toBe(false);
  });

  // Why (async-UI rule; D-F4b): a save that did not go through says so,
  // keeps the leave question, and the one button saves again the same way.
  it("says when the save did not go through, keeps asking, and saves again from the button", async () => {
    let outcome = false;
    let calls = 0;
    const { dom, ctx, setup } = await wireFinishable({
      hosted: [],
      placed: [pin("new-one")],
      seamsExtras: {
        downloadZip: () => {
          calls += 1;
          return Promise.resolve(outcome);
        },
      },
    });
    dom.replaceHelp.hidden = true; // as the page starts
    dom.finishButton.click();
    await settle(ctx);
    await saved();
    expect(calls).toBe(1);
    expect(dom.finishStatus.textContent).toContain(FINISH_LABELS.notSaved);
    expect(setup.leaveNeedsConfirm()).toBe(true);
    expect(dom.downloadButton.disabled).toBe(false);
    expect(dom.downloadButton.textContent).toBe(FINISH_LABELS.saveAgain);
    expect(dom.replaceHelp.hidden).toBe(true);
    outcome = true;
    dom.downloadButton.click();
    expect(dom.downloadButton.textContent).toBe(FINISH_LABELS.saving);
    await saved();
    expect(calls).toBe(2);
    expect(zipOf(ctx)?.delivered).toBe(true);
    expect(setup.leaveNeedsConfirm()).toBe(false);
    expect(dom.replaceHelp.hidden).toBe(false);
  });

  // Why (PR #439 review #3, kept): the replace steps are earned by a save
  // that delivered; a later save that did not go through takes nothing
  // back - they are the flow's last instruction.
  it("keeps the replace steps when a later save does not go through", async () => {
    let outcome = true;
    const { dom, ctx } = await wireFinishable({
      hosted: [],
      placed: [pin("new-one")],
      seamsExtras: { downloadZip: () => Promise.resolve(outcome) },
    });
    dom.replaceHelp.hidden = true; // as the page starts
    dom.finishButton.click();
    await settle(ctx);
    await saved();
    expect(dom.replaceHelp.hidden).toBe(false);
    outcome = false;
    dom.downloadButton.click();
    await saved();
    expect(dom.finishStatus.textContent).toContain(FINISH_LABELS.notSaved);
    expect(dom.replaceHelp.hidden).toBe(false);
  });

  // Why (async-UI rule): a save that throws reports it, and the button
  // stays live for another try.
  it("reports a save that failed, and leaves the button to try again", async () => {
    const { dom, ctx, setup } = await wireFinishable({
      hosted: [],
      placed: [pin("new-one")],
      seamsExtras: {
        downloadZip: () => Promise.reject(new Error("disk full")),
      },
    });
    dom.replaceHelp.hidden = true; // as the page starts
    dom.finishButton.click();
    await settle(ctx);
    await saved();
    expect(dom.finishStatus.textContent).toContain("disk full");
    expect(dom.downloadButton.disabled).toBe(false);
    expect(setup.leaveNeedsConfirm()).toBe(true);
  });

  // Why (F4 milestone review #1): a Finish that made the zip and then
  // failed - here the AR session's end rejects - must still save it; the
  // block used to appear with a disabled button and a line saying the zip
  // was being saved, with no way to save it.
  it("saves the zip it made when the Finish fails afterwards", async () => {
    const saves: string[] = [];
    const status = { value: "running" };
    const { dom, ctx, arStatus } = await wireFinishable({
      hosted: [],
      placed: [pin("new-one")],
      onDisable: () => {
        status.value = "ready"; // the session is down, then the end throws
        throw new Error("the session would not end cleanly");
      },
      seamsExtras: {
        downloadZip: (_blob: Blob, filename: string) => {
          saves.push(filename);
          return Promise.resolve(true);
        },
      },
    });
    Object.defineProperty(status, "value", {
      get: () => arStatus.value,
      set: (v: string) => {
        arStatus.value = v;
      },
    });
    dom.finishButton.click();
    await settle(ctx);
    await saved();
    expect(finishErrorLine(ctx.tourDocument.state())).not.toBeNull();
    expect(saves).toHaveLength(1);
    expect(dom.finishBlock.hidden).toBe(false);
    expect(dom.downloadButton.disabled).toBe(false);
    expect(dom.finishStatus.textContent).toContain(
      FINISH_LABELS.saved(zipOf(ctx)!.filename),
    );
  });

  // ...and with the session still running after that failure, the zip is
  // offered on the button instead: no download inside an AR session.
  it("offers the zip it made on the button when the session is still running", async () => {
    let saves = 0;
    const { dom, ctx } = await wireFinishable({
      hosted: [],
      placed: [pin("new-one")],
      onDisable: () => {
        throw new Error("the session would not end");
      },
      seamsExtras: {
        downloadZip: () => {
          saves += 1;
          return Promise.resolve(true);
        },
      },
    });
    dom.finishButton.click();
    await settle(ctx);
    await saved();
    expect(saves).toBe(0);
    expect(dom.downloadButton.disabled).toBe(false);
    expect(dom.finishStatus.textContent).toContain(FINISH_LABELS.notSaved);
    expect(dom.finishStatus.textContent).not.toMatch(/being saved/);
  });

  // Why (F4 milestone review #4a; async-UI rule): while the Finish's own
  // save runs, the button is busy and the line says the zip is being saved.
  it("shows the save in progress until it settles", async () => {
    let release: (delivered: boolean) => void = () => undefined;
    const { dom, ctx } = await wireFinishable({
      hosted: [],
      placed: [pin("new-one")],
      seamsExtras: {
        downloadZip: () =>
          new Promise<boolean>((resolve) => {
            release = resolve;
          }),
      },
    });
    dom.finishButton.click();
    await settle(ctx);
    await saved();
    expect(dom.downloadButton.disabled).toBe(true);
    expect(dom.downloadButton.textContent).toBe(FINISH_LABELS.saving);
    expect(dom.finishStatus.textContent).toMatch(/being saved to this phone/);
    release(true);
    await saved();
    expect(dom.downloadButton.disabled).toBe(false);
    expect(dom.finishStatus.textContent).toContain("Saved as");
  });

  // Why (F4 milestone review #4c; D-F4b): a phone that could share still
  // saves - an automatic save has no fresh tap, which a share sheet needs.
  it("saves, never shares, on a phone that could share", async () => {
    let shared = 0;
    let downloads = 0;
    const { dom, ctx } = await wireFinishable({
      hosted: [],
      placed: [pin("new-one")],
      seamsExtras: {
        canShareZip: () => true,
        shareOrDownloadZip: () => {
          shared += 1;
          return Promise.resolve({ route: "share", delivered: true });
        },
        downloadZip: () => {
          downloads += 1;
          return Promise.resolve(true);
        },
      },
    });
    dom.finishButton.click();
    await settle(ctx);
    await saved();
    dom.downloadButton.click();
    await saved();
    expect(downloads).toBe(2);
    expect(shared).toBe(0);
  });

  // Why (F4 milestone review #5): a tap during a second Finish's rebuild
  // would save the OLD zip just before the new one is saved under the same
  // name (which a browser then names "(1)").
  it("takes the button away while a Finish runs", async () => {
    const { dom, ctx } = await wireFinishable({
      hosted: [],
      placed: [pin("new-one")],
      seamsExtras: { downloadZip: () => Promise.resolve(true) },
    });
    dom.finishButton.click();
    await settle(ctx);
    await saved();
    expect(dom.downloadButton.disabled).toBe(false);
    ctx.tourDocument.place(pin("another-one"), {}, "another pin");
    dom.finishButton.click();
    expect(finishRunning(ctx.tourDocument.state())).toBe(true);
    expect(dom.downloadButton.disabled).toBe(true);
    await settle(ctx);
    await saved();
    expect(dom.downloadButton.disabled).toBe(false);
  });

  // Why (F4 milestone review #6): when a new AR session started while the
  // zip was rebuilt, the Finish does not end it - and a download must not
  // start inside it. The button saves once the creator is on the page.
  it("leaves the save to the button when a new AR session is running", async () => {
    let saves = 0;
    const { dom, ctx } = await wireFinishable({
      hosted: [],
      placed: [pin("new-one")],
      seamsExtras: {
        downloadZip: () => {
          saves += 1;
          return Promise.resolve(true);
        },
      },
    });
    const session = ctx.session as unknown as {
      readWholeArchive: () => Promise<Blob>;
    };
    const read = session.readWholeArchive.bind(session);
    session.readWholeArchive = () => {
      ctx.arSessionGeneration += 1; // a new AR session began meanwhile
      return read();
    };
    dom.finishButton.click();
    await settle(ctx);
    await saved();
    expect(saves).toBe(0);
    expect(dom.downloadButton.disabled).toBe(false);
    expect(dom.finishStatus.textContent).toContain(FINISH_LABELS.notSaved);
  });

  it("after AR ends without a Finish, Finish leads with saving the changes", async () => {
    const { dom, setup, arStatus } = await wireFinishable({
      hosted: [],
      placed: [pin("new-one")],
    });
    arStatus.value = "ready"; // the back gesture ended the session
    setup.renderAuthorReadout();
    expect(dom.finishButton.textContent).toBe("Finish and save your changes");
  });
});

describe("after the Finish, the save leads (UI round 1, U2 milestone review #2, #5)", () => {
  // Why: the page used to scroll to the top of step 4 and lead with
  // "Start creating" and Finish again; and a "keep the walk" ticked after a
  // Finish could not change the file waiting to be saved.
  it("brings what the save did into view, and on a phone hides Finish once AR has ended", async () => {
    const { dom, ctx, setup, arStatus } = await wireFinishable({
      hosted: [],
      placed: [pin("new-one")],
    });
    // The Finish saves by itself (field test 2, F4): what leads now is the
    // line saying what the save did, not the button.
    let shown = false;
    (
      dom.finishStatus as unknown as { scrollIntoView: () => void }
    ).scrollIntoView = () => {
      shown = true;
    };
    dom.finishButton.click();
    await settle(ctx);
    expect(shown).toBe(true);
    arStatus.value = "ready"; // the Finish ended the session
    setup.renderAuthorReadout();
    expect(dom.finishButton.hidden).toBe(true);
    expect(dom.finishBlock.hidden).toBe(false);
  });

  it("hides the keep-the-walk switch while a rebuilt file waits", async () => {
    const { dom, ctx, setup, arStatus } = await wireFinishable({
      hosted: [],
      placed: [pin("new-one")],
      hostedContent: [{ path: "actions/000001.json", data: "x" }],
    });
    dom.finishButton.click();
    await settle(ctx);
    arStatus.value = "ready";
    setup.renderAuthorReadout();
    expect(dom.keepScanRow.hidden).toBe(true);
  });
});

describe("desk edits: a Finish with no AR visit (code book plan M4d, §9 D4)", () => {
  // Why these tests matter: the owner decided a tour can be edited at the
  // desk - change a pin's text, delete an object - and Finished without
  // walking to a code. The Finish used to refuse without a code in hand;
  // now it runs when something changed, and writes no level entry (the
  // rebuild keeps the hosted ones byte for byte).
  it("finishes a desk edit with no code in hand, writing no level entry", async () => {
    const edited: TourObject = { ...pin("b"), caption: "the new text" };
    const { dom, ctx, setup } = await wireFinishable({
      hosted: [pin("a"), pin("b")],
      placed: [edited],
      noCodeInHand: true,
      arStatus: "idle",
    });
    setup.renderAuthorReadout();
    expect(dom.finishButton.hidden).toBe(false);
    expect(dom.finishButton.disabled).toBe(false);
    dom.finishButton.click();
    await settle(ctx);
    expect(finishErrorLine(ctx.tourDocument.state())).toBeNull();
    const blob = zipOf(ctx)!.blob;
    const written = await publishedManifest(blob);
    expect(written.objects[1]).toMatchObject({
      id: "b",
      caption: "the new text",
    });
    // The hosted level file is kept as it was: nothing rewrote it.
    const names = await entryNamesOf(blob);
    expect(names).toContain(`${WRAP}qr/${LEVEL_ID}.json`);
  });

  it("keeps Finish hidden on the page while nothing changed", async () => {
    const { dom, setup } = await wireFinishable({
      hosted: [pin("a")],
      placed: [],
      noCodeInHand: true,
      arStatus: "idle",
    });
    setup.renderAuthorReadout();
    expect(dom.finishButton.hidden).toBe(true);
  });

  // Why this test matters (code book plan M4e; the sampled mutant "finish
  // guard: placements not counted"): with a code to write, the guard calls
  // the page changed anyway, so no other test noticed a guard blind to
  // changed objects. A desk edit changes objects and no code: Finish must
  // still lead with saving them.
  it("leads with saving a desk edit that is not finished", async () => {
    const edited: TourObject = { ...pin("b"), caption: "the new text" };
    const { dom, setup } = await wireFinishable({
      hosted: [pin("a"), pin("b")],
      placed: [edited],
      noCodeInHand: true,
      arStatus: "idle",
    });
    setup.renderAuthorReadout();
    expect(dom.finishButton.textContent).toBe("Finish and save your changes");
  });
});

describe("the tour's name at the Finish (polish round M4a)", () => {
  // Why: the visitor's start page (V4, D-R12) leads with the tour's name,
  // which the manifest carries as `title` - and nothing wrote it, so
  // every tour would have shown none. The name the creator types in step 3
  // is the tour's name - in its own field since W2 of the tour editor plan
  // (2026-10-17-1816), where an emptied name removes the title instead of
  // silently keeping the old one.
  it("writes the typed name as the manifest's title", async () => {
    const { dom, ctx } = await wireFinishable({
      hosted: [pin("a")],
      placed: [],
      tourTitle: "  Harbour Lights ",
    });
    dom.finishButton.click();
    await settle(ctx);
    expect(finishErrorLine(ctx.tourDocument.state())).toBeNull();
    const written = await publishedManifest(zipOf(ctx)!.blob);
    expect(written.title).toBe("Harbour Lights");
  });

  it("keeps the tour's title when no name was typed", async () => {
    const { dom, ctx } = await wireFinishable({
      hosted: [pin("a")],
      placed: [],
      manifestExtras: { title: "Castle walk" },
      tourTitle: null,
    });
    dom.finishButton.click();
    await settle(ctx);
    const written = await publishedManifest(zipOf(ctx)!.blob);
    expect(written.title).toBe("Castle walk");
  });

  it("removes the tour's title when the name was emptied", async () => {
    const { dom, ctx } = await wireFinishable({
      hosted: [pin("a")],
      placed: [],
      manifestExtras: { title: "Castle walk" },
      tourTitle: "   ",
    });
    dom.finishButton.click();
    await settle(ctx);
    const written = await publishedManifest(zipOf(ctx)!.blob);
    expect(written.title).toBeUndefined();
  });

  it("commits a name still in its field before it starts (the review's LOW-3)", async () => {
    // Why: the phone renames on the field's "change", which a browser
    // fires when the Finish tap takes the focus - and a name that is the
    // only change would otherwise leave the Finish with nothing to write.
    // The page commits the field first (`beforeFinish`).
    const { dom, ctx } = await wireFinishable({
      hosted: [pin("a")],
      placed: [],
      noCodeInHand: true,
      beforeFinish: (session) => {
        session.tourDocument.rename("Harbour Lights");
      },
    });
    dom.finishButton.click();
    await settle(ctx);
    expect(finishErrorLine(ctx.tourDocument.state())).toBeNull();
    const written = await publishedManifest(zipOf(ctx)!.blob);
    expect(written.title).toBe("Harbour Lights");
  });

  it("writes no title when there is none either way", async () => {
    const { dom, ctx } = await wireFinishable({
      hosted: [pin("a")],
      placed: [],
      tourTitle: null,
    });
    dom.finishButton.click();
    await settle(ctx);
    const written = await publishedManifest(zipOf(ctx)!.blob);
    expect(written.title).toBeUndefined();
  });
});

describe("the Finish as one save of the tour document", () => {
  // Why these tests matter: the phone's Finish and the desktop's Save are
  // one save of the tour document, through one handle per open
  // (`tour-document-save.ts`). These pin what a creator sees of the
  // phone's Finish around that save - what it writes, when an undo is
  // taken again, its progress line, a stop, a second Finish - so the
  // handle carries the phone's behaviour as it was.

  /** An archive read held until `serve`: the Finish waits in "reading". */
  function heldRead(): {
    extras: Record<string, unknown>;
    serve: (blob: Blob) => void;
  } {
    let serve: (blob: Blob) => void = () => undefined;
    const held = new Promise<Blob>((resolve) => {
      serve = resolve;
    });
    return { extras: { readWholeArchive: () => held }, serve };
  }

  it("writes the document as it stood at the tap: a pin placed while the file is rebuilt waits for the next Finish", async () => {
    const read = heldRead();
    const { dom, ctx } = await wireFinishable({
      hosted: [],
      placed: [pin("at-the-tap")],
      sessionExtras: read.extras,
    });
    dom.finishButton.click();
    expect(finishRunning(ctx.tourDocument.state())).toBe(true);
    expect(
      ctx.tourDocument.place(pin("meanwhile"), {}, "a pin placed meanwhile"),
    ).not.toBeNull();
    read.serve(await hostedArchive([]));
    await settle(ctx);
    expect(finishErrorLine(ctx.tourDocument.state())).toBeNull();
    const written = await publishedManifest(zipOf(ctx)!.blob);
    expect(written.objects.map((o) => o.id)).toEqual(["at-the-tap"]);
    expect(ctx.tourDocument.entries().map((p) => p.object.id)).toEqual([
      "meanwhile",
    ]);
  });

  it("refuses an undo until the AR session has ended and the completion step opened, and takes it after", async () => {
    const answers: string[] = [];
    let session: FinishSession | null = null;
    const undo = (where: string): void => {
      const answer = session!.tourDocument.undo();
      answers.push(
        `${where}: ${answer.kind === "refused" ? `refused ${answer.reason}` : answer.kind}`,
      );
    };
    const { dom, ctx } = await wireFinishable({
      hosted: [pin("a"), pin("b")],
      placed: [],
      deleted: ["a"],
      onDisable: () => {
        undo("the session's end");
      },
      onOpenStep: () => {
        undo("the completion step");
      },
    });
    session = ctx;
    dom.finishButton.click();
    await settle(ctx);
    expect(finishErrorLine(ctx.tourDocument.state())).toBeNull();
    expect(answers).toEqual([
      "the session's end: refused saving",
      "the completion step: refused saving",
    ]);
    expect(ctx.tourDocument.undo().kind).toBe("undone");
  });

  it("steps its progress line from reading the file through the rebuild's whole percents, and clears it at the end", async () => {
    const { dom, ctx } = await wireFinishable({
      hosted: [pin("a")],
      placed: [pin("new-one")],
      hostedContent: Array.from({ length: 8 }, (_, i) => ({
        path: `${WRAP}content/file-${String(i)}.txt`,
        data: `file ${String(i)}`,
      })),
    });
    // Before the tap: no progress.
    const seen: string[] = ["none"];
    const unsubscribe = ctx.store.subscribe(() => {
      const progress = ctx.tourDocument.state().save.progress;
      const line =
        progress === null
          ? "none"
          : progress.kind === "reading"
            ? "reading"
            : `rebuilding ${String(Math.floor((progress.done * 100) / progress.total))}`;
      if (seen.at(-1) !== line) seen.push(line);
    });
    dom.finishButton.click();
    await settle(ctx);
    unsubscribe();
    expect(finishErrorLine(ctx.tourDocument.state())).toBeNull();
    expect(seen[1]).toBe("reading");
    expect(seen.at(-1)).toBe("none");
    const percents = seen
      .slice(2, -1)
      .map((line) => Number(/^rebuilding (\d+)$/.exec(line)?.[1]));
    expect(percents.length).toBeGreaterThan(0);
    expect(percents.every((p) => Number.isInteger(p))).toBe(true);
    for (let i = 1; i < percents.length; i += 1) {
      expect(percents[i]).toBeGreaterThan(percents[i - 1]!);
    }
  });

  it("says no failure when a tour switch stopped it, and leaves the next tour's document as it was", async () => {
    const read = heldRead();
    const { dom, ctx } = await wireFinishable({
      hosted: [],
      placed: [pin("new-one")],
      sessionExtras: read.extras,
    });
    dom.finishButton.click();
    // Another tour opens as `archive-open.ts` switches: the old one
    // closed, the new one's session and document.
    ctx.session = fakeSession(await hostedArchive([pin("other")])) as never;
    ctx.tourDocument.close();
    ctx.tourDocument.open(tourOf([pin("other")]));
    const before = ctx.tourDocument.state();
    read.serve(await hostedArchive([]));
    await vi.waitFor(() => {
      expect(finishRunning(ctx.tourDocument.state())).toBe(false);
    });
    for (let i = 0; i < 20; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(finishErrorLine(ctx.tourDocument.state())).toBeNull();
    const after = ctx.tourDocument.state();
    expect(after.written).toBe(before.written);
    expect(after.save.error).toBeNull();
    expect(after.save.rebuilds).toBe(0);
  });

  it("starts a second Finish from the first one's file: the opened file is read once", async () => {
    let reads = 0;
    const { dom, ctx } = await wireFinishable({
      hosted: [photo("gone")],
      hostedContent: [{ path: `${WRAP}content/gone.jpg`, data: "gone" }],
      placed: [pin("first")],
      deleted: ["gone"],
    });
    const session = ctx.session as unknown as {
      readWholeArchive: () => Promise<Blob>;
    };
    const read = session.readWholeArchive.bind(session);
    session.readWholeArchive = () => {
      reads += 1;
      return read();
    };
    dom.finishButton.click();
    await settle(ctx);
    const first = zipOf(ctx)!.blob;
    expect(
      ctx.tourDocument.place(pin("second"), {}, "a second pin"),
    ).not.toBeNull();
    dom.finishButton.click();
    await vi.waitFor(() => {
      expect(zipOf(ctx)!.blob).not.toBe(first);
    });
    await settle(ctx);
    expect(finishErrorLine(ctx.tourDocument.state())).toBeNull();
    expect(reads).toBe(1);
    const blob = zipOf(ctx)!.blob;
    const written = await publishedManifest(blob);
    expect(written.objects.map((o) => o.id)).toEqual(["first", "second"]);
    // The photo the first Finish took out stays out.
    expect(await entryNamesOf(blob)).not.toContain(`${WRAP}content/gone.jpg`);
  });

  it("keeps a hosted photo's picture when the phone edits the photo", async () => {
    const { dom, ctx } = await wireFinishable({
      hosted: [photo("p")],
      hostedContent: [{ path: `${WRAP}content/p.jpg`, data: "the picture" }],
      placed: [{ ...photo("p"), widthM: 2 }],
    });
    dom.finishButton.click();
    await settle(ctx);
    expect(finishErrorLine(ctx.tourDocument.state())).toBeNull();
    const blob = zipOf(ctx)!.blob;
    const written = await publishedManifest(blob);
    expect(written.objects[0]).toMatchObject({ id: "p", widthM: 2 });
    expect(
      await (await readZipBlobEntry(blob, `${WRAP}content/p.jpg`)).text(),
    ).toBe("the picture");
  });
});
