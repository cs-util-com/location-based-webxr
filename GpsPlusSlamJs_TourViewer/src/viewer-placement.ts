/**
 * Viewer mode and the content placement; its own module. The default
 * passerby flow: the tour's own content (`tour.json`'s items) is placed
 * once the gate allows it and the GPS zero exists (`tryPlaceTour`), and
 * scanned codes relocalize the session via budgeted synthetic GPS votes
 * and REFINE the alignment under it. Until the tracking-quality phase
 * reports ready or a code placed the tour, the line coaches the visitor
 * (`waiting-ready`). A visitor never sees the walk, the zip's other
 * images, or the debug camera captures a `tour.json` may still carry. A
 * code scanned before any GPS fix sets the session zero itself
 * (`zeroFromCode`).
 *
 * What is placed is DRAWN per station:
 * the tour's items become parts of their station in the side table
 * (`station-content.ts`), and only the stations the store says are shown -
 * the present one, or all under "show all" - are decoded and stand in the
 * scene. `syncContent` follows the store on every dispatch and camera
 * frame.
 *
 * A scanned code is also CHECKED after the scan (authoring plan
 * 2026-09-28-0953 §3.6, D20, M5c; `moved-code-check.ts`): on each new device
 * fix in the store. A code read as moved is VETOED - its keep-alive stops,
 * every vote is taken back (`ViewerVoteSink.retractVotes`), so the content
 * moves once to where GPS puts it; its later locks are ignored until wider
 * evidence lifts the veto (polish round C5); the gate and the line say so;
 * the viewing log records why.
 */

import {
  createQrTrackingController,
  type QrSolvePoseInput,
} from "gps-plus-slam-app-framework/ar/qr/qr-tracking-controller";
import { createFusedQrPoseSource } from "gps-plus-slam-app-framework/ar/qr/qr-fused-pose-source";
import {
  createQrVoteBudget,
  type QrVoteBudget,
} from "gps-plus-slam-app-framework/ar/qr/qr-vote-budget";
import {
  recordGpsEvent,
  recordQrDetection,
  selectGpsPositions,
  selectOdometryPositions,
  selectQrFusedEntries,
  selectTrackingQuality,
  selectZeroReference,
  setZeroPos,
  type RecordGpsEventPayload,
} from "gps-plus-slam-app-framework/state";
import { TOUR_MAX_IMAGE_PIXELS } from "gps-plus-slam-app-framework/ar/tour-media";
import { decodeFrameTexture } from "gps-plus-slam-app-framework/visualization/frame-texture-decoder";
import type { QrLevel } from "gps-plus-slam-app-framework/ar/qr/qr-level";

import { registerFrameUpdate } from "gps-plus-slam-app-framework/ar/frame-loop";
import {
  tourFreeBlocks,
  tourObjects,
} from "gps-plus-slam-app-framework/ar/tour-station-pose";
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import {
  drawnKindOf,
  renderStationBlocks,
  renderTourStation,
} from "./content-placement.js";
import { mountLectern } from "./lectern-view.js";
import { mountReadingSign, type ReadingSignBlock } from "./reading-sign.js";
import { worldPartOf } from "./play-kinds.js";
import { tickWorldParts, worldEnv, type WorldPart } from "./world-part.js";
import type { WorldSound } from "./world-sound.js";
import type { WorldScreen } from "./world-part.js";
import { hasStoryWorldBlocks, reachedWorldBlocks } from "./shown-blocks.js";
import { selectShownBlocks } from "./visitor-walk-slice.js";
import { selectVisitorPrefs } from "./visitor-prefs-slice.js";
import type { NarrationVerdict } from "./narration-timing.js";
import { shownView } from "./visitor-prefs.js";
import type {
  TourBlock,
  TourStation,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import type { Object3D } from "three";
import type { ViewerMode } from "./mode.js";
import {
  createMovedCodeChecks,
  type MovedCodeChecks,
  type MovedCodeVerdict,
  type RestoredCode,
} from "./moved-code-check.js";
import { deviceGpsQuality } from "./device-gps-quality.js";
import { describeOpenError } from "./open-errors.js";
import { tallyEvaluation, type FusedTallies } from "./qr-debug-readout.js";
import {
  gateAllowsPlacement,
  isLockableLevel,
  reconsiderScanGate as reconsiderGate,
  SCAN_GATE_ESCAPE_MS,
  scanGateAtSessionStart,
} from "./scan-gate.js";
import {
  buildViewerControllerConfig,
  createViewerKeepAlive,
  MAX_VOTED_LOCKS_PER_CODE,
  type CodeVoteDeps,
  type CodeVoteOptions,
} from "./qr-viewer-mode.js";
import type { QrPerfReport } from "./qr-perf-report.js";
import type { QrVoteKeepAlive } from "./qr-vote-keep-alive.js";
import type { TourViewerSeams } from "./seams.js";
import { codePlacedTour, isPlacementReady } from "./tour-flow.js";
import type { TourSession } from "./tour-session.js";
import {
  codeOpensBurst,
  isCodeIgnored,
  type ArController,
  type TourViewerHooks,
  type TourViewerSession,
  type TourViewerStore,
} from "./tour-viewer-session.js";
import { selectManifestStatus } from "./viewer-session-slice.js";
import { startEntryVoteSink, type ViewerVoteSink } from "./viewer-vote-sink.js";
import type { ViewingLog } from "./viewing-log.js";
import {
  createStationContent,
  type ContentPart,
  type StationContent,
} from "./station-content.js";
import { reducedMotionReader } from "./reduced-motion.js";
import { stampDecodes } from "./tracker-capture-wiring.js";
import {
  selectPresentStationId,
  selectShowAllContent,
} from "./visitor-guide-slice.js";

/** The display downscale for a station's photos - the framework decoder's
 *  documented OOM mitigation (the recorder defaults to 2 for the same
 *  reason): full-res textures are a GPU-memory hazard (milestone review,
 *  finding 4). Since M2 only the shown station's photos are decoded, so
 *  the divisor is a margin, no longer the only bound. */
const PHOTO_DECODE_DIVISOR = 2;

/** What a drawn part logs (`placed`), less what its render reports. */
type PlacedBase = Omit<
  Parameters<ViewingLog["placed"]>[0],
  "count" | "skipped" | "station"
>;

type Scene = NonNullable<ReturnType<TourViewerSeams["getScene"]>>;

/** One AR entry's vote pieces, started with its sink. */
interface EntryCodeVotes {
  readonly sink: ViewerVoteSink;
  readonly keepAlive: QrVoteKeepAlive;
  readonly voteBudget: QrVoteBudget;
  readonly checks: MovedCodeChecks;
}

/**
 * What a placed station re-ticks in its commit's frame: the camera-relative
 * work the page's tick did earlier in that frame against the station's old
 * pose. Its own world parts (the edge hint's tag reads the station's
 * matrix) and the models' views, notes and cutaway chip
 * (`model-visitor.ts` `tick`). Defaults: the page's clock and the
 * window's height, every mounted world part.
 */
export function stationCommitRetick(deps: {
  camera(): Object3D | null;
  tickModels(nowMs: number): void;
  nowMs?(): number;
  viewHeightPx?(): number;
  parts?(): readonly WorldPart[];
}): (group: Object3D) => void {
  return (group) => {
    const nowMs = deps.nowMs?.() ?? performance.now();
    tickWorldParts(
      group,
      deps.camera(),
      nowMs,
      deps.parts?.(),
      deps.viewHeightPx?.() ?? globalThis.innerHeight,
    );
    deps.tickModels(nowMs);
  };
}

/** Properties, not methods: they are handed to the hooks object unbound. */
export interface ViewerPlacement {
  /** Creates the viewer tracking controller for THIS AR entry; false when
   *  there is no detector (the session is plain AR - still placing the
   *  tour's content). */
  startViewerPipeline: () => boolean;
  /** The vote half of a creator's pipeline at a code the tour stores:
   *  this AR entry's vote pieces, the visitor's own (`CodeVoteDeps`). */
  storedCodeVotes: (options: CodeVoteOptions) => CodeVoteDeps;
  /** Where the page's device GPS fixes go (`createGpsPositionHandler`'s
   *  `recordFix`): with the code keep-alive holding, the fix and its ring
   *  as ONE batch (D18); otherwise the plain `recordGpsEvent`. */
  recordDeviceFix: (fix: RecordGpsEventPayload) => void;
  /** The ready-triggered placement; cheap enough to run on every dispatch.
   *  Ends with `syncContent`. */
  tryPlaceTour: () => void;
  /** Draw the stations the store says are shown (the present one, or all),
   *  and advance their fades; every camera frame and dispatch. */
  syncContent: () => void;
  /** The session reached running, or a tour opened into a running
   *  session: derive the scan gate (M5) and arm its escape clock while it
   *  scans. Idle when no session runs. */
  startScanGate: () => void;
  /** A tour closed: the gate belonged to it (M5 review #8 - a waived gate
   *  used to survive into the next tour, which may carry a code). */
  resetScanGate: () => void;
  /** The tour's levels arrived (or could not be read): waive a scanning
   *  gate that cannot lock. */
  reconsiderScanGate: (
    levels: ReadonlyMap<string, QrLevel> | "unavailable",
  ) => void;
}

export function createViewerPlacement(deps: {
  ctx: TourViewerSession;
  mode: ViewerMode;
  arStore: TourViewerStore;
  arController: ArController;
  seams: TourViewerSeams;
  errorBox: HTMLElement;
  /** The gate's escape button (inside the overlay). */
  escapeButton: HTMLButtonElement;
  hooks: TourViewerHooks;
  /** The `?debug=1` viewer recording's `tourViewing/*` log (M1b); silent
   *  while no recording runs. Absent: nothing is logged. */
  viewingLog?: ViewingLog;
  /** The `?qrperf=1` instrument: the QR controller runs on its timed
   *  front end and solve. Absent: on the seams' own. */
  qrPerf?: Pick<QrPerfReport, "wrapFrontEnd" | "wrapSolve">;
  /** How a free item's part in the world sounds (`world-sound.ts`).
   *  Absent: silent. */
  worldSound?: WorldSound;
  /** Where a free item's part opens a panel of its own (a narration's
   *  player card). Absent: no panel. */
  worldScreen?: WorldScreen;
  /** Where a free item's part says a short text: the walk's toast, shown
   *  and announced (a ground arrow's description on a tap). Absent: a
   *  part says nothing. */
  worldSay?: (text: string) => void;
  /** The page clock: the QR controller's detection times and the moment a
   *  GPS fix ARRIVES, the one clock the keep-alive's hold runs on (M2b
   *  review #4), and the content's fades. Absent: `Date.now` - the
   *  controller's own default and what the status line reads the hold with. */
  now?: () => number;
  /** How a station's item photo is read: through the stations' prefetch
   *  cache in the page. That cache holds story media
   *  only, so an item photo is read from the archive again on every return
   *  until item photos join the prefetch. Absent: the
   *  open tour's own read. */
  loadContent?: (path: string) => Promise<Blob>;
  /** Opens a reading sign's text (the visitor's reading sheet); absent,
   *  a sign takes no tap. */
  openReading?: (block: ReadingSignBlock) => void;
  /** A text's read-along verdict, which a visitor's captions need
   *  (`narration-visitor.ts`), and a count bumped whenever one settles:
   *  a text whose captions turn out stale is drawn again in the view it
   *  falls back to. Absent: no verdict is known. */
  narration?: {
    verdictOf(block: TourBlock): NarrationVerdict | undefined;
    revision(): number;
  };
  /** The stations as the page places their content: the test switch
   *  `?relocate=here` hands over the moved ones, the same the station
   *  guide reads (`tour-relocation.ts`), or null while they are held back
   *  for the first fix. Absent: the file's stations. */
  stationsOf?: (
    stations: readonly TourStation[],
  ) => readonly TourStation[] | null;
}): ViewerPlacement {
  const {
    ctx,
    mode,
    arStore,
    arController,
    seams,
    errorBox,
    escapeButton,
    hooks,
  } = deps;
  const authorMode = mode === "creator";
  /** The visitor's `tourViewing/*` log: a creator's votes are no viewing. */
  const viewingLog = authorMode ? undefined : deps.viewingLog;
  const now = deps.now ?? Date.now;
  /** Whether this session has a detector (set by startViewerPipeline). */
  let hasDetector = false;

  /** Pass a scanning gate; `text`: the code whose voted lock passed it. */
  function passGate(
    via: "code" | "skipped" | "ignored",
    text: string | null = null,
  ): void {
    if (ctx.scanGate.kind !== "scanning") return;
    ctx.cancelEscapeClock?.();
    ctx.cancelEscapeClock = null;
    escapeButton.hidden = true;
    ctx.scanGate = { kind: "passed", via };
    ctx.scanGateCodeText = via === "code" ? text : null;
    // Place first, render after: the line describes the placement state
    // the pass produced, not the one before it (M5 review #7).
    tryPlaceTour();
    hooks.renderArStatus();
  }

  /** A code the moved-code check ignores: a scanning gate passes as
   *  `ignored`, and a gate THIS code passed says it no longer counts
   *  (§7j #4); a gate another code passed stays with that code (M5c review
   *  M1). An escape or a waived gate stays as it is. */
  function markGateIgnored(text: string): void {
    if (ctx.scanGate.kind === "scanning") {
      passGate("ignored");
      return;
    }
    if (
      ctx.scanGate.kind === "passed" &&
      ctx.scanGate.via === "code" &&
      ctx.scanGateCodeText === text
    ) {
      ctx.scanGate = { kind: "passed", via: "ignored" };
      ctx.scanGateCodeText = null;
    }
  }

  /** The text of the latest detection: the code a lock reports on (the
   *  controller reports a frame's detection before its lock). */
  let lastDetectedText: string | null = null;
  /** That detection's pose (raw WebXR): an ignored code's lock computes no
   *  fused pose, so its probation check is pinned on this. */
  let lastDetectedPose: Pose | null = null;

  /**
   * An ignored code locked (polish round C5, the M0a review #1): an AR exit,
   * a frame change, or a veto read after a frame change ends the vetoed
   * code's check, and an ignored code casts no votes, so nothing would pin a
   * new one and the veto would hold for the tour again. Its lock pins a
   * probation check in the current entry and frame instead, starting vetoed
   * at the spread the veto was read on: it can only lift the veto.
   */
  function probationPin(text: string): void {
    const levelId = ctx.levelIdByText.get(text);
    const ignored =
      levelId === undefined ? undefined : ctx.ignoredCodes.get(levelId);
    const level = ctx.levelByText.get(text);
    const checks = ctx.movedCodeChecks;
    if (
      levelId === undefined ||
      ignored === undefined ||
      level === undefined ||
      level === null ||
      checks === null ||
      lastDetectedPose === null ||
      lastDetectedText !== text
    ) {
      return;
    }
    checks.pin({
      text,
      levelId,
      level,
      qrPoseWorld: lastDetectedPose,
      atMs: now(),
      zero: selectZeroReference(arStore.getState()),
      vetoSpreadM: ignored.vetoSpreadM,
    });
  }

  /**
   * A code alone starts the tour (QR-first plan 2026-10-14-0445 §3 M1): when
   * a code's pose is stable and the session has no zero yet, the zero is set
   * at the code's stored geo, so its votes land at once. The zero is only the
   * local tangent-plane origin and the votes are built around this point; a
   * later device fix joins the same frame (the coordinator sets a zero only
   * when the session has none). Called from the stable-pose gate, i.e. in the
   * controller's order BEFORE the frame's votes are dispatched and before the
   * moved-code check pins the code on the zero (§7 #9). A code without geo
   * cannot vote and sets nothing. With no device fix at all a wrongly placed
   * code cannot be detected: the moved-code check needs device fixes.
   */
  function zeroFromCode(text: string): void {
    if (selectZeroReference(arStore.getState()) !== null) return;
    const geo = ctx.levelByText.get(text)?.qr.geo;
    if (geo === undefined) return;
    arStore.dispatch(setZeroPos({ lat: geo.lat, lon: geo.lon }));
  }

  /** Whether a code's votes placed this tour (`tour-flow.ts`). The
   *  placement trigger then runs whatever the tracking-quality phase reads
   *  (§7 #9) - which changes only a scan whose one voted lock opened the
   *  gate, since every later voted lock starts the placement itself
   *  (`onVotedLock`). */
  const placedByCode = (): boolean => codePlacedTour(ctx);

  const ignoredLevelIds = (): ReadonlySet<string> =>
    new Set(ctx.ignoredCodes.keys());

  /** The scanning gate's escape clock ran out; the escape waits for GPS. */
  let escapeClockElapsed = false;

  /**
   * Whether a device fix arrived in this AR entry: the store's GPS history
   * is this entry's (an AR exit resets it, while the session origin
   * survives), read by the one device-only count, so a code's votes never
   * count as GPS.
   */
  function entryHasDeviceFix(): boolean {
    return deviceGpsQuality(selectGpsPositions(arStore.getState())).fixes > 0;
  }

  /**
   * "Continue with GPS only" once the clock ran out AND this entry has GPS
   * to continue with: a phone indoors may hold the permission and never get
   * a fix, and the escape would then promise a placement nothing can make.
   * Called when the clock runs out and on every device fix.
   */
  function offerEscapeWhenDue(): void {
    if (!escapeClockElapsed || ctx.scanGate.kind !== "scanning") return;
    if (ctx.scanGate.escapeOffered || !entryHasDeviceFix()) return;
    ctx.scanGate = { kind: "scanning", escapeOffered: true };
    escapeButton.hidden = false;
    hooks.renderArStatus();
  }

  function resetScanGate(): void {
    ctx.cancelEscapeClock?.();
    ctx.cancelEscapeClock = null;
    escapeClockElapsed = false;
    escapeButton.hidden = true;
    ctx.scanGate = { kind: "idle" };
    ctx.scanGateCodeText = null;
    hooks.renderArStatus();
  }

  function startScanGate(): void {
    // Only a running session has a gate: a tour opened on the plain page
    // waits for its session, whose start derives the gate again.
    if (arController.getState().status !== "running") {
      resetScanGate();
      return;
    }
    ctx.cancelEscapeClock?.();
    ctx.cancelEscapeClock = null;
    escapeClockElapsed = false;
    ctx.scanGateCodeText = null;
    ctx.scanGate = scanGateAtSessionStart({
      mode,
      hasDetector,
      levels: ctx.currentLevels,
      ignoredLevelIds: ignoredLevelIds(),
    });
    // Without location there is no GPS to continue with (QR-first M1b-1):
    // no escape clock, so the button never shows.
    if (ctx.scanGate.kind === "scanning" && !ctx.codesOnly) {
      // Its own clock (plan review #11): a device without frames must still
      // get the escape - once a device fix gives it GPS to continue with.
      ctx.cancelEscapeClock = seams.schedule(() => {
        ctx.cancelEscapeClock = null;
        if (ctx.scanGate.kind !== "scanning") return;
        escapeClockElapsed = true;
        offerEscapeWhenDue();
      }, SCAN_GATE_ESCAPE_MS);
    }
    hooks.renderArStatus();
  }

  function reconsiderScanGate(
    levels: ReadonlyMap<string, QrLevel> | "unavailable",
  ): void {
    const next = reconsiderGate(ctx.scanGate, levels, ignoredLevelIds());
    if (next === ctx.scanGate) return;
    ctx.cancelEscapeClock?.();
    ctx.cancelEscapeClock = null;
    escapeButton.hidden = true;
    ctx.scanGate = next;
    tryPlaceTour();
    hooks.renderArStatus();
  }

  escapeButton.addEventListener("click", () => {
    passGate("skipped");
  });

  /** Levels are only useful with an open tour; the viewer pipeline reads
   *  them live so a tour opened AFTER entering AR still resolves. */
  function startViewerPipeline(): boolean {
    // FIRST, before the plain-AR return below (the seam contract, rule 1):
    // the entry clears every solver override, so no entry keeps a previous
    // one's soft trimming - a plain-AR entry casts no vote that would.
    const sink = startEntryVoteSink(arStore);
    ctx.viewerVoteSink = sink;
    const frontEnd = seams.createQrFrontEnd();
    hasDetector = frontEnd !== null;
    if (frontEnd === null) {
      // Viewing without a detector still works as plain AR — no error
      // state, the QR line just never appears.
      return false;
    }
    // The code's FUSED pose (QR near-frontal pose plan §60): the joint
    // rotation over its recent detections, gated on their agreement. One
    // source per pipeline start, i.e. per AR session (§61 #9); each code's
    // tracker takes its level's printed size (§61 #8 - resolved before the
    // code's first lock). Inert today: every TourViewer entry carries a raw
    // pose, which gives the position, and the rotation is size-free - the
    // size matters only for entries without one (milestone review of b4b #6).
    // Its counts (the ?debug=1 readout) and its last new evaluation (the
    // visitor hint), kept in this closure so a late evaluation of an ended
    // session reaches neither the next session's tallies nor its line
    // (plan §66, §67 #5 and #10).
    const tallies: FusedTallies = new Map();
    const fusedPose = createFusedQrPoseSource({
      entriesOf: (text) => selectQrFusedEntries(arStore.getState(), text),
      optionsFor: (text) => {
        const sizeM = ctx.levelByText.get(text)?.qr.physicalSizeM;
        return sizeM === undefined ? {} : { sizeM };
      },
      onEvaluated: (result, _ms, text) => {
        tallyEvaluation(tallies, text, result);
        if (live()) {
          ctx.viewerLastEvaluation = { text, result, atMs: performance.now() };
        }
      },
    });
    ctx.fusedPose = fusedPose;
    ctx.fusedTallies = tallies;
    ctx.viewerLastEvaluation = null;
    // This session's pipeline is live while its source is the session's: the
    // level lookup runs its callbacks inside the fetch the controller awaits,
    // before the controller's dispose guard (milestone review of b4b #3).
    const live = (): boolean => ctx.fusedPose === fusedPose;
    const votes = codeVoteDeps(startEntryCodeVotes(sink), {
      resolvePose: (text) => fusedPose.resolve(text),
      live,
    });
    /** The scan gate's part of a lock. */
    const gateOnLock = (level: QrLevel, hasVoted: boolean): void => {
      // The gate passes on the LOCK of a lockable level (M5; plan review
      // #1) whose code has cast votes: a lock before the store takes
      // votes, or while the pose converges, corrected nothing, and
      // passing on it placed the content through GPS alone while the
      // line said the code had worked (authoring plan 2026-09-28-0953
      // §2.2 B3). The escape button still passes a gate no vote reaches.
      if (!hasVoted || !isLockableLevel(level)) return;
      if (ctx.scanGate.kind === "scanning") {
        passGate("code", lastDetectedText);
        return;
      }
      // A working code after a veto (M5c review M1): the gate that said
      // "code ignored" names this code again.
      if (
        ctx.scanGate.kind === "passed" &&
        ctx.scanGate.via === "ignored" &&
        lastDetectedText !== null &&
        !votes.isIgnored(lastDetectedText)
      ) {
        ctx.scanGate = { kind: "passed", via: "code" };
        ctx.scanGateCodeText = lastDetectedText;
        hooks.renderArStatus();
      }
    };
    const solve = (input: QrSolvePoseInput) => seams.solveQrPose(input);
    // A decode, lock or not, opens the capture gate's burst, unless the
    // session knows the code is none it can use (another tour's, its level
    // cannot lock (`isLockableLevel`: print size and geo), ignored): a
    // poster in view would hold the full cadence.
    const decoding = stampDecodes(frontEnd, (decoded) => {
      if (live() && codeOpensBurst(ctx, decoded.text)) {
        ctx.qrDecodeAtMs = now();
      }
    });
    ctx.qrController = createQrTrackingController(
      buildViewerControllerConfig({
        ...votes,
        frontEnd: deps.qrPerf?.wrapFrontEnd(decoding) ?? decoding,
        now,
        solvePose: deps.qrPerf?.wrapSolve(solve) ?? solve,
        getIntrinsics: (image) => seams.getIntrinsics(image),
        getLevels: () => ctx.currentLevels,
        recordDetection: (event) => {
          votes.noteDetection(event);
          ctx.viewerUnknownCode = null; // a level-carrying detection supersedes it
          ctx.viewerUnusableCode = null;
          ctx.latestReprojectionPx = event.reprojectionErrorPx;
          arStore.dispatch(recordQrDetection(event));
          const level = ctx.levelByText.get(event.text) ?? null;
          // The status is still the previous frame's here (the controller
          // reports tracking after this frame's votes).
          viewingLog?.detection(event, level, ctx.viewerQrStatus);
          ctx.qrDebugView?.update(
            event.qrPoseWorld,
            level?.qr.physicalSizeM ?? null,
          );
        },
        onLocked: (level, hasVoted) => {
          gateOnLock(level, hasVoted);
          // A station's code (tour kit plan K4), AFTER the gate: the lock
          // that passes it may also find the station the code anchors. Any
          // lock of a code the viewer trusts counts - an ignored code
          // reaches `onIgnoredLock` instead, and the guide checks the veto
          // again.
          const lockedId =
            lastDetectedText === null
              ? undefined
              : ctx.levelIdByText.get(lastDetectedText);
          if (lockedId !== undefined) hooks.stationCodeLocked(lockedId);
        },
        onError: (message) => {
          errorBox.textContent = `QR tracking failed: ${message}`;
        },
        onStatus: (status) => {
          ctx.viewerQrStatus = status;
          hooks.renderArStatus();
        },
        onUnknownCode: (code) => {
          if (!live()) return;
          ctx.viewerUnknownCode = code;
          hooks.renderArStatus();
        },
        onUnusableLevel: (code) => {
          if (!live()) return;
          ctx.viewerUnusableCode = code;
          hooks.renderArStatus();
        },
      }),
    );
    return true;
  }

  /** The running entry's vote pieces; null until a pipeline started them. */
  let entryVotes: EntryCodeVotes | null = null;

  /**
   * The AR entry's vote pieces beside its `sink`: the keep-alive, the vote
   * budget and the moved-code checks, each set into the session for the
   * fix path, the tour switch and the veto to reach.
   */
  function startEntryCodeVotes(sink: ViewerVoteSink): EntryCodeVotes {
    // Every code vote - a lock's ring, the keep-alive's rings in
    // `recordDeviceFix` - goes through the entry's sink: one batch each, the
    // soft trimming on before the first (`viewer-vote-sink.ts`).
    const keepAlive = startKeepAlive();
    // Per AR entry like the keep-alive, reset per TOUR by the tour switch
    // (`endTourCodeVotes`, M2b review #6).
    const voteBudget = createQrVoteBudget(MAX_VOTED_LOCKS_PER_CODE);
    ctx.viewerVoteBudget = voteBudget;
    // Per AR entry like the keep-alive; the veto memory it feeds is per tour.
    const checks = startMovedCodeChecks();
    entryVotes = { sink, keepAlive, voteBudget, checks };
    return entryVotes;
  }

  /**
   * The vote half of a creator's pipeline at a code the tour stores: this
   * AR entry's pieces - started with the entry's first pipeline, and kept
   * when the creator's pipeline restarts within the entry (a print size
   * adopted), so the soft trimming, the budget, the hold and the checks go
   * on - and the deps the visitor's pipeline votes by. Which frames may
   * vote is the creator's own rule, in `options.resolvePose`.
   */
  function storedCodeVotes(options: CodeVoteOptions): CodeVoteDeps {
    const sink = ctx.viewerVoteSink;
    const entry =
      sink !== null && entryVotes?.sink === sink
        ? entryVotes
        : startEntryCodeVotes(startCreatorEntrySink());
    return codeVoteDeps(entry, options);
  }

  /** A creator's entry clears every override first, as a visitor's does
   *  (`startEntryVoteSink`): its first vote then turns the soft trim on. */
  function startCreatorEntrySink(): ViewerVoteSink {
    const sink = startEntryVoteSink(arStore);
    ctx.viewerVoteSink = sink;
    return sink;
  }

  /** The deps a code votes by in this entry (`CodeVoteDeps`): the
   *  visitor's pipeline and the creator's take the same. */
  function codeVoteDeps(
    entry: EntryCodeVotes,
    options: CodeVoteOptions,
  ): CodeVoteDeps {
    const { sink, keepAlive, voteBudget, checks } = entry;
    const { live } = options;
    return {
      // Only a lock's votes join the viewing log's per-lock batch; the
      // keep-alive's are recorded as stamped GPS events, never mislabelled
      // as the next lock's.
      dispatchVotes: (payloads) => {
        sink.castLockVotes(payloads);
        for (const payload of payloads) viewingLog?.vote(payload);
      },
      keepAlive,
      voteBudget,
      /** Whether the moved-code check made the viewer ignore this text's
       *  level (by level id: the memory outlives the per-text caches). */
      isIgnored: (text) => isCodeIgnored(ctx, text),
      onIgnoredLock: (text) => {
        if (!live()) return;
        ctx.viewerIgnoredText = text;
        markGateIgnored(text);
        probationPin(text);
        renderStatus();
      },
      // The check pins a code on the pose its first voted lock used.
      onVotedPose: (code, atMs) => {
        if (!live()) return;
        const levelId = ctx.levelIdByText.get(code.text);
        if (levelId === undefined) return;
        checks.pin({
          ...code,
          levelId,
          atMs,
          zero: selectZeroReference(arStore.getState()),
        });
      },
      // recordGpsEvent silently no-ops until the session ZERO exists -
      // the budget must not be charged for dropped votes (M4 review #2).
      //
      // Tests the zero, not merely the slice (PR #386 review). Those are
      // two distinct reachable states - capture-geo-join treats them
      // separately - and in the window between them every locked frame
      // passed this gate, charged the budget and reported "Relocalizing
      // - N of 10 vote batches" while recordGpsEvent wrote nothing. At
      // the camera-frame cadence a second or two of looking at the poster
      // before the first fix spent the whole budget, after which that
      // code could never vote again. This is the same defect the
      // recorder was fixed for, left in the app the fix was ported FROM.
      canAcceptVotes: () => arStore.getState().gpsData?.zero != null,
      // The same convergence gate minting uses (M4 review #3): the
      // controller skips the vote — budget untouched — while null.
      // A stable pose before any device fix sets the zero from the code
      // (QR-first M1), before this frame's votes are built and dispatched.
      // No wait follows it: the votes' overrides keep the code's rotation
      // from the first lock (`VIEWER_SOFT_TRIM`, r863).
      resolveStablePose: (text) => {
        const pose = options.resolvePose(text);
        if (pose !== null) zeroFromCode(text);
        return pose;
      },
      noteDetection: (event) => {
        lastDetectedText = event.text;
        lastDetectedPose = event.qrPoseWorld;
      },
      onLevelResolved: (text, level, levelId) => {
        if (!live()) return;
        ctx.levelByText.set(text, level);
        if (level !== null && levelId !== null) {
          ctx.levelIdByText.set(text, levelId);
        }
      },
      onVotedLock: (text, votedLocks) => {
        viewingLog?.votedLock(text, votedLocks);
        // Another code voted: the line about an ignored one no longer
        // describes what places the tour (M5c review M1).
        if (ctx.viewerIgnoredText !== null && ctx.viewerIgnoredText !== text) {
          ctx.viewerIgnoredText = null;
        }
        ctx.viewerLockedText = text;
        ctx.viewerVotedLocks = votedLocks;
        ctx.viewerReprojectionPx = ctx.latestReprojectionPx;
        // A voted lock ends the wait for readiness; a later one refines
        // the alignment under the placed content. The gate is checked
        // HERE too: the framework dispatches a frame's votes BEFORE it
        // reports the lock, so the first voted lock arrives while the
        // gate still scans; the wait ends with the next budgeted vote
        // instead of relying on that ordering.
        placeOnVotedLock();
        renderStatus();
      },
    };
  }

  /** The lines a code's vote or veto changes: a creator's panel reads the
   *  votes too (its placement opens on them). */
  function renderStatus(): void {
    hooks.renderArStatus();
    if (authorMode) hooks.renderAuthorReadout();
  }

  /** A voted lock once the gate allows it: the wait for tracking
   *  readiness ends, as the code lined the tour up. */
  function placeOnVotedLock(): void {
    if (authorMode || !gateAllowsPlacement(ctx.scanGate)) return;
    endReadinessWait();
  }

  /** The placement no longer waits for readiness, for the rest of this
   *  session and tour: a degraded dip does not bring the coaching back. */
  function endReadinessWait(): void {
    ctx.placementAttempted = true;
    ctx.placement = { kind: "idle" };
  }

  /**
   * This AR entry's code keep-alive (authoring plan 2026-09-28-0953 §3.2,
   * M2b), and the one store subscription that stops it when the odometry
   * frame changes: a frame change (`qrDetected.frameEpoch`: an odometry
   * restart or loop closure) leaves the kept pose naming a place in the old
   * frame, so the hold ends there (M2b review #1), and so does the code's
   * trust ({@link endCodeTrust}); the code's next scan votes afresh in the
   * new one and lines the tour up again. The subscription ends itself once
   * the entry's keep-alive is no longer the session's (`endQrPipeline` at
   * AR exit, or the next entry's pipeline). Its votes are cast per device
   * fix by {@link recordDeviceFix}.
   */
  function startKeepAlive(): QrVoteKeepAlive {
    ctx.viewerKeepAlive?.stop();
    // Its state changes go to the viewing log (M1b review #5).
    const created = createViewerKeepAlive();
    const keepAlive = viewingLog?.keepAlive(created) ?? created;
    ctx.viewerKeepAlive = keepAlive;
    const frameEpoch = (): number =>
      arStore.getState().qrDetected.frameEpoch ?? 0;
    let keptFrameEpoch = frameEpoch();
    const unsubscribe = arStore.subscribe(() => {
      if (ctx.viewerKeepAlive !== keepAlive) {
        unsubscribe();
        return;
      }
      const epoch = frameEpoch();
      if (epoch !== keptFrameEpoch) {
        keptFrameEpoch = epoch;
        keepAlive.stop();
        endCodeTrust();
      }
    });
    return keepAlive;
  }

  /**
   * A code's trust ends on events only: a veto ({@link vetoMovedCode}),
   * an odometry-frame change (here), an AR exit and a new tour (the
   * session's resets) - never by the clock, a count of fixes or a distance. After a frame change the votes
   * name places in the old frame, so nothing may read the tour as lined up
   * by a code: the stations' trust (`codeLinedUp`, the 1 m takeover
   * margin), the status line, the placement trigger. Unlike the veto the
   * code is not ignored and its votes stay; its next voted lock lines the
   * tour up again.
   */
  function endCodeTrust(): void {
    if (ctx.viewerLockedText === null && ctx.viewerVotedLocks === 0) return;
    ctx.viewerVotedLocks = 0;
    ctx.viewerLockedText = null;
    renderStatus();
  }

  /**
   * This AR entry's moved-code checks (D20, M5c), and the one store
   * subscription that feeds them: whenever the GPS history changed, its new
   * device fixes are folded and judged (`moved-code-check.ts` reads device
   * fixes only), and a code read as moved is vetoed. An odometry frame
   * change ends every pin, as it ends the keep-alive. The subscription ends
   * itself once the entry's checks are no longer the session's. The
   * dispatches of the veto's own recovery are not judged again.
   */
  function startMovedCodeChecks(): MovedCodeChecks {
    const checks = createMovedCodeChecks({ onRestored: restoreMovedCode });
    ctx.movedCodeChecks = checks;
    const frameEpoch = (): number =>
      arStore.getState().qrDetected.frameEpoch ?? 0;
    let keptFrameEpoch = frameEpoch();
    let seenPositions: unknown = null;
    let judging = false;
    const unsubscribe = arStore.subscribe(() => {
      if (ctx.movedCodeChecks !== checks) {
        unsubscribe();
        return;
      }
      if (judging) return;
      const state = arStore.getState();
      const gpsPositions = selectGpsPositions(state);
      const epoch = frameEpoch();
      if (epoch !== keptFrameEpoch) {
        keptFrameEpoch = epoch;
        checks.frameChanged(gpsPositions.length);
      }
      // The store hands out a new array whenever the history changed.
      if (gpsPositions === seenPositions) return;
      seenPositions = gpsPositions;
      judging = true;
      try {
        const verdicts = checks.update(
          {
            gpsPositions,
            odometryPositions: selectOdometryPositions(state),
            zero: selectZeroReference(state),
          },
          now(),
        );
        for (const verdict of verdicts) vetoMovedCode(verdict);
      } finally {
        judging = false;
        seenPositions = selectGpsPositions(arStore.getState());
      }
    });
    return checks;
  }

  /**
   * The veto (owner decision 2026-10-02; re-judged since polish round C5,
   * `restoreMovedCode`): the code is ignored; the keep-alive stops, whichever
   * code it holds; every vote is taken back - the GPS
   * history reset and the device fixes re-fed with the soft keys off (the
   * M5a arm that lands on the GPS answer), so the content moves ONCE; the
   * gate and the line say the code is ignored; the viewing log records the
   * detector's inputs and the recovery.
   */
  function vetoMovedCode(verdict: MovedCodeVerdict): void {
    if (ctx.ignoredCodes.has(verdict.levelId)) return;
    ctx.ignoredCodes.set(verdict.levelId, {
      text: verdict.text,
      vetoSpreadM: verdict.evidence.spreadM,
    });
    // Whichever code it holds: every vote is taken back below, and a ring
    // of another code would go on feeding the GPS history - and the
    // tracking report read from it - while nothing reads the tour as lined
    // up by a code. That code's next lock votes again (the budget reset).
    ctx.viewerKeepAlive?.stop();
    const recovery = ctx.viewerVoteSink?.retractVotes() ?? {
      refedFixes: 0,
      batches: 0,
    };
    // No vote stands now: nothing reads the tour as lined up by a code -
    // the stations' trust, the status line, the placement trigger - until
    // a code votes again (r881 review M1).
    ctx.viewerVotedLocks = 0;
    ctx.viewerLockedText = null;
    // Every code's votes are gone, so every code may vote again by lock
    // (M5c review M2): a spent code the keep-alive holds would otherwise
    // cast nothing on its next lock. The vetoed code stays blocked by
    // `isIgnored`, which the budget never reaches.
    ctx.viewerVoteBudget?.reset();
    viewingLog?.codeIgnored({
      text: verdict.text,
      levelId: verdict.levelId,
      evidence: verdict.evidence,
      recovery,
    });
    ctx.viewerIgnoredText = verdict.text;
    markGateIgnored(verdict.text);
    renderStatus();
  }

  /**
   * A veto lifted (polish round C5, owner decision Q-C5): the check read
   * the code consistent again on wider evidence. The code is no longer
   * ignored, so its next lock votes and the check pins it again; the line
   * stops saying it is ignored. Votes taken back at the veto are not
   * restored: the next lock casts fresh ones.
   */
  function restoreMovedCode(restored: RestoredCode): void {
    if (!ctx.ignoredCodes.delete(restored.levelId)) return;
    if (ctx.viewerIgnoredText === restored.text) ctx.viewerIgnoredText = null;
    viewingLog?.codeRestored({
      text: restored.text,
      levelId: restored.levelId,
      evidence: restored.evidence,
    });
    renderStatus();
  }

  /**
   * A device GPS fix, as the coordinator built it (main.ts hands this to
   * `createGpsPositionHandler` as `recordFix`): the keep-alive's trigger
   * (M2b) and, with D18, the fix's way into the store. The cadence is the one
   * M0b/M0c measured - one ring with each device fix - and nothing but a
   * device fix triggers it, so the keep-alive never answers a vote (its own
   * or a lock's). A fix is scheduled by when it ARRIVED, on the clock the
   * locks are timed on; its Geolocation time only stamps the votes (M2b
   * review #4). While the keep-alive casts a ring for it, the fix and the
   * ring are ONE batch, the fix first: one solve per tick, the compass
   * easing compounded per stored event (core 1.26). Otherwise - no viewer
   * entry (author mode, outside AR), no kept code, the fade owing less than
   * a ring, a fix whose time is not finite - it is the plain
   * `recordGpsEvent` it always was.
   */
  function recordDeviceFix(fix: RecordGpsEventPayload): void {
    storeDeviceFix(fix);
    // The escape waits for the first fix once its clock ran out.
    offerEscapeWhenDue();
  }

  function storeDeviceFix(fix: RecordGpsEventPayload): void {
    const sink = ctx.viewerVoteSink;
    if (sink === null) {
      arStore.dispatch(recordGpsEvent(fix));
      return;
    }
    const ring =
      ctx.viewerKeepAlive?.votesForFix({
        atMs: now(),
        stampMs: fix.rawGpsPoint.timestamp,
      }) ?? [];
    sink.recordFix(fix, ring);
  }

  /**
   * The placement trigger: with a tour open and a viewer session running,
   * the tour's content is placed once the gate allows it
   * (`tryPlaceContent`), and the line coaches the visitor until the
   * tracking-quality phase reports ready - or a code placed the tour
   * (`codePlacedTour`: on votes alone that phase reads `degraded`); then
   * the wait ends ONCE per session and tour. Every voted lock after the
   * gate ends it itself (`onVotedLock`), bypassing readiness; a later
   * voted lock refines the alignment under the placed content. Author mode
   * never places.
   */
  function tryPlaceTour(): void {
    placeTour();
    syncContent();
  }

  function placeTour(): void {
    if (authorMode || ctx.placementUnsubscribe === null) return;
    const current = ctx.session;
    if (current === null) {
      ctx.placement = { kind: "idle" };
      return;
    }
    // Nothing is placed until the gate allows it (DEC-N3).
    if (!gateAllowsPlacement(ctx.scanGate)) return;
    tryPlaceContent(current);
    if (ctx.placementAttempted) return;
    if (
      !isPlacementReady(selectTrackingQuality(arStore.getState())) &&
      !placedByCode()
    ) {
      ctx.placement = { kind: "waiting-ready" };
      return;
    }
    endReadinessWait();
  }

  /** What each drawn part logs, by part (`onMounted`). */
  const partLogs = new WeakMap<ContentPart, PlacedBase>();

  /** This session's side table (`station-content.ts`), created with the
   *  first part; disposed at the session's end and with its tour. */
  function stationContentFor(scene: Scene): StationContent {
    if (ctx.stationContent === null) {
      ctx.stationContent = createStationContent({
        scene,
        now,
        // Smooth fades on a phone: every rendered frame of the AR session.
        registerFrame: (fn) => registerFrameUpdate(fn),
        // Stations defer alignment changes while in view (the AR world
        // group; null in the e2e fakes, which keep them on the scene root).
        anchorParent: () => seams.getStationAnchorParent(),
        // A placed station re-ticks its camera-relative work in the
        // same frame (`stationCommitRetick`).
        onAnchorCommit: stationCommitRetick({
          camera: () => seams.getViewerCamera(),
          tickModels: (nowMs) => {
            hooks.tickModelViews(nowMs);
          },
        }),
        // Logged per station, each time it is drawn (visitor plan §3).
        onMounted: (stationId, rendered, part) => {
          const base = partLogs.get(part);
          if (base !== undefined) {
            viewingLog?.placed({
              ...base,
              count: rendered.count,
              skipped: [...rendered.skipped],
              station: stationId,
            });
          }
          hooks.renderArStatus();
        },
        // A part that could not be built (a label or plane constructor
        // throw) is said on the content's own channel (M5 review #5).
        onFailed: (_stationId, _part, error) => {
          ctx.contentError = describeOpenError(error, ctx.session?.archive.url);
          hooks.renderArStatus();
        },
      });
    }
    return ctx.stationContent;
  }

  /** The stations shown now: the present one, or every one under "show
   *  all" (the store, `visitor-guide-slice.ts`). */
  function shownStationIds(): Set<string> {
    const state = arStore.getState();
    const ids = new Set<string>();
    if (selectShowAllContent(state)) {
      for (const station of ctx.tourDocument.manifest()?.stations ?? []) {
        ids.add(station.id);
      }
      return ids;
    }
    const present = selectPresentStationId(state);
    if (present !== null) ids.add(present);
    return ids;
  }

  /** The open tour's stations where the page places their content
   *  (`deps.stationsOf`); none while they are held back. */
  function placedStations(): readonly TourStation[] {
    const stations = ctx.tourDocument.manifest()?.stations ?? [];
    return deps.stationsOf === undefined
      ? stations
      : (deps.stationsOf(stations) ?? []);
  }

  /** What the side table was last told, to tell it only changes. */
  let shownKey: string | null = null;
  let shownTo: StationContent | null = null;
  /** A reached story block's part (B2b), made by this session's
   *  `tryPlaceContent`; null before it ran. */
  let storyPartOf:
    ((station: TourStation, block: TourBlock) => ContentPart) | null = null;
  /** The reached story blocks the side table holds a part for, by part key,
   *  with their station; reset with the table. */
  let storyParts = new Map<
    string,
    { readonly station: TourStation; readonly block: TourBlock }
  >();
  let storyPartsTo: StationContent | null = null;
  /** A station's free blocks' part, made by `tryPlaceContent`; null
   *  before it ran. */
  let itemsPartOf: ((station: TourStation) => ContentPart) | null = null;
  /** The visitor's stored preference the parts were drawn with: a choice
   *  draws them again (`redrawForPrefs`). */
  let prefsDrawn: unknown = null;
  /** The read-along count the parts were drawn at. */
  let verdictsDrawn = 0;
  /** The view each block was last drawn in, by block id. */
  const viewsDrawn = new Map<string, string>();

  /** The view a visitor sees `block` in, now. */
  function visitorView(block: TourBlock, stored: unknown): string {
    const verdict = deps.narration?.verdictOf(block);
    return shownView({
      audience: "visitor",
      block,
      stored,
      ...(verdict === undefined ? {} : { verdict }),
    });
  }

  /** A visitor's view choice (station blocks design §4): a part is made
   *  again only where a block's shown view changed, and the side table
   *  draws a shown station's replacement at once, in place. Every other
   *  part stands as it is: a rebuild re-parses models, snaps a moved toy
   *  back, closes a model's card and turns a lectern to its first page. A
   *  creator's parts never change (rule 1). A settled read-along is
   *  looked at the same way: captions found stale fall back to another
   *  view. */
  function redrawForPrefs(content: StationContent): void {
    if (authorMode) return;
    const stored = selectVisitorPrefs(arStore.getState());
    const verdicts = deps.narration?.revision() ?? 0;
    if (stored === prefsDrawn && verdicts === verdictsDrawn) return;
    const before = prefsDrawn;
    prefsDrawn = stored;
    verdictsDrawn = verdicts;
    // What is DRAWN is compared, not the view's name: captions found
    // stale that fall back to the reading sign they stood as change
    // nothing in the world.
    const changed = (block: TourBlock): boolean =>
      drawnKindOf(
        block,
        viewsDrawn.get(block.id) ?? visitorView(block, before),
      ) !== drawnKindOf(block, visitorView(block, stored));
    const items = itemsPartOf;
    if (items !== null) {
      for (const station of placedStations()) {
        if (tourFreeBlocks(station).some(changed)) {
          content.setPart(station.id, "items", items(station));
        }
      }
    }
    // Replaced, never taken out first: a station holding only story parts
    // would be torn down in between, and blink.
    const partOf = storyPartOf;
    if (partOf === null) return;
    for (const [key, { station, block }] of storyParts) {
      if (changed(block)) {
        content.setPart(station.id, key, partOf(station, block));
      }
    }
  }

  /** Each reached story world block (`selectShownBlocks`) gets one part of
   *  its station, kept while the walk keeps it; a new walk's empty set
   *  takes them out again. */
  function syncStoryParts(content: StationContent): void {
    if (storyPartsTo !== content) {
      storyPartsTo = content;
      storyParts = new Map();
    }
    const partOf = storyPartOf;
    if (partOf === null) return;
    const state = arStore.getState();
    const wanted: typeof storyParts = new Map();
    for (const station of placedStations()) {
      const reached = selectShownBlocks(state, station.id);
      if (reached.length === 0) continue;
      for (const block of reachedWorldBlocks(station, reached)) {
        const key = `story:${block.id}`;
        wanted.set(key, { station, block });
        if (!storyParts.has(key)) {
          content.setPart(station.id, key, partOf(station, block));
        }
      }
    }
    for (const [key, { station }] of storyParts) {
      if (!wanted.has(key)) content.setPart(station.id, key, null);
    }
    storyParts = wanted;
  }

  function syncContent(): void {
    const content = ctx.stationContent;
    if (content === null) return;
    redrawForPrefs(content);
    syncStoryParts(content);
    const ids = shownStationIds();
    const key = [...ids].join("\n");
    if (key !== shownKey || content !== shownTo) {
      shownKey = key;
      shownTo = content;
      content.show(ids);
    }
    content.update(now());
  }

  /**
   * The tour's placed content (`tour.json`, M5), once per session as soon
   * as the gate allows it and the GPS zero exists - its geo → NUE
   * conversion needs only the zero, and after a lock with votes the
   * alignment under it is corrected within a dispatch (plan §2.2). Each
   * station with items becomes a part of the side table: decoded and drawn
   * only while its content shows (visitor plan M2).
   */
  function tryPlaceContent(current: TourSession): void {
    if (
      ctx.contentAttempted ||
      selectManifestStatus(ctx.store.getState()) !== "settled"
    )
      return;
    const manifest = ctx.tourDocument.manifest();
    if (
      manifest === null ||
      (tourObjects(manifest).length === 0 &&
        !manifest.stations.some(hasStoryWorldBlocks))
    ) {
      return;
    }
    const zero = selectZeroReference(arStore.getState());
    const scene = seams.getScene();
    if (zero === null || scene === null) return;
    // Held back (`?relocate=here` before its first fix): try again later.
    const stations =
      deps.stationsOf === undefined
        ? manifest.stations
        : deps.stationsOf(manifest.stations);
    if (stations === null) return;
    ctx.contentAttempted = true;
    const content = stationContentFor(scene);
    // Through the session, which knows the folder the manifest sits under:
    // in a re-zipped (wrapped) archive the bytes are at `mytour/content/…`
    // while the manifest names `content/…` (PR #435 review).
    const loadContent =
      deps.loadContent ?? ((path: string) => current.loadContentEntry(path));
    // What a kind's world part reads its files through: the visitor's,
    // with its sounds and screen, a placed model read through the same
    // cache as the station's story, a cutaway clipping by a plane.
    const env = worldEnv("play", manifest.assets, loadContent, {
      ...(deps.worldSound === undefined ? {} : { sound: deps.worldSound }),
      ...(deps.worldScreen === undefined ? {} : { screen: deps.worldScreen }),
      ...(deps.worldSay === undefined ? {} : { say: deps.worldSay }),
      parseModel: (blob) => seams.loadGlbModel(blob),
      enableClipping: () => seams.enableClipping(),
      reduceMotion: reducedMotionReader(globalThis),
    });
    const rendererDeps = (parent: Object3D, alive: () => boolean) => ({
      assets: manifest.assets,
      scene: parent,
      zero,
      alive,
      underGround: authorMode ? ("faint" as const) : ("hidden" as const),
      makeLabel: (text: string) => seams.createLabel(text),
      // A long text's reading stand: a canvas page, turned by a tap.
      makeLectern: mountLectern,
      // A long text's reading sign: a tap opens its text in the sheet.
      makeReadingSign: (block: ReadingSignBlock) =>
        mountReadingSign(block, deps.openReading),
      // Any other block's part in the world, by its kind's row.
      worldPart: (block: TourBlock) => worldPartOf(block, env),
      loadPhotoTexture: async (entryName: string) =>
        // Measured before it is decoded (tour kit K4 review R2).
        decodeFrameTexture(await loadContent(entryName), PHOTO_DECODE_DIVISOR, {
          maxPixels: TOUR_MAX_IMAGE_PIXELS,
        }),
      // A visitor sees each block in the view their preference picks
      // (station blocks design §4); a creator sees their own choice.
      ...(authorMode
        ? {}
        : {
            viewOf: (block: TourBlock) => {
              const view = visitorView(
                block,
                selectVisitorPrefs(arStore.getState()),
              );
              viewsDrawn.set(block.id, view);
              return view;
            },
          }),
    });
    prefsDrawn = selectVisitorPrefs(arStore.getState());
    verdictsDrawn = deps.narration?.revision() ?? 0;
    viewsDrawn.clear();
    itemsPartOf = (station) => {
      // One group per station, its pins and photos as children at their
      // local poses (tour editor plan W3).
      const part: ContentPart = {
        render: (parent, alive) =>
          renderTourStation(station, rendererDeps(parent, alive)),
      };
      partLogs.set(part, { what: "content", basis: "geo", zero });
      return part;
    };
    for (const station of stations) {
      if (tourFreeBlocks(station).length === 0) continue;
      content.setPart(station.id, "items", itemsPartOf(station));
    }
    // A story block its story reached stands with the station's own
    // (B2b, `syncContent`): one part per block, in the station's frame.
    storyPartOf = (station, block) => {
      const part: ContentPart = {
        render: (parent, alive) =>
          renderStationBlocks(station, [block], rendererDeps(parent, alive)),
      };
      partLogs.set(part, { what: "content", basis: "geo", zero });
      return part;
    };
    syncStoryParts(content);
  }

  return {
    startViewerPipeline,
    storedCodeVotes,
    recordDeviceFix,
    tryPlaceTour,
    syncContent,
    startScanGate,
    resetScanGate,
    reconsiderScanGate,
  };
}
