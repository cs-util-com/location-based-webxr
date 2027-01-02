/**
 * The revisit correction registry: re-places session-placed scene objects
 * when a new revisit correction of the raw odometry arrives. It reads the
 * correction from the store only, so a replayed correction places content as
 * live did; wired by both the RecorderApp's live session
 * (`ar/wire-revisit-correction.ts`) and desktop replay (`replay/replay-mode.ts`).
 *
 * An object is registered with the time `t1` its raw pose belongs to (the
 * capture clock, epoch ms, as the correction's node times) and the local
 * transform it holds at that moment (its raw pose `x`). On each new
 * correction its local transform becomes `C_now^-1 * C(t1) * x`, expressed
 * in its parent's frame: `C(t1)` is the library's map for a pose at `t1`
 * (`getRevisitCorrectionAt`: its segment's correction, chained to the later
 * segments), `C_now` the latest correction's map after its last node. Where
 * the library has no map, the object is put back at `x`.
 * One assignment per object inside the store listener: the switch lands in
 * one frame, and an object placed after the last node stays where it is.
 * The target is computed from the stored `x` every time, so corrections
 * never accumulate.
 *
 * Segments: a correction belongs to the producer's `segment`, which starts
 * at its `segmentStartT` (else its first node). While no frame moves, every
 * object follows the library's chained map on every correction, whatever
 * segment holds its `t1`: a finished segment's correction chained to the
 * later ones, and the first segment's for a `t1` before it, as the
 * alignment solve maps its pairs, so objects stay on the corrected path
 * when the open segment's correction changes. A frame move in the store (a
 * segmenting action or a reference-space reset) and a store swap FREEZE
 * objects: they keep their current local transform and are unregistered,
 * because their raw `x` lives in a frame that has moved. After a frame
 * move, a correction of a segment from before it is ignored (one the store
 * still holds), and an object whose `t1` lies before the first segment
 * after it is frozen: its pose belongs to the old frame. A correction of an
 * older segment than one already applied leaves every object as it is.
 *
 * The registry writes the local transform like the app would, so it
 * composes with the AR-space correction registry (which keeps every
 * tracked transform in the current raw frame and accepts app writes). It
 * claims nothing. Given that registry's `onPlaced` hook, it calls it after
 * every write it makes (and once on register when it writes nothing), so a
 * relocalization jump is applied on top of the revisit placement, which is
 * written so that each jump ends up between the drift measured before it
 * and the drift measured after it (`jumpOrder`); a relocalization then
 * freezes nothing here, and only the other frame moves do. Without the hook every frame move freezes, before the AR-space
 * registry bakes the jump in. Work happens only when a correction, a frame
 * move or a relocalization changes in the store, never per dispatch.
 *
 * The entries are imperative scene state about three.js objects, outside
 * the store; the correction itself is read from the store's selectors only.
 *
 * Sidecar: `revisit-correction-registry.ts.md`.
 */
import * as THREE from 'three';
import {
  getRevisitCorrection,
  getRevisitCorrectionAt,
  getRevisitCorrectionInRawFrameAt,
  revisitCorrectionTransform,
  type RevisitCorrection,
  type RevisitCorrectionTransform,
  type Vector3,
} from 'gps-plus-slam-js';

export type { RevisitCorrectionTransform } from 'gps-plus-slam-js';
import { jumpTransform, poseToMatrix4 } from './ar-space-correction';
import { parentToGroupOf } from './ar-space-correction-registry';
import { WEBXR_TO_NUE } from './webxr-nue-basis';
import {
  selectOdometryFrameMoves,
  type RootWithOdometryFrame,
} from '../state/odometry-frame-slice';
import {
  selectArSpaceEpochAt,
  selectArSpaceObservations,
  selectCorrectionTrack,
  type RelocalizationObservation,
  type RootWithArSpaceCorrection,
} from '../state/ar-space-correction-slice';
import { createLogger } from '../utils/logger';

const log = createLogger('RevisitCorrection');

/** The part of the root state a revisit correction is read from. */
export type RootWithRevisitCorrection = Pick<
  Parameters<typeof getRevisitCorrection>[0],
  'gpsData'
>;

/**
 * The latest correction of `source` (`'live'` by default), or null. The
 * library's selector, typed for a root that holds only `gpsData`: it reads
 * nothing else.
 */
export function selectRevisitCorrection(
  state: RootWithRevisitCorrection,
  source = 'live'
): RevisitCorrection | null {
  return getRevisitCorrection(
    state as Parameters<typeof getRevisitCorrection>[0],
    source
  );
}

type LibraryState = Parameters<typeof getRevisitCorrection>[0];

/**
 * The library's map for a raw pose captured at `t` by `source` (`'live'` by
 * default), in the current raw frame (`getRevisitCorrectionInRawFrameAt`):
 * the map the alignment solve applies to a pair at `t`. Follows the
 * alignment switch: null when it is off, without a correction or for a `t`
 * that is not finite; the raw pose is placed then. For content placed by
 * the alignment on read (a reference point's display place), not for the
 * registry's own placement, which follows corrections whatever the switch.
 */
export function selectRevisitCorrectionInRawFrameAt(
  state: RootWithRevisitCorrection,
  t: number,
  source = 'live'
): RevisitCorrectionTransform | null {
  return getRevisitCorrectionInRawFrameAt(state as LibraryState, t, source);
}

/**
 * The stored correction of `source` (`'live'` by default) whose segment
 * holds `t`, or null without one: the segment the library maps a pose
 * captured at `t` by. A segment runs from its start (`segmentStartT`, else
 * its first node time) to the next one's start inclusive, and the first
 * one also holds every earlier time. A new segment can start without a
 * frame move (a node desync, a capture clock restart), so `t` can lie in
 * a finished segment (`gpsData.revisitFinishedCorrections`). Segments from
 * before a frame move are included: content from an earlier frame is the
 * caller's to leave out.
 */
export function selectRevisitSegmentAt(
  state: RootWithRevisitCorrection,
  t: number,
  source = 'live'
): RevisitCorrection | null {
  const open = selectRevisitCorrection(state, source);
  if (open === null) return null;
  const finished = state.gpsData?.revisitFinishedCorrections?.[source] ?? [];
  const segments = [...finished, open].sort(
    (a, b) => segmentStart(a) - segmentStart(b)
  );
  let holder = segments[0]!;
  for (const segment of segments) {
    if (segmentStart(segment) < t) holder = segment;
  }
  return holder;
}

/** The store surface the registry reads. */
interface RevisitCorrectionStore {
  getState(): RootWithOdometryFrame &
    RootWithRevisitCorrection &
    Partial<RootWithArSpaceCorrection>;
  subscribe(listener: () => void): () => void;
}

export interface RevisitCorrectionRegistry {
  /**
   * Register `object` (a descendant of the group) with its current local
   * transform as its raw pose at `t1` (capture clock, ms). Registering it
   * again restarts it from its current transform. When a correction is
   * already in force, the object is placed at once; when `t1` lies before
   * every segment since the last frame move, it is left as it is and not
   * registered. The `onPlaced` hook is called once either way. Throws a
   * `TypeError` for a non-object, a `RangeError` for a `t1` that is not
   * finite or an object not under the group.
   */
  register(object: THREE.Object3D, t1: number): void;
  /** Stop re-placing `object`; it keeps its current transform. */
  unregister(object: THREE.Object3D): void;
  /** Whether `object` is registered. */
  has(object: THREE.Object3D): boolean;
  /** How many objects are registered. */
  readonly size: number;
  /**
   * The last correction applied and how many objects it placed (those it
   * froze are not counted; a correction of an older segment places none),
   * or null before the first. Set inside the store
   * listener, so it is current when the correction's dispatch returns.
   */
  readonly lastApplied: RevisitAppliedCount | null;
  /**
   * Follow `store`: re-place on every new correction of `source`, freeze on
   * every frame move. A store attached before is detached and every object
   * frozen. The correction the store holds now is applied. Returns the
   * detach function.
   */
  attach(store: RevisitCorrectionStore): () => void;
  /** Freeze and unregister every object; ignore corrections seen so far. */
  reset(): void;
  /** Freeze everything and detach. */
  dispose(): void;
}

/** What the last applied correction did. */
interface RevisitAppliedCount {
  readonly generation: number;
  readonly segment: number;
  /** Objects placed by it. */
  readonly moved: number;
}

/** `B`: raw WebXR to the group's odometry frame (NUE). */
const WEBXR_TO_GROUP = WEBXR_TO_NUE;
const GROUP_TO_WEBXR = WEBXR_TO_GROUP.clone().invert();
const UNIT = new THREE.Vector3(1, 1, 1);

/**
 * The rigid map of `transform` at `t`, in raw WebXR. Between two nodes the
 * transform is not rigid itself: the result is then exact at `place`.
 */
function rigidAt(
  transform: RevisitCorrectionTransform,
  t: number,
  place: Vector3 = [0, 0, 0]
): THREE.Matrix4 {
  const q = new THREE.Quaternion(...transform.correctRotation(t, [0, 0, 0, 1]));
  const shift = new THREE.Vector3(...transform.correctPosition(t, place)).sub(
    new THREE.Vector3(...place).applyQuaternion(q)
  );
  return new THREE.Matrix4().compose(shift, q, UNIT);
}

/** A correction in force: its maps and `C_now^-1`, computed once. */
interface InForce {
  readonly correction: RevisitCorrection;
  readonly nowInverse: THREE.Matrix4;
  /** Where its segment starts (`segmentStartT`, else its first node). */
  readonly start: number;
  /**
   * The library's map for a pose at `t` (null: none, place raw). From the
   * segment's start on it is this correction's own `C(t)`, built here once;
   * before it, `getRevisitCorrectionAt` (a finished segment chained to the
   * later ones, or the first segment's map for a `t` before it).
   */
  readonly at: (t: number) => RevisitCorrectionTransform | null;
  /**
   * The earliest `t1` it places: the start of the first segment since the
   * last frame move, or no bound when the frame never moved.
   */
  readonly earliest: number;
}

interface Entry {
  readonly t1: number;
  readonly position: THREE.Vector3;
  readonly quaternion: THREE.Quaternion;
  readonly scale: THREE.Vector3;
  readonly onRemoved: () => void;
}

function segmentStart(correction: RevisitCorrection): number {
  return correction.segmentStartT ?? correction.nodeTimes[0]!;
}

function inForce(
  correction: RevisitCorrection,
  state: RootWithRevisitCorrection,
  source: string,
  minSegment: number
): InForce {
  const transform = revisitCorrectionTransform(correction);
  const times = correction.nodeTimes;
  const finished =
    state.gpsData?.revisitFinishedCorrections?.[source]?.filter(
      (f) => f.segment >= minSegment
    ) ?? [];
  const earliest =
    minSegment === 0
      ? Number.NEGATIVE_INFINITY
      : Math.min(segmentStart(correction), ...finished.map(segmentStart));
  return {
    correction,
    nowInverse: rigidAt(transform, times[times.length - 1]!).invert(),
    start: segmentStart(correction),
    // The newest segment's own map is the library's map for its times; the
    // same functions, without the library's segment lookup, which rounds
    // differently by 1e-7 at a boundary it gives to the finished segment.
    at: (t) =>
      t >= segmentStart(correction)
        ? transform
        : getRevisitCorrectionAt(state as LibraryState, t, source),
    earliest,
  };
}

/**
 * `M * D * M^-1` in the group's frame, with `D` the jump and `M` the
 * correction's map right after it, taken at the camera: the one place whose
 * raw pose is known on both sides of the jump.
 */
function jumpBeforeLaterDrift(
  jump: RelocalizationObservation,
  c: InForce
): THREE.Matrix4 {
  const d = new THREE.Matrix4().fromArray(poseToMatrix4(jumpTransform(jump)));
  const f = c.at(jump.t);
  if (f === null) return d;
  const later = new THREE.Matrix4()
    .copy(WEBXR_TO_GROUP)
    .multiply(c.nowInverse)
    .multiply(rigidAt(f, jump.t, jump.newPose.position))
    .multiply(GROUP_TO_WEBXR);
  return d.premultiply(later).multiply(later.clone().invert());
}

export function createRevisitCorrectionRegistry(options: {
  /** The node whose local space is the odometry frame (`arWorldGroup`). */
  readonly group: THREE.Object3D;
  /** Which producer's corrections to follow; `'live'` by default. */
  readonly source?: string;
  /**
   * Called after every write to an object, with its `t1` (the AR-space
   * correction's `onPlaced`, which dates the write so a relocalization
   * after `t1` is applied on top). It must apply those jumps: a placement
   * across one is written for it. Errors are logged, never thrown.
   */
  readonly onPlaced?: (object: THREE.Object3D, t1: number) => void;
}): RevisitCorrectionRegistry {
  const { group, onPlaced } = options;
  const source = options.source ?? 'live';
  if (!(group instanceof THREE.Object3D)) {
    throw new TypeError(
      'createRevisitCorrectionRegistry: group must be an Object3D'
    );
  }
  const entries = new Map<THREE.Object3D, Entry>();
  let current: InForce | null = null;
  /** Corrections of a segment below this are ignored (held across a reset). */
  let minSegment = 0;
  let maxSeenSegment = -1;
  let unsubscribe: (() => void) | null = null;
  let seenCorrection: RevisitCorrection | null = null;
  /** Frame moves seen (relocalizations left out when the hook is given). */
  let seenMoves = 0;
  let lastApplied: RevisitAppliedCount | null = null;
  let attached: RevisitCorrectionStore | null = null;
  /** `jumpOrder` per epoch, for one correction and one list of jumps. */
  let orders: {
    readonly c: InForce;
    readonly jumps: readonly RelocalizationObservation[];
    readonly byEpoch: Map<number, THREE.Matrix4>;
  } | null = null;

  function unregister(object: THREE.Object3D, only?: Entry): void {
    const entry = entries.get(object);
    if (entry === undefined || (only !== undefined && entry !== only)) return;
    entries.delete(object);
    object.removeEventListener('removed', entry.onRemoved);
  }

  function freezeAll(): void {
    for (const object of [...entries.keys()]) unregister(object);
  }

  /** The frame moves that freeze: with the hook, not relocalizations. */
  function freezingMoves(store: RevisitCorrectionStore): number {
    const state = store.getState();
    const moves = selectOdometryFrameMoves(state);
    if (onPlaced === undefined) return moves;
    const relocalizations = selectArSpaceObservations(state).length;
    return moves - relocalizations;
  }

  function placedHook(object: THREE.Object3D, t1: number): void {
    if (onPlaced === undefined) return;
    try {
      onPlaced(object, t1);
    } catch (error) {
      log.error(`onPlaced hook failed: ${String(error)}`);
    }
  }

  /**
   * What a placement at `t1` needs before the hook puts the jumps after
   * `t1` on its left, in the group's frame; null without such a jump.
   *
   * The library's map `M(t) = C_now^-1 * C(t)` knows no jump. A jump `D` at
   * `tau` belongs between the drift before it and the drift after it, and
   * the drift after it is `M(tau)`: the placement is
   * `M(tau) * D * M(tau)^-1 * M(t1)`, over the jumps oldest first. The hook
   * applies `Delta = D_n * ... * D_e` after everything, so
   * `Delta^-1 * product(M(tau_j) * D_j * M(tau_j)^-1)` goes in front of it.
   * It is the identity while no correction measured drift after the jump.
   */
  function jumpOrder(t1: number, c: InForce): THREE.Matrix4 | null {
    if (onPlaced === undefined || attached === null) return null;
    const state = attached.getState();
    const jumps = selectArSpaceObservations(state);
    const epoch = selectArSpaceEpochAt(state, t1);
    if (epoch === jumps.length) return null;
    if (orders === null || orders.c !== c || orders.jumps !== jumps) {
      orders = { c, jumps, byEpoch: new Map() };
    }
    let order = orders.byEpoch.get(epoch);
    if (order === undefined) {
      order = new THREE.Matrix4();
      for (const jump of jumps.slice(epoch)) {
        order.premultiply(jumpBeforeLaterDrift(jump, c));
      }
      const delta = poseToMatrix4(selectCorrectionTrack(state)[epoch]!);
      order.premultiply(new THREE.Matrix4().fromArray(delta).invert());
      orders.byEpoch.set(epoch, order);
    }
    return order;
  }

  /**
   * `local := P^-1 * B * C_now^-1 * C(t1) * B^-1 * P * x`, with `jumpOrder`
   * after `P^-1` when a relocalization followed `t1`. Between two
   * nodes the library's map blends two rigid maps and is not rigid itself,
   * so `C(t1)` is applied to the object's origin (`correctPosition`) and to
   * its orientation (`correctRotation`): exact where the object sits.
   * Without a map for `t1` the raw `x` is written back. Calls the hook.
   */
  function place(object: THREE.Object3D, entry: Entry, c: InForce): void {
    const p = new THREE.Matrix4().fromArray(
      parentToGroupOf(object.parent, group)
    );
    const f = c.at(entry.t1);
    if (f === null) {
      object.position.copy(entry.position);
      object.quaternion.copy(entry.quaternion);
      object.scale.copy(entry.scale);
      if (!object.matrixAutoUpdate) object.updateMatrix();
      object.matrixWorldNeedsUpdate = true;
      placedHook(object, entry.t1);
      return;
    }
    const raw = new THREE.Matrix4()
      .copy(GROUP_TO_WEBXR)
      .multiply(p)
      .multiply(
        new THREE.Matrix4().compose(
          entry.position,
          entry.quaternion,
          entry.scale
        )
      );
    const rp = new THREE.Vector3();
    const rq = new THREE.Quaternion();
    const rs = new THREE.Vector3();
    raw.decompose(rp, rq, rs);
    const cp = f.correctPosition(entry.t1, [rp.x, rp.y, rp.z]);
    const cq = f.correctRotation(entry.t1, [rq.x, rq.y, rq.z, rq.w]);
    const m = new THREE.Matrix4().copy(p).invert();
    const order = jumpOrder(entry.t1, c);
    if (order !== null) m.multiply(order);
    m.multiply(WEBXR_TO_GROUP)
      .multiply(c.nowInverse)
      .multiply(
        new THREE.Matrix4().compose(
          new THREE.Vector3(cp[0], cp[1], cp[2]),
          new THREE.Quaternion(cq[0], cq[1], cq[2], cq[3]),
          rs
        )
      );
    m.decompose(object.position, object.quaternion, new THREE.Vector3());
    object.scale.copy(entry.scale);
    if (!object.matrixAutoUpdate) object.matrix.copy(m);
    object.matrixWorldNeedsUpdate = true;
    placedHook(object, entry.t1);
  }

  /**
   * Place `entry` by `c` (`placed`), or `frozen` when its `t1` lies before
   * every segment since the last frame move.
   */
  function follow(
    object: THREE.Object3D,
    entry: Entry,
    c: InForce
  ): 'placed' | 'frozen' {
    if (entry.t1 < c.earliest) return 'frozen';
    place(object, entry, c);
    return 'placed';
  }

  function apply(
    correction: RevisitCorrection | null,
    state: RootWithRevisitCorrection
  ): void {
    // A dropped correction (a session reset) moves nothing; a reset of the
    // frame has already frozen what it concerned.
    if (correction === null || correction.segment < minSegment) return;
    if (correction.segment < maxSeenSegment) {
      // Never produced by the feed: the newer segment's placement stands.
      lastApplied = {
        generation: correction.generation,
        segment: correction.segment,
        moved: 0,
      };
      return;
    }
    const c = inForce(correction, state, source, minSegment);
    current = c;
    maxSeenSegment = Math.max(maxSeenSegment, correction.segment);
    const startMs = performance.now();
    let moved = 0;
    for (const [object, entry] of [...entries]) {
      try {
        if (follow(object, entry, c) === 'placed') moved++;
        else unregister(object);
      } catch (error) {
        // One broken object must not keep the others from their place.
        log.error(`re-placing one object failed; frozen: ${String(error)}`);
        unregister(object);
      }
    }
    lastApplied = {
      generation: correction.generation,
      segment: correction.segment,
      moved,
    };
    log.info(
      `correction ${correction.generation} (segment ${correction.segment}): ` +
        `${moved} objects re-placed in ${(performance.now() - startMs).toFixed(1)} ms`
    );
  }

  function reset(): void {
    freezeAll();
    current = null;
    minSegment = maxSeenSegment + 1;
  }

  function sync(store: RevisitCorrectionStore): void {
    try {
      const state = store.getState();
      const moves = freezingMoves(store);
      if (moves !== seenMoves) {
        seenMoves = moves;
        log.info('odometry frame moved: placed objects frozen');
        reset();
      }
      const correction = selectRevisitCorrection(state, source);
      if (correction !== seenCorrection) {
        seenCorrection = correction;
        apply(correction, state);
      }
    } catch (error) {
      // Never out of the app's dispatch (a GPS fix, a recorded frame).
      log.error(`revisit correction sync failed; skipped: ${String(error)}`);
    }
  }

  return {
    register(object, t1) {
      if (!(object instanceof THREE.Object3D)) {
        throw new TypeError('register: object must be an Object3D');
      }
      if (typeof t1 !== 'number' || !Number.isFinite(t1)) {
        throw new RangeError(`register: t1 must be a finite time, got ${t1}`);
      }
      // Checked before anything changes: throws when not under the group.
      parentToGroupOf(object.parent, group);
      unregister(object);
      const entry: Entry = {
        t1,
        position: object.position.clone(),
        quaternion: object.quaternion.clone(),
        scale: object.scale.clone(),
        onRemoved: () => unregister(object, entry),
      };
      const outcome = current === null ? null : follow(object, entry, current);
      // The raw pose the app wrote is dated too when nothing was placed.
      if (outcome !== 'placed') placedHook(object, t1);
      if (outcome === 'frozen') return;
      entries.set(object, entry);
      object.addEventListener('removed', entry.onRemoved);
    },
    unregister: (object) => unregister(object),
    has: (object) => entries.has(object),
    get size() {
      return entries.size;
    },
    get lastApplied() {
      return lastApplied;
    },
    attach(store) {
      if (unsubscribe !== null) {
        unsubscribe();
        reset();
      }
      attached = store;
      seenMoves = freezingMoves(store);
      seenCorrection = null;
      const detachThis = store.subscribe(() => sync(store));
      unsubscribe = detachThis;
      sync(store);
      return () => {
        if (unsubscribe !== detachThis) return;
        detachThis();
        unsubscribe = null;
      };
    },
    reset,
    dispose() {
      unsubscribe?.();
      unsubscribe = null;
      reset();
    },
  };
}
