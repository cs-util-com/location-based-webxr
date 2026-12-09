/**
 * The capture-time geo join (plan `2026-08-26-1130-capture-time-geo-join`,
 * Revision 2): turn a REPLAYED recording state into world poses for every
 * camera capture, so each one is shown where it was taken. Its one caller
 * is the desktop editor's debug layer (`debug-captures.ts`): a visitor
 * never sees a capture and never runs a join.
 *
 * Pure decision + transform layer — no DOM, no three scene, no fetching.
 * The caller replays the tour zip (`replayRecording` over the streaming
 * ByteSource) and hands this module the result plus the action-type list;
 * this module decides whether the join is TRUSTWORTHY (a declined join
 * places no capture) and computes the poses.
 *
 * FRAME CONTRACT: inputs are the REPLAYED STATE (NUE — the reducer
 * converted raw WebXR action payloads on dispatch); outputs are geo
 * (lat/lon/ABSOLUTE altitude, `fusedGpsFromOdom`'s contract) plus a
 * world-NUE rotation (`alignmentRotation ∘ captureRotation`). The images
 * form a rigid constellation in SLAM space: the whole set shares the
 * final alignment's error (owner-corrected accuracy model, plan Rev 2).
 *
 * @see capture-geo-join.ts.md
 */

import {
  Matrix4 as ThreeMatrix4,
  Quaternion as ThreeQuaternion,
  Vector3 as ThreeVector3,
} from "three";
import { fusedGpsFromOdom } from "gps-plus-slam-app-framework/utils/fused-path";
import { isIdentityMatrix4 } from "gps-plus-slam-app-framework/core";
import { WEBXR_TO_NUE } from "gps-plus-slam-app-framework/ar/webxr-nue-basis";
// The framework already owns the unit-quaternion contract for this exact data
// class (it is what `parseQrLevel` and `mintQrGeoPose` validate with), so the
// replayed-state boundary uses it rather than growing a fourth, looser check.
import { renormalizeUnitQuaternion } from "gps-plus-slam-app-framework/ar/qr/qr-geo-pose-minting";

import { MIN_ALIGNMENT_SAMPLES } from "gps-plus-slam-app-framework/ar/qr/qr-mint-level";
// The list is shared (framework `state/segmenting-actions`): this consumer
// DECLINES such a recording while the recorder's QR fold SEGMENTS it, and two
// copies that drifted would let one accept what the other refuses.
import { SEGMENTING_ACTION_TYPES } from "gps-plus-slam-app-framework/state/segmenting-actions";
import {
  relocalizationObserved,
  selectArSpaceObservations,
  selectCorrectionTrack,
  type ArSpaceCorrectionState,
} from "gps-plus-slam-app-framework/state/ar-space-correction-slice";
import {
  composeRigid,
  epochAt,
  invertRigid,
} from "gps-plus-slam-app-framework/ar/ar-space-correction";
import {
  isMatureAlignment,
  isUsableAlignment,
  type AlignmentMoment,
} from "gps-plus-slam-app-framework/state/alignment-maturity";
import { createGpsExtentTracker } from "gps-plus-slam-app-framework/state/gps-extent-tracker";

type Vec3 = readonly [number, number, number];
type Quat = readonly [number, number, number, number];
type AlignmentMatrix = Parameters<typeof fusedGpsFromOdom>[0];

/** Boundary guard: the structural state carries `readonly number[]`; the
 *  library's `Matrix4` is a 16-tuple. Validate the length once, then the
 *  cast is honest. */
function toAlignmentMatrix(values: readonly number[]): AlignmentMatrix {
  if (values.length !== 16) {
    throw new Error(
      `capture-geo-join: alignmentMatrix must have 16 entries, got ${String(values.length)}`,
    );
  }
  return [...values] as unknown as AlignmentMatrix;
}

/** The slice of the replayed state the join reads — structural on purpose
 *  so tests and the caller need not build a full CombinedRootState. */
export interface ReplayedJoinState {
  /** The raw relocalization observations; absent or empty: none. */
  arSpaceCorrection?: ArSpaceCorrectionState;
  gpsData: {
    zero: { lat: number; lon: number } | null;
    gpsEvents: {
      gpsPositions: readonly unknown[];
      alignmentMatrix: readonly number[];
      alignmentRotation: Quat;
      gpsAccuracyMedian: number | null;
    };
    odometryPath: {
      points: readonly {
        imageFile: string;
        position: Vec3;
        rotation: Quat;
        /** Capture time, epoch ms: picks the capture's raw frame. */
        capturedAt?: number;
        width?: number;
        height?: number;
      }[];
    };
  } | null;
}

export interface CaptureWorldPose {
  imageFile: string;
  geo: { lat: number; lon: number; altitude: number };
  /** World-NUE orientation the camera faced at capture (D3: as captured). */
  rotationNue: Quat;
  width?: number;
  height?: number;
}

export type JoinAssessment =
  | {
      ok: true;
      quality: { pairCount: number; gpsAccuracyMedianM: number | null };
    }
  | { ok: false; reason: string };

/**
 * The oldest recording era this viewer replays without migration. Eras 4
 * and 5 have IDENTICAL action formats (the RecorderApp's own migration
 * says so: era 5 was a state-side rotation-convention change only) — it
 * is eras 1–3 whose payloads are differently framed and would
 * double-convert if replayed raw. Their migration lives in the
 * RecorderApp; promoting it is the filed follow-up, declining is the
 * honest V1. (This milestone's cold review, finding 3: the first cut
 * required === 5 and declined era-4 zips for nothing.)
 */
const MIN_SUPPORTED_ODOM_COORD_VERSION = 4;

/**
 * The newest recording era this viewer knows (the recorder's
 * `session-metadata-record.ts` writes 5). A newer era replays, as
 * `preflightCaptureJoin` only refuses older ones, but what its replay
 * does NOT show proves nothing: its capture actions may be named or
 * framed in a way this build cannot read (PR #638 review).
 */
export const NEWEST_KNOWN_ODOM_COORD_VERSION = 5;

/**
 * The BEFORE-replay half of the decision: era and segment gates run on the
 * cheap inputs (meta + action types) so a declined zip never pays the
 * seconds-long replay. Every `ok: false` means: place no capture.
 */
export function preflightCaptureJoin(
  meta: { odomCoordVersion?: unknown } | null,
  actionTypes: readonly string[],
  options?: {
    /**
     * The caller places captures through {@link computeCaptureGeoJoin},
     * which maps each capture across the relocalizations recorded after it
     * (`Delta(e)`), so a relocalization does not decline the recording. A
     * tracking restart and the old loop-closure action still do. A caller
     * that reads raw poses itself leaves this off.
     */
    readonly correctsRelocalization?: boolean;
  },
): { ok: true } | { ok: false; reason: string } {
  // TYPE-checked, not just compared (PR #367 review): session.json is
  // hand-editable, and `null < 4` is false — a null/string version would
  // otherwise slip PAST the gate into a raw replay of an unknown era.
  if (
    typeof meta?.odomCoordVersion !== "number" ||
    !Number.isInteger(meta.odomCoordVersion) ||
    meta.odomCoordVersion < MIN_SUPPORTED_ODOM_COORD_VERSION
  ) {
    return {
      ok: false,
      reason: "the recording predates the current format (no migration here)",
    };
  }
  for (const type of SEGMENTING_ACTION_TYPES) {
    if (
      options?.correctsRelocalization === true &&
      type === relocalizationObserved.type
    ) {
      continue;
    }
    if (actionTypes.includes(type)) {
      return {
        ok: false,
        reason:
          "the recording's coordinate frame changed mid-walk (tracking restart, relocalization or loop closure)",
      };
    }
  }
  return { ok: true };
}

/**
 * The AFTER-replay half: quality gates on the replayed state. Every
 * `ok: false` carries a plain-words reason (the decline the debug layer
 * shows) and means: place no capture.
 */
export function assessReplayedJoin(state: ReplayedJoinState): JoinAssessment {
  const gpsData = state.gpsData;
  if (gpsData === null) return { ok: false, reason: "no GPS data recorded" };
  if (gpsData.zero === null)
    return { ok: false, reason: "the recording has no GPS origin" };
  const pairCount = gpsData.gpsEvents.gpsPositions.length;
  if (pairCount < MIN_ALIGNMENT_SAMPLES) {
    return {
      ok: false,
      reason: `only ${String(pairCount)} of ${String(MIN_ALIGNMENT_SAMPLES)} GPS fixes needed for a solve`,
    };
  }
  // The empty/degenerate solve ships an IDENTITY alignment — joining on it
  // would place photos at raw odometry metres from the zero, a
  // coherent-looking wrong cloud (cold review finding 8).
  if (gpsData.gpsEvents.alignmentMatrix.length !== 16) {
    return { ok: false, reason: "the recording's alignment data is malformed" };
  }
  if (isIdentityMatrix4(toAlignmentMatrix(gpsData.gpsEvents.alignmentMatrix))) {
    return { ok: false, reason: "the recording's GPS alignment never solved" };
  }
  // The ROTATION from that same solve was read unguarded while the matrix
  // beside it got two checks (PR #376 review). It is destructured straight
  // into a `ThreeQuaternion`, so a short array yields `undefined` components
  // and a non-finite one yields NaN — either way every capture gets a garbage
  // ORIENTATION while the status line still reports "N photos at capture
  // spots". That is the identical failure the position drop-guard below was
  // added to stop, one axis over. Replayed recordings are untrusted disk
  // data, so this is validated rather than assumed.
  //
  // UNIT NORM, not merely length + finiteness (PR #378 review). `[0,0,0,0]`
  // passes both of those, and `Matrix4.compose` turns it into the IDENTITY —
  // so every capture would be placed facing East instead of the direction it
  // was taken, with the status line still reporting success. A non-unit norm
  // shears the plane instead. `renormalizeUnitQuaternion` is the framework's
  // existing contract for exactly this data class, and since PR #383 it
  // enforces length and finiteness too — this file used to carry that
  // prelude at three separate sites, one per review round, which was the
  // signal the check belonged in the callee.
  const rotation = gpsData.gpsEvents.alignmentRotation;
  if (renormalizeUnitQuaternion(rotation) === undefined) {
    return { ok: false, reason: "the recording's alignment data is malformed" };
  }
  if (gpsData.odometryPath.points.length === 0) {
    return { ok: false, reason: "the recording contains no camera captures" };
  }
  return {
    ok: true,
    quality: {
      pairCount,
      gpsAccuracyMedianM: gpsData.gpsEvents.gpsAccuracyMedian,
    },
  };
}

/** An alignment a capture can be placed through: a matrix and its rotation. */
export interface CaptureAlignment {
  readonly matrix: readonly number[];
  readonly rotation: Quat;
  /**
   * The relocalization epoch the alignment was fit in: the observation
   * count when its matrix last changed. Absent: unknown, and a recording
   * that relocalized drops the capture rather than guess its frame.
   */
  readonly epoch?: number;
}

/**
 * The alignment as one capture should use it, validated like the final one:
 * a 16-entry matrix and a unit rotation; anything else is `undefined`, and
 * the capture falls back to the final alignment.
 */
function checkedAlignment(
  a: CaptureAlignment | undefined,
):
  | { matrix: AlignmentMatrix; quat: ThreeQuaternion; epoch?: number }
  | undefined {
  if (a === undefined || a.matrix.length !== 16) return undefined;
  // The store's alignment starts as the IDENTITY, which the maturity rule
  // counts as usable once a zero exists: a pick from before the first solve
  // is refused like an unsolved final one (S1 milestone review #6).
  if (isIdentityMatrix4(toAlignmentMatrix(a.matrix))) return undefined;
  const rotation = renormalizeUnitQuaternion(a.rotation);
  if (rotation === undefined) return undefined;
  const [x, y, z, w] = rotation;
  return {
    matrix: toAlignmentMatrix(a.matrix),
    quat: new ThreeQuaternion(x, y, z, w),
    ...(a.epoch === undefined ? {} : { epoch: a.epoch }),
  };
}

const IDENTITY_PARTS: RigidParts = {
  m: new ThreeMatrix4(),
  q: new ThreeQuaternion(),
};

/**
 * The relocalization correction of one capture: the identity for a
 * recording without observations, undefined when its frame is unknown.
 */
function captureCorrection(
  correction: ReturnType<typeof relocalizationCorrection>,
  point: { readonly capturedAt?: number },
  alignmentEpoch: number | undefined,
): RigidParts | undefined {
  return correction === null
    ? IDENTITY_PARTS
    : correction.forCapture(point.capturedAt, alignmentEpoch);
}

/** `p` moved by the rigid transform. */
function movedBy(delta: RigidParts, p: Vec3): Vec3 {
  const v = new ThreeVector3(...p).applyMatrix4(delta.m);
  return [v.x, v.y, v.z];
}

/** A rigid NUE transform as three.js parts. */
interface RigidParts {
  readonly m: ThreeMatrix4;
  readonly q: ThreeQuaternion;
}

/**
 * The relocalization correction of the join: maps a capture from the raw
 * frame of its epoch into the raw frame of the alignment that places it,
 * `Delta(a)^-1 * Delta(c)` (both in the replayed state's NUE frame, where
 * the captures live). `null` when the recording holds no observation.
 */
function relocalizationCorrection(state: ReplayedJoinState) {
  const observations = selectArSpaceObservations(state);
  if (observations.length === 0) return null;
  const track = selectCorrectionTrack(state);
  const times = observations.map((o) => o.t);
  const n = observations.length;
  const cache = new Map<string, RigidParts>();
  return {
    /** The capture's epoch, or undefined when its time is unknown. */
    epochOf(capturedAt: unknown): number | undefined {
      return typeof capturedAt === "number" && Number.isFinite(capturedAt)
        ? epochAt(times, capturedAt)
        : undefined;
    },
    /**
     * The correction of a capture taken at `capturedAt`, placed through an
     * alignment of epoch `a`; undefined when either frame is unknown.
     */
    forCapture(capturedAt: unknown, a?: number): RigidParts | undefined {
      const c = this.epochOf(capturedAt);
      return c === undefined ? undefined : this.between(c, a);
    },
    /** `Delta(a)^-1 * Delta(c)`; undefined for an unknown epoch `a`. */
    between(c: number, a: number | undefined): RigidParts | undefined {
      if (a === undefined || !Number.isInteger(a) || a < 0 || a > n) {
        return undefined;
      }
      const key = `${String(c)}:${String(a)}`;
      let parts = cache.get(key);
      if (parts === undefined) {
        const t = composeRigid(invertRigid(track[a]!), track[c]!);
        const q = new ThreeQuaternion(...t.rotation).normalize();
        parts = {
          q,
          m: new ThreeMatrix4().compose(
            new ThreeVector3(...t.position),
            q,
            new ThreeVector3(1, 1, 1),
          ),
        };
        cache.set(key, parts);
      }
      return parts;
    },
  };
}

/**
 * Compute every capture's world pose. Call only after
 * {@link assessReplayedJoin} returned `ok` — a null `gpsData`/zero here is
 * a programming error and throws.
 *
 * `alignmentFor` (scan-pass plan S-D11) gives a capture its own alignment -
 * the first settled one after it was taken
 * ({@link createCapturePickTracker}); a capture it does not know, or whose
 * alignment fails the same checks as the final one, uses the final
 * alignment, which is the whole join's behaviour without it.
 *
 * `finalAlignmentEpoch` is the relocalization epoch the final alignment
 * was fit in ({@link CapturePickTracker.fitEpochOf}). It matters only for
 * a recording that relocalized; there a capture placed through the final
 * alignment while it is unknown is dropped, never placed in a guessed
 * frame.
 */
export function computeCaptureGeoJoin(
  state: ReplayedJoinState,
  alignmentFor?: (imageFile: string) => CaptureAlignment | undefined,
  finalAlignmentEpoch?: number,
): CaptureWorldPose[] {
  const gpsData = state.gpsData;
  if (gpsData === null || gpsData.zero === null) {
    throw new Error("capture-geo-join: assess before computing");
  }
  const zero = gpsData.zero;
  const matrix = toAlignmentMatrix(gpsData.gpsEvents.alignmentMatrix);
  // The RENORMALIZED value, not the raw one (PR #380 review). The previous
  // round fixed this for the per-capture rotation and left it here, where it
  // matters MORE: `alignmentQuat` multiplies into every plane at once, and
  // `image-planes.ts` does `mesh.quaternion.copy(...)` with no normalise, so
  // Three composes the matrix as R*|q|^2 - an off-unit alignment scales the
  // whole photo constellation by up to ~0.2 % at the 1e-3 tolerance.
  //
  // This function is exported and re-derives `toAlignmentMatrix` itself, so
  // it already declines to fully trust its input; trusting the rotation while
  // checking the matrix beside it was the same asymmetry this file has now
  // been corrected for three times.
  // Validated by the same shared contract as every other rotation in this
  // file: since PR #383 `renormalizeUnitQuaternion` rejects short and
  // non-finite input itself, so the hand-written prelude that used to sit
  // here (added by the PR #381 review) is gone rather than written a fourth
  // time. This comment asserted the OPPOSITE for one round after the change
  // that invalidated it - the two sibling sites were updated and this one
  // was missed (PR #384 review).
  const alignmentRotation = renormalizeUnitQuaternion(
    gpsData.gpsEvents.alignmentRotation,
  );
  if (alignmentRotation === undefined) {
    throw new Error("capture-geo-join: assess before computing");
  }
  const [ax, ay, az, aw] = alignmentRotation;
  const alignmentQuat = new ThreeQuaternion(ax, ay, az, aw);
  const basisQuat = new ThreeQuaternion().setFromRotationMatrix(WEBXR_TO_NUE);
  const correction = relocalizationCorrection(state);
  return gpsData.odometryPath.points.flatMap((point) => {
    const {
      matrix: pointMatrix,
      quat: pointAlignmentQuat,
      epoch: alignmentEpoch,
    } = checkedAlignment(alignmentFor?.(point.imageFile)) ?? {
      matrix,
      quat: alignmentQuat,
      epoch: finalAlignmentEpoch,
    };
    // Across a relocalization the capture's raw pose is in the frame of
    // its own epoch; it is moved into the frame of the alignment that
    // places it. A capture whose time, or whose alignment's fit epoch, is
    // unknown cannot be given a frame and is dropped, never placed in a
    // guessed one.
    const delta = captureCorrection(correction, point, alignmentEpoch);
    if (delta === undefined) return [];
    const position = movedBy(delta, point.position);
    const geo = fusedGpsFromOdom(pointMatrix, [...position], zero);
    // A capture the solve cannot place is DROPPED, never defaulted (PR #370
    // review). `main.ts` converts these back with
    // `calcRelativeCoordsInMeters(zero, {lat, lon}, altitude, 0)`, so NUE y
    // IS absolute altitude - the old `altitude ?? 0` put every such photo at
    // sea level, hundreds of metres below the visitor at any inland site,
    // while the status line still reported "N photos at capture spots". The
    // join declines when nothing survives, which is the honest answer. Note zero is a VALID altitude here (the fixture's own
    // zero sits at 0), so this keys on missing-or-non-finite, never on falsy.
    if (
      !Number.isFinite(geo.lat) ||
      !Number.isFinite(geo.lon) ||
      geo.altitude === undefined ||
      !Number.isFinite(geo.altitude)
    ) {
      return [];
    }
    // The PER-CAPTURE rotation gets the same treatment as the solve's
    // alignment rotation validated in `assessReplayedJoin` — it comes from
    // the same untrusted replayed state, and the guard added there did not
    // reach it (PR #377 review). A non-finite component survives the position
    // check above, reaches `mesh.quaternion.copy(...)` in `image-planes.ts`,
    // and the plane silently never renders — while `viewerPlanesInfo` still
    // reports "N photos at capture spots", because `count` is
    // `meshes.length`. That is the outcome the position drop-guard exists to
    // prevent, one axis over. Drop the capture rather than place it wrongly.
    // Unit norm too, for the same reason as the alignment rotation above:
    // `[0,0,0,0]` is finite and length-4 and composes to the IDENTITY, which
    // would place this capture facing East rather than dropping it.
    // Use the RETURNED value, not the call as a predicate: that is what
    // `parseQrLevel` and `mintQrGeoPose` do, and it is what makes the
    // writer/reader round-trip exact rather than merely within tolerance.
    // Length and finiteness are the callee's job since PR #383.
    const rotation = renormalizeUnitQuaternion(point.rotation);
    if (rotation === undefined) {
      return [];
    }
    const [cx, cy, cz, cw] = rotation;
    // World orientation. The scene-root convention for a mesh carrying a
    // camera pose is `alignment × WEBXR_TO_NUE × R_webxr` (the same chain
    // qr-author-mode's mint uses). But the replayed STATE stores the
    // CONJUGATED quaternion R_nue = B·R_webxr·B⁻¹ (the reducer relabels the
    // body axes too, serializableTypes' webxrQuaternionToNUE), so
    // A·B·R_webxr = A·(B·R_webxr·B⁻¹)·B = A·R_nue·B — the trailing basis
    // factor is LOAD-BEARING. Without it every plane is yawed 90° about Up
    // (this milestone's cold review, finding 1; the directional test below
    // pins South-facing for a North-looking capture).
    // A relocalization turns the stored NUE rotation on the LEFT, as it
    // turns the position: R_nue' = q_delta * R_nue.
    const captured = new ThreeQuaternion(cx, cy, cz, cw);
    captured.premultiply(delta.q);
    const world = pointAlignmentQuat
      .clone()
      .multiply(captured)
      .multiply(basisQuat);
    // The guard above narrowed altitude to a finite number, so this is a
    // read rather than a default.
    return {
      imageFile: point.imageFile,
      geo: { lat: geo.lat, lon: geo.lon, altitude: geo.altitude },
      rotationNue: [world.x, world.y, world.z, world.w],
      ...(point.width !== undefined ? { width: point.width } : {}),
      ...(point.height !== undefined ? { height: point.height } : {}),
    };
  });
}

/** One moment of the replay as a capture's pick sees it. */
interface CaptureMoment extends AlignmentMoment {
  readonly alignmentMatrix: readonly number[] | null;
  readonly alignmentRotation: Quat | null;
  /** The relocalization epoch its alignment was fit in: the observation
   *  count when the matrix last changed, not the moment's own count. */
  readonly epoch: number;
}

/** A replayed state as far as the pick tracker reads it. */
export interface PickTrackerState {
  readonly arSpaceCorrection?: ArSpaceCorrectionState;
  readonly gpsData: {
    readonly zero: { lat: number; lon: number } | null;
    readonly gpsEvents: {
      readonly gpsPositions: readonly unknown[];
      /** Index-parallel to `gpsPositions`: the odometry of each fix. */
      readonly odometryPositions: readonly (readonly number[])[];
      readonly alignmentMatrix: readonly number[];
      readonly alignmentRotation: Quat;
    };
  } | null;
  /** The store's frame-move count (`selectOdometryFrameMoves`). */
  readonly odometryFrame?: { readonly moves: number };
}

/** Each camera capture's alignment by D33's rule, built during the replay. */
export interface CapturePickTracker {
  /** Feed every replayed action with the state it produced, in order. */
  observe(
    action: { type: string; payload?: unknown },
    state: PickTrackerState,
  ): void;
  /** The photo's picked alignment; undefined for a photo never seen. */
  alignmentFor(imageFile: string): CaptureAlignment | undefined;
  /**
   * The epoch the matrix was fit in, when it is the alignment of the last
   * state observed (the final one, after a whole replay); undefined for
   * any other matrix, or before anything was observed.
   */
  fitEpochOf(matrix: readonly number[]): number | undefined;
}

/** The recorder's photo action: what a capture of this era is. */
export const CAPTURE_ACTION = "gpsData/add2dImage";

function captureImageFile(payload: unknown): string | undefined {
  if (typeof payload !== "object" || payload === null) return undefined;
  const file = (payload as { imageFile?: unknown }).imageFile;
  return typeof file === "string" ? file : undefined;
}

/** Two alignment matrices (or their absence) hold the same values. */
function sameMatrix(
  a: readonly number[] | null,
  b: readonly number[] | null,
): boolean {
  if (a === b) return true;
  if (a === null || b === null || a.length !== b.length) return false;
  return a.every((v, i) => v === b[i]);
}

/**
 * Picks each camera capture's alignment as the replay runs (scan-pass plan
 * S-D11): the first alignment at or after the photo whose session GPS
 * extent reached the shared maturity floor (`state/alignment-maturity`,
 * the same rule as D33's authoring settle), else the last usable one when
 * the walk never settles. A settled pick never moves again.
 *
 * `extentOf` measures a state's GPS extent; by default the framework's
 * tracker over the store's device fixes, bounded by their odometry extent
 * (how far the device itself moved).
 */
export function createCapturePickTracker(options?: {
  readonly extentOf?: (state: PickTrackerState) => number;
}): CapturePickTracker {
  const extentTracker = createGpsExtentTracker();
  const extentOf =
    options?.extentOf ??
    // A replayed state is the store's own: its GPS list holds store fixes.
    ((state: PickTrackerState) =>
      extentTracker.updateFromState(
        state as unknown as Parameters<typeof extentTracker.updateFromState>[0],
      ));
  /** Settled picks: they never move again. */
  const settled = new Map<string, CaptureMoment>();
  /** Open photos: the moment each was taken, and when. */
  const open = new Map<string, { moment: CaptureMoment; seq: number }>();
  /** The latest usable moment, and when. It is the pick of every photo
   *  still open that was taken before it - the shared rule's advance, done
   *  once for all of them, so a walk costs actions + photos rather than
   *  actions x photos (S1 milestone review #10; the property test pins it
   *  to the per-photo fold of `advanceMatureAlignmentPick`). */
  let latestUsable: { moment: CaptureMoment; seq: number } | null = null;
  let seq = 0;
  /** The matrix of the last state observed, and the observation count
   *  when its values last changed: a relocalization leaves the matrix
   *  values untouched, so an alignment fit before a jump keeps the epoch it
   *  was fit in. Compared by value, so a new array with the same 16 numbers
   *  is not a refit. `undefined`: nothing observed yet. */
  let lastMatrix: readonly number[] | null | undefined;
  let fitEpoch = 0;

  function momentOf(state: PickTrackerState): CaptureMoment {
    const gps = state.gpsData;
    const alignmentMatrix = gps?.gpsEvents.alignmentMatrix ?? null;
    if (lastMatrix === undefined || !sameMatrix(alignmentMatrix, lastMatrix)) {
      lastMatrix = alignmentMatrix;
      fitEpoch = selectArSpaceObservations(state).length;
    }
    return {
      alignmentMatrix,
      alignmentRotation: gps?.gpsEvents.alignmentRotation ?? null,
      zero: gps?.zero ?? null,
      gpsExtentM: extentOf(state),
      epoch: fitEpoch,
    };
  }

  return {
    observe(action, state) {
      seq += 1;
      const now = momentOf(state);
      if (isUsableAlignment(now)) {
        latestUsable = { moment: now, seq };
        if (isMatureAlignment(now)) {
          for (const file of open.keys()) settled.set(file, now);
          open.clear();
        }
      }
      if (action.type !== CAPTURE_ACTION) return;
      const file = captureImageFile(action.payload);
      if (file === undefined) return;
      // A file captured again starts over, as a new pick would.
      settled.delete(file);
      open.delete(file);
      if (isMatureAlignment(now)) settled.set(file, now);
      else open.set(file, { moment: now, seq });
    },
    alignmentFor(imageFile) {
      const taken = open.get(imageFile);
      const moment =
        settled.get(imageFile) ??
        (taken === undefined
          ? undefined
          : latestUsable !== null && latestUsable.seq > taken.seq
            ? latestUsable.moment
            : taken.moment);
      if (
        moment === undefined ||
        moment.alignmentMatrix === null ||
        moment.alignmentRotation === null
      ) {
        return undefined;
      }
      return {
        matrix: moment.alignmentMatrix,
        rotation: moment.alignmentRotation,
        epoch: moment.epoch,
      };
    },
    fitEpochOf(matrix) {
      return lastMatrix !== undefined && sameMatrix(matrix, lastMatrix)
        ? fitEpoch
        : undefined;
    },
  };
}
