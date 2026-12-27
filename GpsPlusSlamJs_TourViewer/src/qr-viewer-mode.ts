/**
 * Viewer mode (QR-pose plan M4): the tracking-controller configuration that
 * relocalizes a visitor against a tour's printed codes, with the two
 * guardrails the reviews ordered:
 *
 * - **A per-code VOTE BUDGET** (review #6): the controller dispatches a
 *   fresh vote set on EVERY locked frame, so an unbounded visitor standing
 *   at the poster would inject thousands of near-identical synthetic GPS
 *   points and pin the alignment centroid to the poster. The first
 *   {@link MAX_VOTED_LOCKS_PER_CODE} locked frames per code vote; later
 *   locks still track (marker, readout) but write nothing.
 * - **The measured vote geometry** (Tour Viewer authoring plan
 *   2026-09-28-0953, M0b/M0c, D13): {@link VIEWER_VOTE_COUNT} votes per lock on
 *   a ring of {@link VIEWER_VOTE_BASELINE_M} in the code's plane. The ring
 *   used to be capped at 2 m on the reasoning that a wide ring amplifies
 *   the saved code's heading error (delta #6); M0b measured the opposite -
 *   the alignment takes the saved code's heading error unchanged at every
 *   radius from 5 to 100 m, while the 2 m ring left the heading 6-31° off
 *   after a scan because it has almost no rotational lever against the GPS.
 * - **The keep-alive** (M0b/M0c, owner decisions D8/D9): every voted lock,
 *   from the FIRST on, hands the stable pose its votes were built from to
 *   {@link ViewerPipelineDeps.keepAlive}, which re-votes from it on every
 *   device GPS fix - full strength for {@link VIEWER_KEEP_ALIVE_HOLD_MS}
 *   after the code's last lock, then fading to zero over
 *   {@link VIEWER_KEEP_ALIVE_FADE_MS} (`qr-vote-keep-alive.ts`). The pose
 *   has to be KEPT because after the budget the config stops evaluating the
 *   stable pose. A kept pose carries a hold for one hold window at most: a
 *   re-scan of a spent code the keep-alive does not hold from a fresh pose
 *   (the pose outlived the window, another code took over, or the odometry
 *   frame changed) re-arms that code's budget, so the re-scan votes afresh
 *   from a fresh stable pose (M2b review #1). Under the core's shipped
 *   hard outlier trim the hand-off to GPS above a 5 m bias is one jump
 *   (M0c); the soft trimming that makes it smooth is the per-entry override
 *   the viewer turns on before an entry's first vote (`viewer-vote-sink.ts`,
 *   M2e).
 *
 * - **A code the moved-code check ignores** (authoring plan
 *   2026-09-28-0953 §3.6, D20, M5c): {@link ViewerPipelineDeps.isIgnored}
 *   is read before anything else a lock costs - no fused pose, no vote, no
 *   keep-alive restart or budget re-arm - and its lock is reported to
 *   {@link ViewerPipelineDeps.onIgnoredLock} instead of `onLocked`.
 *
 * The level lookup is the deferred NEGATIVE CACHE (delta #8): a scanned
 * code with no `qr/<c>.json` in the open tour resolves a geo-less
 * placeholder — cached per text by the controller — instead of rejecting,
 * which would flap the controller between error and scanning at the
 * detection cadence.
 */

import type { RecordGpsEventPayload } from "gps-plus-slam-app-framework/state";
import type {
  QrDetectionEvent,
  QrSolvePoseInput,
  QrTrackingControllerConfig,
  QrTrackingStatus,
} from "gps-plus-slam-app-framework/ar/qr/qr-tracking-controller";
import type {
  CameraIntrinsics,
  Pose,
  QrPoseSolution,
} from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import type {
  QrFrontEnd,
  RgbaImage,
} from "gps-plus-slam-app-framework/ar/qr/qr-frontend";
import type { QrLevel } from "gps-plus-slam-app-framework/ar/qr/qr-level";

import { qrCodeId } from "gps-plus-slam-app-framework/utils/qr-payload/qr-code-id";
import {
  createQrVoteBudget,
  MAX_VOTED_LOCKS_PER_CODE,
  type QrVoteBudget,
} from "gps-plus-slam-app-framework/ar/qr/qr-vote-budget";

import {
  createQrVoteKeepAlive,
  type KeepAlivePhase,
  type QrVoteKeepAlive,
} from "./qr-vote-keep-alive.js";

/**
 * Synthetic per-vote GPS accuracy (m), the vote weight's input. It barely
 * matters: the core weighs `1/max(acc, 1 m)^0.1`, 0.85 here against 0.90
 * for a 3 m fix (M0's `accuracy 1 m` arm changed nothing).
 */
export const VIEWER_SYNTHETIC_ACCURACY_M = 5;
/**
 * Ring radius (m) of the votes in the code's plane (M0b/M0c/M2a). Rests
 * on: the pre-scan walks the harnesses model (49 s and 599 s), 8 votes per
 * lock (the radius was not re-swept at D13's 16), and the solver's
 * settings. The heading after a scan (4 votes, B = 8 m) was 18.1° at 2 m,
 * 3.4° at 10 m, 0.45° at 30 m; a 10 m ring met the position rule but left
 * 27-43° of heading error through the hand-off (M0b), and 2.8-6.3° by the
 * keep-alive's end under M2a's soft setting (against 0.34° at 30 m). What
 * would reverse 30 m: a saved code with a heading error near 9.5° (its far
 * ring points then cross the 5 m hard trim, M0b).
 */
export const VIEWER_VOTE_BASELINE_M = 30;
/**
 * Correspondences per lock (`buildQrGpsVotes` count), and per keep-alive
 * fix at full strength: owner decision D13 (2026-09-30), on M2a's count
 * lever. Rests on: the 30 m ring, B = 8 m, exact odometry and no GPS noise,
 * M2a's soft outlier setting, the rule of plan §3.2. 8 met the rule on a
 * 49 s pre-scan walk but left the code 0.31-0.37 m off after 8+ minutes of
 * GPS, and 0.54-0.58 m with the bias toward the code's face; 16 met it on
 * every measured arm up to a 15-minute walk (0.27-0.28 m at 900 s), and
 * the keep-alive held 0.32 m at the run's end (0.64 m at 8). 24 added
 * margin (0.12 m at 599 s) for 3x the solver input. What would reverse
 * 16: the phone's solver cost per fix (unmeasured, 2x the input of 8), a
 * multi-code session, or walks beyond about 16-17 minutes (extrapolated).
 */
export const VIEWER_VOTE_COUNT = 16;
/**
 * The keep-alive's full-strength hold after the kept code's last lock (ms):
 * the owner's "about two minutes" (D8: tracking drifts little for one to
 * two minutes, then 0.5-1 m). M0c swept 60-180 s at a 120 s fade: every
 * value met the rule under soft trimming; under the hard trim a longer hold
 * only postponed the hand-off jump.
 */
export const VIEWER_KEEP_ALIVE_HOLD_MS = 120_000;
/**
 * The keep-alive's linear fade to zero after the hold (ms). M0c swept
 * 60-180 s at a 120 s hold: all met the rule under soft trimming. What
 * would reverse it: no hold with a 120 s fade (0.64 m inside the rule's
 * 120 s window). Supersedes D9's 240 s fade (owner, after M0c).
 */
export const VIEWER_KEEP_ALIVE_FADE_MS = 120_000;
/**
 * Locked frames per code that actually vote (review #6); M5 tunes.
 *
 * Re-exported from the framework rather than declared here since PR #385:
 * the RecorderApp wired the same controller with the same vote count and NO
 * budget, so this was shared behaviour living in one app. The name
 * stays because the status line and this module's tests read it.
 */
export { MAX_VOTED_LOCKS_PER_CODE };

/** The negative-cache placeholder: geo-less, size-less — never solves,
 *  never votes, and the controller caches it per decoded text. */
const NO_LEVEL_PLACEHOLDER: QrLevel = { version: 1, qr: {} };

/** The device/store functions the viewer pipeline needs — seam-injected. */
export interface ViewerPipelineDeps {
  frontEnd: QrFrontEnd;
  solvePose(input: QrSolvePoseInput): QrPoseSolution | null;
  getIntrinsics(image: RgbaImage): CameraIntrinsics | null;
  /** The open tour's levels (`TourSession.loadQrLevels()`), or null when
   *  no tour is open — every code then reads as unknown. */
  getLevels(): ReadonlyMap<string, QrLevel> | null;
  /** One voted lock's synthetic GPS votes, all at once: the viewer stores
   *  them as ONE `recordGpsEventBatch` - one solve per lock (authoring plan
   *  2026-09-28-0953 D18; `viewer-vote-sink.ts`). */
  dispatchVotes(payloads: readonly RecordGpsEventPayload[]): void;
  /** Can the store ACCEPT votes right now? `recordGpsEvent` silently
   *  no-ops until the session zero exists (the first device fix, or since
   *  QR-first M1 the code's own geo once its pose is stable) — charging
   *  the budget for dropped votes would tell the visitor "Relocalized"
   *  after writing nothing (M4 milestone review #2). */
  canAcceptVotes(): boolean;
  /** The STABLE aggregated pose for a code, or null while converging —
   *  the same gate minting uses (M4 milestone review #3): raw single-frame
   *  solves are the jittery pose the plan rejected, and the controller
   *  skips the vote (budget untouched) while this returns null. */
  resolveStablePose(text: string): Pose | null;
  recordDetection(event: QrDetectionEvent): void;
  onError(message: string): void;
  onStatus?(status: QrTrackingStatus): void;
  /** A scanned code with no level in this tour (fires once per fetch). */
  onUnknownCode?(code: string): void;
  /** A level that exists but cannot solve (no printed size) — without
   *  this the visitor gets NO feedback at all for that code (M4 milestone
   *  review #5). */
  onUnusableLevel?(code: string): void;
  /** A locked frame's votes were dispatched (budget progress for the UI). */
  onVotedLock?(text: string, votedLocks: number): void;
  /** The controller locked a code against its level. The framework
   *  dispatches the frame's votes first and reports the lock after them
   *  (`qr-tracking-controller.ts`), so `onVotedLock` may precede this on
   *  the first lock. `hasVoted`: whether this code has cast votes in this
   *  AR entry (this frame or an earlier one) - the scan gate passes only on
   *  such a lock (M5; authoring plan 2026-09-28-0953 §2.2 B3). */
  onLocked?(level: QrLevel, hasVoted: boolean): void;
  /** The level this decoded text resolved to (`null` when the tour has
   *  none). Resolving the id is ASYNC, so the app caches the answer here
   *  and the synchronous callbacks — the debug view, the image planes —
   *  read the cache instead of re-deriving it. */
  onLevelResolved?(
    text: string,
    level: QrLevel | null,
    /** The level id the text hashes to; null when it could not be hashed. */
    levelId: string | null,
  ): void;
  /** Whether the moved-code check made the viewer ignore this code (keyed
   *  by its level id, D20 M5c): read FIRST on every lock, before the fused
   *  pose is computed (§7j #16). Absent: no code is ignored. */
  isIgnored?(text: string): boolean;
  /** A lock of an ignored code: it cast nothing and changed nothing; the
   *  app says so (the gate's "code ignored" pass, the status line). */
  onIgnoredLock?(text: string, level: QrLevel): void;
  /** A voted lock's stable pose (raw WebXR), the one its votes were built
   *  from, at the lock's time: what the moved-code check pins the code on. */
  onVotedPose?(
    code: { text: string; qrPoseWorld: Pose; level: QrLevel },
    atMs: number,
  ): void;
  /** The code's keep-alive (`createViewerKeepAlive`): each voted lock hands
   *  it the stable pose the votes were built from, every other lock is a
   *  re-scan that restarts its hold while that pose is fresh, and re-arms
   *  a spent code's budget when it is not. Casting its votes per device fix
   *  is the caller's (`viewer-placement.ts`). Absent: no keep-alive, and a
   *  spent code stays spent. */
  keepAlive?: QrVoteKeepAlive;
  /** The per-code vote budget, when the app must reset it itself - the
   *  viewer does at a tour switch, which the pipeline outlives (M2b review
   *  #6). Absent: the config owns one for its lifetime. */
  voteBudget?: QrVoteBudget;
  /** The clock of the detection timestamps (the controller's `now`), which
   *  the keep-alive's hold runs on. Absent: the controller's default,
   *  `Date.now`. */
  now?: () => number;
}

/**
 * The vote half of a pipeline's deps: one AR entry's vote sink, keep-alive,
 * vote budget and moved-code checks, owned by the viewer placement
 * (`viewer-placement.ts`). The visitor's pipeline and a creator's at a code
 * the tour stores both take it, so a code votes by one path.
 */
export type CodeVoteDeps = Required<
  Pick<
    ViewerPipelineDeps,
    | "dispatchVotes"
    | "canAcceptVotes"
    | "resolveStablePose"
    | "keepAlive"
    | "voteBudget"
    | "isIgnored"
    | "onIgnoredLock"
    | "onVotedPose"
    | "onVotedLock"
    | "onLevelResolved"
  >
> & {
  /** Every detection, before the pipeline's own handling of it: the code
   *  and pose a lock reports on. */
  noteDetection(event: QrDetectionEvent): void;
};

/** What a pipeline hands the vote half (`CodeVoteDeps`). */
export interface CodeVoteOptions {
  /** The stable pose a frame's votes are built from; null: this frame
   *  casts none (still converging, or the pipeline's own rule says no). */
  resolvePose: (text: string) => Pose | null;
  /** Whether the pipeline these deps were made for is still the
   *  session's: a late callback of an ended one changes nothing. */
  live: () => boolean;
}

/** The viewer's keep-alive, with the measured schedule (M0b/M0c). */
export function createViewerKeepAlive(): QrVoteKeepAlive {
  return createQrVoteKeepAlive({
    holdMs: VIEWER_KEEP_ALIVE_HOLD_MS,
    fadeMs: VIEWER_KEEP_ALIVE_FADE_MS,
    votesPerFix: VIEWER_VOTE_COUNT,
    baselineM: VIEWER_VOTE_BASELINE_M,
    syntheticAccuracyM: VIEWER_SYNTHETIC_ACCURACY_M,
  });
}

export function buildViewerControllerConfig(
  deps: ViewerPipelineDeps,
): QrTrackingControllerConfig {
  /** The code the CURRENT frame detected — the controller's documented
   *  ordering contract fires `onDetection` synchronously before the same
   *  frame's vote dispatch, which is what lets the budget key by text. */
  let lastDetectedText: string | null = null;
  /** The current frame's detection time (the controller's clock). */
  let lastDetectedAtMs = 0;
  /** The stable pose the current frame's votes are built from: the
   *  controller resolves it right before it builds them. */
  let frameStablePose: { text: string; pose: Pose } | null = null;
  /** Whether the current frame's votes were dispatched. */
  let frameVoted = false;
  /** Keyed by the decoded TEXT. Since a code's identity is now the hash of
   *  that exact text, distinct texts always have distinct ids — so text and
   *  id are equivalent budget keys, and text is the one available
   *  synchronously here. (Under the old `&c=` scheme two different texts
   *  could resolve to one code, which is why that version keyed by the
   *  resolved code instead.) */
  const voteBudget =
    deps.voteBudget ?? createQrVoteBudget(MAX_VOTED_LOCKS_PER_CODE);

  /** A spent code that the keep-alive does not hold from a fresh pose gets
   *  its budget back, BEFORE this frame's stable-pose check: the re-scan's
   *  own frame then votes, from the code's current stable pose, and its
   *  lock keeps that pose (M2b review #1). Without it a re-scan long after
   *  the burst restarted the hold from a pose frozen ~1.25 s after the
   *  first lock, drift and all. */
  function rearmStaleCode(text: string, atMs: number): void {
    if (ignored(text)) return;
    const keepAlive = deps.keepAlive;
    if (keepAlive === undefined || !voteBudget.isSpent(text)) return;
    if (!keepAlive.holdsFreshPose(text, atMs)) voteBudget.forget(text);
  }

  /** A lock that voted hands the keep-alive its pose (a different code
   *  takes over); any other lock of the kept code restarts the hold while
   *  the kept pose is fresh (the keep-alive refuses a stale one). */
  function keepAliveOnLock(text: string, level: QrLevel): void {
    if (frameVoted && frameStablePose?.text === text) {
      deps.onVotedPose?.(
        { text, qrPoseWorld: frameStablePose.pose, level },
        lastDetectedAtMs,
      );
    }
    const keepAlive = deps.keepAlive;
    if (keepAlive === undefined) return;
    const { geo, physicalSizeM } = level.qr;
    if (
      frameVoted &&
      frameStablePose?.text === text &&
      geo !== undefined &&
      physicalSizeM !== undefined
    ) {
      keepAlive.keep(
        {
          text,
          qrPoseWorld: frameStablePose.pose,
          qrGeo: geo,
          sizeM: physicalSizeM,
        },
        lastDetectedAtMs,
      );
    } else {
      keepAlive.relock(text, lastDetectedAtMs);
    }
  }

  const ignored = (text: string): boolean => deps.isIgnored?.(text) === true;

  return {
    frontEnd: deps.frontEnd,
    solvePose: (input) => deps.solvePose(input),
    fetchLevel: async (text) => {
      // NEVER reject (PR #386 review). qrCodeId documents that it throws
      // when Web Crypto is unavailable, and it was awaited here bare. The
      // controller maps a rejection to onError -> setStatus("error") and
      // detect() flips back to "scanning" on the next frame, so the status
      // flaps at the detection cadence - which the module header above
      // already promises will not happen. Worse than in the recorder, which
      // has a backoff ladder: nothing is cached here, so the throw repeats
      // on EVERY detection. Returning the placeholder lets the controller
      // cache it per text and stop asking.
      //
      // WHY SILENCE IS ACCEPTABLE HERE, and it is the load-bearing part
      // (PR #387 review, which rightly asked for it in writing): this branch
      // trades a flapping error for NO signal, and the visitor is told
      // nothing while QR relocalization is dead. That would be the wrong
      // trade if it were reachable in a working session - `onUnusableLevel`
      // exists precisely because no feedback is worse than bad feedback
      // (M4 review #5). It is not: missing Web Crypto means an INSECURE
      // context, and WebXR itself requires a secure one, so a session that
      // reached this code path has `crypto.subtle`. The guard is here for the
      // contract, not for a case a visitor can hit.
      let id: string;
      try {
        id = await qrCodeId(text);
      } catch {
        deps.onLevelResolved?.(text, null, null);
        return NO_LEVEL_PLACEHOLDER;
      }
      const level = deps.getLevels()?.get(id);
      if (level === undefined) {
        deps.onUnknownCode?.(id);
        deps.onLevelResolved?.(text, null, id);
        return NO_LEVEL_PLACEHOLDER;
      }
      if (level.qr.physicalSizeM === undefined) {
        deps.onUnusableLevel?.(id);
      }
      deps.onLevelResolved?.(text, level, id);
      return level;
    },
    dispatchVotes: (votes) => {
      const text = lastDetectedText;
      // false tells the controller nothing was cast, so the code lock
      // releases no deferred anchor.
      if (text === null || ignored(text)) return false;
      if (!deps.canAcceptVotes()) return false; // budget untouched, see the dep
      if (!voteBudget.tryConsume(text)) return false;
      deps.dispatchVotes(votes);
      frameVoted = true;
      deps.onVotedLock?.(text, voteBudget.spentFor(text));
      return true;
    },
    onDetection: (event) => {
      lastDetectedText = event.text;
      lastDetectedAtMs = event.timestamp;
      frameStablePose = null;
      frameVoted = false;
      rearmStaleCode(event.text, event.timestamp);
      deps.recordDetection(event);
    },
    ...(deps.onLocked !== undefined ||
    deps.keepAlive !== undefined ||
    deps.onIgnoredLock !== undefined ||
    deps.onVotedPose !== undefined
      ? {
          onLocked: (_solution: unknown, level: QrLevel) => {
            // The same frame's onDetection set the text, synchronously
            // before this (the controller's ordering contract).
            const text = lastDetectedText;
            if (text !== null && ignored(text)) {
              deps.onIgnoredLock?.(text, level);
              return;
            }
            if (text !== null) keepAliveOnLock(text, level);
            deps.onLocked?.(
              level,
              text !== null && voteBudget.spentFor(text) > 0,
            );
          },
        }
      : {}),
    getIntrinsics: (image) => deps.getIntrinsics(image),
    // A code whose budget is spent casts no more votes, so its stable pose
    // is not evaluated at all (the fused pose costs ~10 ms per lock on the
    // phone; QR near-frontal pose plan §61 #6) - which is why the pose a
    // voted lock used is kept for the keep-alive.
    resolveStablePose: (text) => {
      // The veto first: an ignored code costs no fused pose (§7j #16).
      if (ignored(text) || voteBudget.isSpent(text)) return null;
      const pose = deps.resolveStablePose(text);
      frameStablePose = pose === null ? null : { text, pose };
      return pose;
    },
    onError: (err) => {
      deps.onError(err instanceof Error ? err.message : String(err));
    },
    ...(deps.onStatus !== undefined
      ? { onStatus: (status: QrTrackingStatus) => deps.onStatus?.(status) }
      : {}),
    syntheticAccuracyM: VIEWER_SYNTHETIC_ACCURACY_M,
    voteBaselineM: VIEWER_VOTE_BASELINE_M,
    voteCount: VIEWER_VOTE_COUNT,
    minIntervalMs: 0, // the camera-frame source is the single cadence owner
    ...(deps.now !== undefined ? { now: deps.now } : {}),
  };
}

/** Said in AR when a frame could not be drawn, to a visitor and a creator
 *  alike. */
export const CONTENT_NOT_DRAWN =
  "The tour's content cannot be drawn right now. If it stays away, leave AR and start it again.";

/** What a code the moved-code check ignores means, for a visitor and a
 *  creator alike. */
export const MOVED_CODE_SENTENCE =
  "This code seems to have been moved, so its position is not used.";

/** The line for a code the moved-code check ignores (D20, M5c; §7j #4):
 *  no "Relocalized", no invitation to scan again - the veto would ignore
 *  it. */
export const IGNORED_CODE_LINE = `${MOVED_CODE_SENTENCE} Showing the tour by GPS.`;

/** What the viewer's status line shows — pure, plain-language. */
export function viewerStatusLine(input: {
  status: QrTrackingStatus | null;
  unknownCode: string | null;
  unusableCode?: string | null;
  /** A code the moved-code check ignores, seen or vetoed in this AR entry;
   *  its line replaces every lock and hold line. */
  ignoredCode?: string | null;
  votedLocks: number;
  lockedText: string | null;
  /** Last lock's RMS reprojection error (px) — the on-device placement
   *  quality number M5's probe reads (M4 milestone review #8). */
  reprojectionErrorPx?: number | null;
  /** What the code's fused pose waits for before its first vote
   *  (`visitorFusedHint`, plan §66); null when nothing to say. */
  fusedHint?: string | null;
  /** The keep-alive's phase now (`QrVoteKeepAlive.phase`); what the line
   *  says once the budget is spent. Absent or another code's: no claim. */
  hold?: KeepAlivePhase | null;
  /** Device GPS fixes stored this session (votes not counted). 0: the
   *  code alone places the tour (QR-first M1), the hold's clock means
   *  nothing and no GPS takes over, so the line claims neither. Fewer than
   *  one lock's ring ({@link VIEWER_VOTE_COUNT}): no hand-over claimed, the
   *  countdown kept. Absent: not known, the hold lines as before. */
  deviceFixes?: number;
}): string {
  if (input.unknownCode !== null) {
    return `Code ${input.unknownCode} has no level in this tour.`;
  }
  if (input.unusableCode != null) {
    return `Code ${input.unusableCode}'s level has no printed size — it cannot relocalize.`;
  }
  if (input.ignoredCode != null) return IGNORED_CODE_LINE;
  if (input.status === null) return "";
  if (input.lockedText !== null && input.votedLocks > 0) {
    const quality =
      input.reprojectionErrorPx != null
        ? ` Pose error ${input.reprojectionErrorPx.toFixed(1)} px.`
        : "";
    return input.votedLocks >= MAX_VOTED_LOCKS_PER_CODE
      ? `${holdLine(input.hold, input.lockedText, input.deviceFixes)}${quality}`
      : `Relocalizing — ${String(input.votedLocks)} of ${String(MAX_VOTED_LOCKS_PER_CODE)} vote batches.${quality}`;
  }
  if (input.fusedHint != null) return input.fusedHint;
  return "Scanning for the printed code…";
}

/**
 * The spent-budget line: what the keep-alive does for the locked code. It
 * used to say "placement holds" unconditionally while the votes faded out
 * of the solve (authoring plan 2026-09-28-0953 §2.2 B1).
 */
function holdLine(
  hold: KeepAlivePhase | null | undefined,
  lockedText: string,
  deviceFixes: number | undefined,
): string {
  if (hold == null || hold.kind === "none" || hold.text !== lockedText) {
    return `Relocalized - all ${String(MAX_VOTED_LOCKS_PER_CODE)} vote batches cast.`;
  }
  // No device fix yet (QR-first M1 review #4): the keep-alive casts only per
  // fix, so the votes keep their whole weight and nothing hands over.
  if (deviceFixes === 0) {
    return "Relocalized - the code places the tour (no GPS fix yet).";
  }
  // The phase runs on the clock, the hand-over per fix (PR #620 review):
  // with fewer device fixes than one lock's ring, that ring alone outnumbers
  // the GPS in the solve, so no hand-over is claimed. A floor where the
  // claim is surely false, not the measured hand-over point (M0c's rest on
  // pre-scan walks of 49 s and more); the countdown is true at any count.
  if (
    hold.kind !== "holding" &&
    deviceFixes !== undefined &&
    deviceFixes < VIEWER_VOTE_COUNT
  ) {
    return "Relocalized - the code places the tour (too few GPS fixes yet for GPS to take over).";
  }
  switch (hold.kind) {
    case "holding":
      return `Relocalized - the code holds the placement for ${String(Math.ceil(hold.remainingMs / 1000))} s more.`;
    case "fading":
      return "Relocalized - the code's hold is fading; GPS takes over gradually.";
    case "ended":
      return "The code's hold has ended - GPS places the tour now. Scan the code again to hold it.";
  }
}
