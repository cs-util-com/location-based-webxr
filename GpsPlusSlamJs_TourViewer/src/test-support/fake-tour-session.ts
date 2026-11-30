/**
 * Test support for the open path (`archive-open.ts`): a streaming session
 * the open can hold, and presentation calls that do nothing. Shared by the
 * open's unit tests and the wiring test of `tour-events.ts`.
 */
import { vi, type Mock } from "vitest";
import type { TourManifest } from "gps-plus-slam-app-framework/ar/tour-manifest";
import type { QrLevel } from "gps-plus-slam-app-framework/ar/qr/qr-level";
import type { TourIntegrityError } from "gps-plus-slam-app-framework/ar/tour-signed-manifest";

import type { ArchiveOpenCalls } from "../archive-open.js";

/** What a fake session reads; every part optional, defaulting to a tour
 *  with no entries, no `tour.json` and no levels. */
export interface FakeSessionParts {
  readonly loadTourManifest?: () => Promise<TourManifest | null>;
  readonly loadQrLevels?: () => Promise<ReadonlyMap<string, QrLevel>>;
  readonly levelTexts?: () => ReadonlyMap<string, string>;
  /** A late integrity failure the session found before the page held it
   *  (`reportEarlyFailure`). */
  readonly integrityFailure?: () => TourIntegrityError | null;
}

/** The fake: what the open path reads of a `TourSession`. */
export interface FakeSession extends Required<FakeSessionParts> {
  readonly entries: never[];
  readonly fromFile: boolean;
  readonly archive: { url: string; size: number; dispose: Mock<() => void> };
  readonly stats: () => {
    networkBytes: number;
    networkRequests: number;
    cacheReads: number;
    cacheBytes: number;
    origin: "cache";
  };
  readonly integrity: { kind: "none" };
  readonly close: Mock<() => Promise<void>>;
}

/** A session the open path can hold: no entries, nothing to read unless
 *  `parts` says so. */
export function fakeSession(
  url: string,
  parts: FakeSessionParts = {},
): FakeSession {
  return {
    entries: [],
    fromFile: url.startsWith("local-file:"),
    // `dispose` ends the archive's background download of the whole file.
    archive: { url, size: 10, dispose: vi.fn<() => void>() },
    stats: () => ({
      networkBytes: 0,
      networkRequests: 0,
      cacheReads: 0,
      cacheBytes: 0,
      origin: "cache",
    }),
    loadTourManifest: parts.loadTourManifest ?? (() => Promise.resolve(null)),
    loadQrLevels: parts.loadQrLevels ?? (() => Promise.resolve(new Map())),
    levelTexts: parts.levelTexts ?? (() => new Map()),
    integrity: { kind: "none" },
    integrityFailure: parts.integrityFailure ?? (() => null),
    close: vi.fn<() => Promise<void>>(() => Promise.resolve()),
  };
}

/** Presentation calls that do nothing: the open path with no page around
 *  it. Leaving a tour is always confirmed. */
export function quietArchiveOpenCalls(): ArchiveOpenCalls {
  return {
    renderArStatus: () => undefined,
    renderArEntry: () => undefined,
    renderAuthorReadout: () => undefined,
    tryPlaceTour: () => undefined,
    startScanGate: () => undefined,
    stopStations: () => undefined,
    presentTourForPrint: () => undefined,
    presentLocalTour: () => undefined,
    presentUnverifiedLink: () => undefined,
    presentTourCodes: () => undefined,
    presentTourLevels: () => undefined,
    presentTourInfo: () => undefined,
    resetFinishStep: () => undefined,
    presentNoTour: () => undefined,
    confirmLeaveTour: () => true,
    presentDraftForTour: () => undefined,
    forgetRefusedDraft: () => Promise.resolve(false),
    resetScanGate: () => undefined,
    reconsiderScanGate: () => undefined,
    releaseTourMedia: () => undefined,
  };
}
