/**
 * The open tour's presentation order, end to end.
 *
 * Why these tests matter: an open, a settle, a levels read and a close each
 * tell several views what happened, and the order is part of the contract:
 * the manifest is pending before the first placement trigger (O1), the
 * document opens before the settle's views run (O2), the levels are in the
 * store before anything reads them (O3), the scan gate is judged again
 * before the status line (O4), the closing tour is let go before any close
 * step (O5), the document closes before the start page clears (O6) and the
 * story stops before its media go (O7), and the store says no tour is
 * open before the close's first step, waking every subscriber first (O9).
 * The views are recording fakes
 * typed as `Pick<>` of the real ones, so a renamed method fails to compile;
 * the open path (`wireArchiveOpen`), the calls (`wireTourEvents`) and the
 * store are the real ones.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  selectIsOpening,
  selectManifestStatus,
} from "./viewer-session-slice.js";
import {
  createEmptyTourManifest,
  type TourManifest,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import type { QrLevel } from "gps-plus-slam-app-framework/ar/qr/qr-level";
import { TourIntegrityError } from "gps-plus-slam-app-framework/ar/tour-signed-manifest";

import { wireArchiveOpen, type ArchiveOpenDom } from "./archive-open.js";
import { wireTourEvents, type TourEventsDeps } from "./tour-events.js";
import { createTourViewerSession } from "./tour-viewer-session.js";
import {
  fakeSession,
  type FakeSession,
  type FakeSessionParts,
} from "./test-support/fake-tour-session.js";

const mocks = vi.hoisted(() => ({
  openTourFile: vi.fn(),
  openTourSession: vi.fn(),
}));

vi.mock("./tour-session.js", () => ({
  openTourFile: mocks.openTourFile,
  openTourSession: mocks.openTourSession,
  tourLabel: (url: string) => url,
}));

beforeEach(() => {
  mocks.openTourFile.mockReset();
  mocks.openTourSession.mockReset();
});

function el() {
  return {
    textContent: "",
    hidden: true,
    disabled: false,
    value: "",
    dataset: {} as Record<string, string>,
    replaceChildren: () => undefined,
    append: () => undefined,
    click: () => undefined,
    addEventListener: () => undefined,
  };
}

/** A promise settled from outside: the test decides when a read lands. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const TITLED: TourManifest = {
  ...createEmptyTourManifest(),
  title: "Old harbour",
};
const LEVEL = { version: 1, qr: { physicalSizeM: 0.2 } } as unknown as QrLevel;
const TWO_LEVELS: ReadonlyMap<string, QrLevel> = new Map([
  ["a", LEVEL],
  ["b", LEVEL],
]);
const TWO_TEXTS: ReadonlyMap<string, string> = new Map([
  ["a", '{"version":1}'],
  ["b", '{"version":1}'],
]);

/** A setup step that never asks before leaving a tour. */
function quietSetup(log: string[]): TourEventsDeps["setup"] {
  return {
    renderAuthorReadout: () => log.push("setup.renderAuthorReadout"),
    resetFinishStep: () => log.push("setup.resetFinishStep"),
    leaveNeedsConfirm: () => false,
    leaveQuestion: () => "Leave?",
    presentDraftForTour: (url) => log.push(`setup.presentDraftForTour ${url}`),
    forgetRefusedDraft: (url) => {
      log.push(`setup.forgetRefusedDraft ${url}`);
      return Promise.resolve(false);
    },
  };
}

/** The page around the open path: every view a recording fake writing
 *  into one log in call order, together with the store's open, close and
 *  level actions. */
function harness(
  mode: "creator" | "visitor",
  overrides: (
    log: string[],
  ) => Partial<Omit<TourEventsDeps, "page">> = () => ({}),
) {
  const log: string[] = [];
  const ctx = createTourViewerSession();
  const dispatch = ctx.store.dispatch.bind(ctx.store);
  vi.spyOn(ctx.store, "dispatch").mockImplementation((action) => {
    const type = (action as { type: string }).type;
    if (/^(viewerSession|tourDocument\/(levels|opened|closed))/.test(type)) {
      log.push(type);
    }
    return dispatch(action);
  });
  const status = (): string => selectManifestStatus(ctx.store.getState());
  const record =
    (name: string) =>
    (...args: unknown[]): void => {
      log.push(
        args.length === 0 ? name : `${name} ${args.map(String).join(" ")}`,
      );
    };
  const page: TourEventsDeps["page"] =
    mode === "visitor"
      ? {
          mode,
          visitorStart: {
            present: (manifest) => {
              log.push(`visitorStart.present ${manifest?.title ?? "none"}`);
            },
            clear: record("visitorStart.clear"),
          },
          visitor: { tourChanged: record("visitor.tourChanged") },
          renderContact: record("renderContact"),
        }
      : {
          mode,
          tourNameField: { present: record("tourNameField.present") },
          visitorLinkNote: { textContent: "", hidden: true },
          tourKey: () => ctx.session?.archive.url ?? null,
        };
  const deps: TourEventsDeps = {
    print: {
      presentTour: (url, options) => {
        log.push(
          `print.presentTour ${url}${options?.verified === false ? " unverified" : ""}`,
        );
      },
      presentCodes: record("print.presentCodes"),
      presentNoTour: record("print.presentNoTour"),
    },
    wizard: {
      presentTour: (url, options) => {
        log.push(`wizard.presentTour ${url} ${options?.prefer ?? "-"}`);
      },
      presentLocalTour: record("wizard.presentLocalTour"),
      presentNoTour: record("wizard.presentNoTour"),
    },
    setup: quietSetup(log),
    viewer: {
      // O1: the manifest status the placement trigger reads.
      tryPlaceTour: () => {
        log.push(`viewer.tryPlaceTour ${status()}`);
      },
      startScanGate: record("viewer.startScanGate"),
      resetScanGate: record("viewer.resetScanGate"),
      reconsiderScanGate: (levels) => {
        log.push(
          `viewer.reconsiderScanGate ${levels === "unavailable" ? levels : String(levels.size)}`,
        );
      },
    },
    renderArStatus: record("arEntry.renderArStatus"),
    renderArEntry: record("arEntry.renderArEntry"),
    stopStations: record("stopStations"),
    releaseTourMedia: record("releaseTourMedia"),
    confirm: () => true,
    page,
    ...overrides(log),
  };
  const dom = {
    form: el(),
    linkInput: el(),
    openButton: el(),
    openFileButton: el(),
    fileInput: el(),
    fileAdvice: el(),
    openFileAdviceButton: el(),
    fileStatus: el(),
    tourTrust: el(),
    statsPanel: el(),
    statsHeadline: el(),
    statsDetail: el(),
    errorBox: el(),
    linkStatus: el(),
    gallery: el(),
    storagePanel: el(),
    clearCacheButton: el(),
  };
  const archive = wireArchiveOpen({
    ctx,
    dom: dom as unknown as ArchiveOpenDom,
    cacheStore: undefined,
    corsProxyBaseUrl: "https://proxy.test",
    mode,
    calls: wireTourEvents(deps),
  });
  return { log, ctx, dom, archive, status };
}

/** A session whose manifest and levels land when the test says. */
function heldSession(url: string, parts: FakeSessionParts = {}) {
  const manifest = deferred<TourManifest | null>();
  const levels = deferred<ReadonlyMap<string, QrLevel>>();
  const session = fakeSession(url, {
    loadTourManifest: () => manifest.promise,
    loadQrLevels: () => levels.promise,
    levelTexts: () => TWO_TEXTS,
    ...parts,
  });
  return { session, manifest, levels };
}

const A = "https://example.com/a.zip";
const B = "https://example.com/b.zip";

/** Lets every continuation already queued run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Takes what the log holds so far, leaving it empty for the next phase. */
const take = (log: string[]): string[] => log.splice(0);

/** How every open starts: the leave question passed, the open runs, the
 *  tour before it (if any) closes. */
const OPEN_START = ["viewerSession/opening", "viewerSession/tourClosed"];
/** The store's part of every close: no tour open, then the levels and the
 *  document go. */
const STORE_CLOSE = [
  "viewerSession/tourClosed",
  "tourDocument/levelsParsed",
  "tourDocument/levelsCleared",
  "tourDocument/opened",
];
/** The views' part of every close after the tour's own info cleared. */
const VIEW_CLOSE = [
  "stopStations",
  "releaseTourMedia",
  "setup.resetFinishStep",
  "arEntry.renderArEntry",
  "print.presentNoTour",
  "wizard.presentNoTour",
  "viewer.resetScanGate",
];

describe("a creator's tour, from open to close", () => {
  it("opens, settles, reads its levels and closes in this order", async () => {
    const h = harness("creator");
    const held = heldSession(A);
    mocks.openTourSession.mockResolvedValueOnce(held.session);

    expect((await h.archive.openLink(A)).kind).toBe("opened");
    // O1: the placement trigger already reads "pending", not the
    // teardown's "settled" with no manifest.
    expect(take(h.log)).toEqual([
      ...OPEN_START,
      "viewerSession/opened",
      "viewer.tryPlaceTour pending",
      `print.presentTour ${A}`,
      `wizard.presentTour ${A} -`,
      "viewer.startScanGate",
    ]);

    held.manifest.resolve(TITLED);
    await settle();
    // O2: the document opens before any view of the settle runs.
    expect(take(h.log)).toEqual([
      "tourDocument/opened",
      "viewerSession/settled",
      `tourNameField.present Old harbour ${A}`,
      `setup.presentDraftForTour ${A}`,
      "setup.renderAuthorReadout",
      "viewer.tryPlaceTour settled",
    ]);

    held.levels.resolve(TWO_LEVELS);
    await settle();
    // O3, O4: the levels are in the store before any reader runs, and the
    // scan gate is judged again before the status line renders.
    expect(take(h.log)).toEqual([
      "tourDocument/levelsParsed",
      "tourDocument/levelsArrived",
      "print.presentCodes",
      "setup.renderAuthorReadout",
      "viewer.reconsiderScanGate 2",
      "arEntry.renderArStatus",
    ]);

    mocks.openTourSession.mockRejectedValueOnce(new Error("offline"));
    expect((await h.archive.openLink(B)).kind).toBe("failed");
    // O6, O7: the document closes before the tour's name clears, the story
    // stops before its media go.
    expect(take(h.log)).toEqual([
      "viewerSession/opening",
      ...STORE_CLOSE,
      "tourNameField.present null null",
      ...VIEW_CLOSE,
      "viewerSession/failed",
    ]);
    expect(held.session.close).toHaveBeenCalledTimes(1);
    expect(h.dom.errorBox.textContent).toContain("offline");
  });

  it("a broken manifest and unreadable levels leave the tour open, said so", async () => {
    const h = harness("creator");
    const held = heldSession(A);
    mocks.openTourSession.mockResolvedValueOnce(held.session);
    await h.archive.openLink(A);
    take(h.log);

    held.manifest.reject(new Error("bad json"));
    held.levels.reject(new Error("bad levels"));
    await settle();

    // No settle's views: nothing presents a tour it could not read, and a
    // creator's page has no line that follows the levels.
    expect(take(h.log)).toEqual([
      "viewerSession/broken",
      "setup.renderAuthorReadout",
      "tourDocument/levelsUnreadable",
      "viewer.reconsiderScanGate unavailable",
    ]);
    expect(h.status()).toBe("broken");
    expect(h.ctx.session?.archive.url).toBe(A);
    expect(h.dom.errorBox.textContent).toBe(
      "Reading the tour's printed-code levels failed: bad levels",
    );
  });

  it("keeps a tour whose unsaved rebuild the creator does not leave", async () => {
    const h = harness("creator", (log) => ({
      setup: { ...quietSetup(log), leaveNeedsConfirm: () => true },
      confirm: () => false,
    }));
    mocks.openTourSession.mockResolvedValueOnce(fakeSession(A));
    await h.archive.openLink(A);
    take(h.log);

    expect((await h.archive.openLink(B)).kind).toBe("cancelled");
    expect(take(h.log)).toEqual([]);
    expect(h.ctx.session?.archive.url).toBe(A);
  });
});

describe("a visitor's tour, from open to close", () => {
  it("opens, settles, reads its levels and closes in this order", async () => {
    const h = harness("visitor");
    const held = heldSession(A);
    mocks.openTourSession.mockResolvedValueOnce(held.session);

    await h.archive.openLink(A);
    expect(take(h.log)).toEqual([
      ...OPEN_START,
      "viewerSession/opened",
      "viewer.tryPlaceTour pending",
      `print.presentTour ${A}`,
      `wizard.presentTour ${A} -`,
      "viewer.startScanGate",
    ]);

    held.manifest.resolve(TITLED);
    await settle();
    // The start page, the contact and the screen's line follow the tour.
    expect(take(h.log)).toEqual([
      "tourDocument/opened",
      "viewerSession/settled",
      "visitorStart.present Old harbour",
      "renderContact",
      "visitor.tourChanged",
      `setup.presentDraftForTour ${A}`,
      "setup.renderAuthorReadout",
      "viewer.tryPlaceTour settled",
    ]);

    held.levels.resolve(TWO_LEVELS);
    await settle();
    // The levels often settle after the manifest: the line follows them.
    expect(take(h.log)).toEqual([
      "tourDocument/levelsParsed",
      "tourDocument/levelsArrived",
      "print.presentCodes",
      "visitor.tourChanged",
      "setup.renderAuthorReadout",
      "viewer.reconsiderScanGate 2",
      "arEntry.renderArStatus",
    ]);

    mocks.openTourSession.mockRejectedValueOnce(new Error("offline"));
    await h.archive.openLink(B);
    expect(take(h.log)).toEqual([
      "viewerSession/opening",
      ...STORE_CLOSE,
      "visitorStart.clear",
      "renderContact",
      "visitor.tourChanged",
      ...VIEW_CLOSE,
      "viewerSession/failed",
    ]);
  });

  it("levels that cannot be read change the visitor's line", async () => {
    const h = harness("visitor");
    const held = heldSession(A);
    mocks.openTourSession.mockResolvedValueOnce(held.session);
    await h.archive.openLink(A);
    take(h.log);

    held.levels.reject(new Error("bad levels"));
    await settle();

    expect(take(h.log)).toEqual([
      "tourDocument/levelsUnreadable",
      "visitor.tourChanged",
      "viewer.reconsiderScanGate unavailable",
    ]);
  });
});

describe("the close", () => {
  it("an open superseded in flight closes its session and tells no view", async () => {
    const h = harness("creator");
    const slow = deferred<FakeSession>();
    const late = fakeSession(A);
    mocks.openTourSession
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce(fakeSession(B));
    const first = h.archive.openLink(A);
    await h.archive.openLink(B);
    take(h.log);

    slow.resolve(late);
    expect((await first).kind).toBe("superseded");
    expect(take(h.log)).toEqual([]);
    expect(late.close).toHaveBeenCalledTimes(1);
    expect(h.ctx.session?.archive.url).toBe(B);
  });

  it("a close step that throws: every later step still runs, the open says why", async () => {
    const h = harness("creator", (log) => ({
      stopStations: () => {
        log.push("stopStations threw");
        throw new Error("story would not stop");
      },
    }));
    mocks.openTourSession.mockResolvedValueOnce(fakeSession(A));
    await h.archive.openLink(A);
    await settle();
    take(h.log);

    mocks.openTourSession.mockResolvedValueOnce(fakeSession(B));
    // The teardown rethrows once every step ran: this open fails with it.
    expect((await h.archive.openLink(B)).kind).toBe("failed");
    expect(take(h.log)).toEqual([
      "viewerSession/opening",
      ...STORE_CLOSE,
      "tourNameField.present null null",
      "stopStations threw",
      ...VIEW_CLOSE.slice(1),
      "viewerSession/failed",
    ]);
    expect(h.dom.errorBox.textContent).toContain("story would not stop");
    // O5: the closing tour was let go whatever its steps did.
    expect(h.ctx.session).toBeNull();
  });

  it("a tour that fails its integrity check closes, naming a close step's failure", async () => {
    const h = harness("visitor", () => ({
      stopStations: () => {
        throw new Error("story would not stop");
      },
    }));
    mocks.openTourSession.mockResolvedValueOnce(
      fakeSession(A, {
        integrityFailure: () =>
          new TourIntegrityError("hash-mismatch", "bad bytes"),
      }),
    );
    await h.archive.openLink(A);
    await settle();

    expect(h.ctx.session).toBeNull();
    expect(h.dom.errorBox.textContent).toMatch(
      /Its content was removed\. Closing part of it failed: story would not stop$/,
    );
    // The close ran to its end before the status line rendered the report.
    expect(h.log.slice(-2)).toEqual([
      "viewer.resetScanGate",
      "arEntry.renderArStatus",
    ]);
  });

  it("every subscriber hears that no tour is open before the first close step", async () => {
    const h = harness("creator");
    mocks.openTourSession.mockResolvedValueOnce(fakeSession(A));
    await h.archive.openLink(A);
    await settle();
    let seen = h.ctx.store.getState().viewerSession.status;
    h.ctx.store.subscribe(() => {
      const open = h.ctx.store.getState().viewerSession.status;
      if (open !== seen) h.log.push(`subscriber ${(seen = open)}`);
    });
    take(h.log);

    mocks.openTourSession.mockRejectedValueOnce(new Error("offline"));
    await h.archive.openLink(B);

    expect(take(h.log).slice(0, 4)).toEqual([
      "viewerSession/opening",
      "viewerSession/tourClosed",
      "subscriber none",
      "tourDocument/levelsParsed",
    ]);
    expect(h.status()).toBe("settled");
    expect(h.ctx.store.getState().viewerSession.label).toBeNull();
  });

  it("an open superseded in flight dispatches nothing for its tour", async () => {
    const h = harness("visitor");
    const slow = deferred<FakeSession>();
    mocks.openTourSession
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce(fakeSession(B));
    const first = h.archive.openLink(A);
    await h.archive.openLink(B);
    take(h.log);

    slow.reject(new Error("offline"));
    expect((await first).kind).toBe("superseded");
    // Neither its failure nor its error text: the open in place is B.
    expect(take(h.log)).toEqual([]);
    expect(h.dom.errorBox.textContent).toBe("");
    expect(h.ctx.store.getState().viewerSession).toEqual({
      opening: false,
      status: "open",
      manifest: "settled",
      label: B,
    });
  });

  // Why: a closed tour's manifest read can land after the next tour
  // opened; its settle must not mark the new tour's manifest read (the
  // finish would then write over a placement nobody read). Only the open
  // tour's own read settles it.
  it("a closed tour's manifest landing late settles nothing for the next", async () => {
    const h = harness("creator");
    const a = heldSession(A);
    const b = heldSession(B);
    mocks.openTourSession
      .mockResolvedValueOnce(a.session)
      .mockResolvedValueOnce(b.session);
    expect((await h.archive.openLink(A)).kind).toBe("opened");
    expect((await h.archive.openLink(B)).kind).toBe("opened");
    take(h.log);

    a.manifest.resolve(TITLED);
    await settle();
    expect(take(h.log)).not.toContain("viewerSession/settled");
    expect(h.status()).toBe("pending");

    b.manifest.resolve(TITLED);
    await settle();
    expect(take(h.log)).toContain("viewerSession/settled");
    expect(h.status()).toBe("settled");
  });

  it("an open is still opening while it closes the tour before it", async () => {
    let openingSeen: boolean | null = null;
    const h = harness("creator", () => ({
      stopStations: () => {
        openingSeen = selectIsOpening(h.ctx.store.getState());
      },
    }));
    mocks.openTourSession.mockResolvedValueOnce(fakeSession(A));
    await h.archive.openLink(A);
    expect(selectIsOpening(h.ctx.store.getState())).toBe(false);

    mocks.openTourSession.mockResolvedValueOnce(fakeSession(B));
    await h.archive.openLink(B);

    // A code read during the close must not start a third open.
    expect(openingSeen).toBe(true);
    expect(selectIsOpening(h.ctx.store.getState())).toBe(false);
  });
});
