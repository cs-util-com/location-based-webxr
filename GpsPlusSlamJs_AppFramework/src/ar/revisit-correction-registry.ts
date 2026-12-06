/**
 * The revisit correction registry: re-places session-placed scene objects
 * when a new revisit correction of the raw odometry arrives. It reads the
 * correction from the store only, so a replayed correction would place
 * content as live did; today only the RecorderApp's live session wires it.
 *
 * An object is registered with the time `t1` its raw pose belongs to (the
 * capture clock, epoch ms, as the correction's node times) and the local
 * transform it holds at that moment (its raw pose `x`). On each new
 * correction `C` its local transform becomes `C_now^-1 * C(t1) * x`, with
 * `C_now` the map after the last node, expressed in its parent's frame.
 * One assignment per object inside the store listener: the switch lands in
 * one frame, and an object placed after the last node stays where it is.
 * The target is computed from the stored `x` every time, so corrections
 * never accumulate.
 *
 * Segments: a correction belongs to the producer's `segment`. An object
 * joins the segment of the first correction whose first node lies at or
 * before its `t1`. A correction of a newer segment, a frame move in the
 * store (a segmenting action or a reference-space reset) and a store swap
 * FREEZE objects: they keep their current local transform and are
 * unregistered, because their raw `x` lives in a frame that has moved. A
 * correction older than the last reset is ignored (one the store still
 * holds after a frame move).
 *
 * The registry writes the local transform like the app would, so it
 * composes with the AR-space correction registry (which keeps every
 * tracked transform in the current raw frame and accepts app writes). It
 * claims nothing: the AR-space correction may hold the same object, and a
 * frame move freezes it here before that registry bakes the jump in.
 *
 * The entries are imperative scene state about three.js objects, outside
 * the store; the correction itself is read from the store's selectors only.
 *
 * Sidecar: `revisit-correction-registry.ts.md`.
 */
import * as THREE from 'three';
import {
  getRevisitCorrection,
  revisitCorrectionTransform,
  type RevisitCorrection,
  type RevisitCorrectionTransform,
} from 'gps-plus-slam-js';
import { parentToGroupOf } from './ar-space-correction-registry';
import { WEBXR_TO_NUE } from './webxr-nue-basis';
import {
  selectOdometryFrameMoves,
  type RootWithOdometryFrame,
} from '../state/odometry-frame-slice';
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

/** The store surface the registry reads. */
interface RevisitCorrectionStore {
  getState(): RootWithOdometryFrame & RootWithRevisitCorrection;
  subscribe(listener: () => void): () => void;
}

export interface RevisitCorrectionRegistry {
  /**
   * Register `object` (a descendant of the group) with its current local
   * transform as its raw pose at `t1` (capture clock, ms). Registering it
   * again restarts it from its current transform. When a correction is
   * already in force, the object is placed at once; when that correction's
   * first node lies after `t1`, the object is left as it is and not
   * registered. Throws a `TypeError` for a non-object, a `RangeError` for
   * a `t1` that is not finite or an object not under the group.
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
   * froze, and those an older segment's correction left as they are, are
   * not counted), or null before the first. Set inside the store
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

/** The rigid map of `transform` at `t`, in raw WebXR. */
function rigidAt(
  transform: RevisitCorrectionTransform,
  t: number
): THREE.Matrix4 {
  const p = transform.correctPosition(t, [0, 0, 0]);
  const q = transform.correctRotation(t, [0, 0, 0, 1]);
  return new THREE.Matrix4().compose(
    new THREE.Vector3(p[0], p[1], p[2]),
    new THREE.Quaternion(q[0], q[1], q[2], q[3]),
    UNIT
  );
}

/** A correction in force: its functions and `C_now^-1`, computed once. */
interface InForce {
  readonly correction: RevisitCorrection;
  readonly transform: RevisitCorrectionTransform;
  readonly nowInverse: THREE.Matrix4;
  readonly firstNode: number;
}

interface Entry {
  readonly t1: number;
  readonly position: THREE.Vector3;
  readonly quaternion: THREE.Quaternion;
  readonly scale: THREE.Vector3;
  /** The segment it joined, or null before its first correction. */
  segment: number | null;
  readonly onRemoved: () => void;
}

function inForce(correction: RevisitCorrection): InForce {
  const transform = revisitCorrectionTransform(correction);
  const times = correction.nodeTimes;
  return {
    correction,
    transform,
    nowInverse: rigidAt(transform, times[times.length - 1]!).invert(),
    firstNode: times[0]!,
  };
}

export function createRevisitCorrectionRegistry(options: {
  /** The node whose local space is the odometry frame (`arWorldGroup`). */
  readonly group: THREE.Object3D;
  /** Which producer's corrections to follow; `'live'` by default. */
  readonly source?: string;
}): RevisitCorrectionRegistry {
  const { group } = options;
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
  let seenMoves = 0;
  let lastApplied: RevisitAppliedCount | null = null;

  function unregister(object: THREE.Object3D, only?: Entry): void {
    const entry = entries.get(object);
    if (entry === undefined || (only !== undefined && entry !== only)) return;
    entries.delete(object);
    object.removeEventListener('removed', entry.onRemoved);
  }

  function freezeAll(): void {
    for (const object of [...entries.keys()]) unregister(object);
  }

  /**
   * `local := P^-1 * B * C_now^-1 * C(t1) * B^-1 * P * x`. Between two
   * nodes the library's map blends two rigid maps and is not rigid itself,
   * so `C(t1)` is applied to the object's origin (`correctPosition`) and to
   * its orientation (`correctRotation`): exact where the object sits.
   */
  function place(object: THREE.Object3D, entry: Entry, c: InForce): void {
    const p = new THREE.Matrix4().fromArray(
      parentToGroupOf(object.parent, group)
    );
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
    const cp = c.transform.correctPosition(entry.t1, [rp.x, rp.y, rp.z]);
    const cq = c.transform.correctRotation(entry.t1, [rq.x, rq.y, rq.z, rq.w]);
    const m = new THREE.Matrix4()
      .copy(p)
      .invert()
      .multiply(WEBXR_TO_GROUP)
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
  }

  /**
   * Join or freeze `entry` for `c`, then place it: `placed`, `kept` (an
   * older correction than the one it follows leaves it as it is) or
   * `frozen`.
   */
  function follow(
    object: THREE.Object3D,
    entry: Entry,
    c: InForce
  ): 'placed' | 'kept' | 'frozen' {
    const segment = c.correction.segment;
    if (entry.segment === null) {
      if (entry.t1 < c.firstNode) return 'frozen';
      entry.segment = segment;
    } else if (entry.segment < segment) {
      return 'frozen';
    } else if (entry.segment > segment) {
      return 'kept';
    }
    place(object, entry, c);
    return 'placed';
  }

  function apply(correction: RevisitCorrection | null): void {
    // A dropped correction (a session reset) moves nothing; a reset of the
    // frame has already frozen what it concerned.
    if (correction === null || correction.segment < minSegment) return;
    const c = inForce(correction);
    current = c;
    maxSeenSegment = Math.max(maxSeenSegment, correction.segment);
    const startMs = performance.now();
    let moved = 0;
    for (const [object, entry] of [...entries]) {
      try {
        const outcome = follow(object, entry, c);
        if (outcome === 'placed') moved++;
        else if (outcome === 'frozen') unregister(object);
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
      const moves = selectOdometryFrameMoves(state);
      if (moves !== seenMoves) {
        seenMoves = moves;
        log.info('odometry frame moved: placed objects frozen');
        reset();
      }
      const correction = selectRevisitCorrection(state, source);
      if (correction !== seenCorrection) {
        seenCorrection = correction;
        apply(correction);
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
        segment: null,
        onRemoved: () => unregister(object, entry),
      };
      if (current !== null && follow(object, entry, current) === 'frozen') {
        return;
      }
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
      const state = store.getState();
      seenMoves = selectOdometryFrameMoves(state);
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
