import '../test-setup';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { configureStore } from '@reduxjs/toolkit';
import {
  gpsDataReducer,
  odometryTrackingRestarted,
  revisitCorrectionReceived,
  setZeroPos,
} from 'gps-plus-slam-js';
import { createRevisitCorrectionRegistry } from './revisit-correction-registry';
import { odometryFrameReducer } from '../state/odometry-frame-slice';
import {
  arSpaceCorrectionReducer,
  relocalizationObserved,
} from '../state/ar-space-correction-slice';
import { createArSpaceCorrectionRegistry } from './ar-space-correction-registry';
import { poseCommitterOf } from './pose-committer';
import { originReset } from '../state/tracking-slice';
import {
  correctionOf,
  placedObject,
  probeDistance,
  rawPose,
  rawProbes,
  replacementError,
  sceneWithContainer,
} from '../test-utils/revisit-correction-fixtures';

function storeWithZero() {
  const store = configureStore({
    reducer: { gpsData: gpsDataReducer, odometryFrame: odometryFrameReducer },
    middleware: (d) => d({ serializableCheck: false, immutableCheck: false }),
  });
  store.dispatch(setZeroPos({ lat: 47.5, lon: 8.7 }));
  return store;
}

/** Node 0 at 10 s with no correction, later nodes drifted and turned. */
const DRIFT = correctionOf([
  [10_000, 0, 0, 0, 0],
  [20_000, 0.8, 0.1, -0.5, 4],
  [30_000, 1.6, 0.3, -1.1, 9],
]);

function setup() {
  const { group, container } = sceneWithContainer();
  const registry = createRevisitCorrectionRegistry({ group });
  const store = storeWithZero();
  registry.attach(store);
  return { group, container, registry, store };
}

describe('createRevisitCorrectionRegistry', () => {
  // Why: the core claim of the feature. Checked through the library's own
  // functions on three probe points (position and rotation), under a
  // rotated, scaled container and a non-trivial alignment, so a missing
  // basis or parent conjugation shows.
  it('re-places a registered object at C_now^-1 C(t1) x', () => {
    const { group, container, registry, store } = setup();
    const object = placedObject(container);
    const before = rawProbes(object, group);
    const beforePose = rawPose(object, group);
    registry.register(object, 15_000);
    store.dispatch(revisitCorrectionReceived(DRIFT));
    const after = rawProbes(object, group);
    expect(
      replacementError(DRIFT, 15_000, beforePose, rawPose(object, group))
    ).toBeLessThan(1e-9);
    // And it really moved: a no-op would also pass for t1 after the last node.
    expect(probeDistance(before, after)).toBeGreaterThan(0.5);
  });

  // Why: content placed after the last node is where the user tapped it in
  // the current frame; moving it would be the bug the user sees first.
  it('leaves an object placed after the last node where it is', () => {
    const { group, container, registry, store } = setup();
    const object = placedObject(container);
    const before = rawProbes(object, group);
    registry.register(object, 31_000);
    store.dispatch(revisitCorrectionReceived(DRIFT));
    expect(probeDistance(before, rawProbes(object, group))).toBeLessThan(1e-9);
    expect(registry.has(object)).toBe(true);
  });

  // Why: the switch must land in one frame (the dispatch itself), and a
  // second correction must replace the first target, never add to it.
  it('lands in the dispatch and never accumulates', () => {
    const { group, container, registry, store } = setup();
    const object = placedObject(container);
    const before = rawPose(object, group);
    registry.register(object, 12_000);
    store.dispatch(revisitCorrectionReceived(DRIFT));
    const second = correctionOf(
      [
        [10_000, 0, 0, 0, 0],
        [20_000, 0.2, 0, 0.1, -2],
        [30_000, 0.5, 0, 0.2, -3],
        [40_000, 0.9, 0.1, 0.4, -6],
      ],
      { generation: 2 }
    );
    store.dispatch(revisitCorrectionReceived(second));
    expect(
      replacementError(second, 12_000, before, rawPose(object, group))
    ).toBeLessThan(1e-9);
  });

  // Why: a replay reads the correction back from JSON; it must put content
  // exactly where the live session did.
  it('re-places a replayed correction exactly as live', () => {
    const live = setup();
    const replay = setup();
    const a = placedObject(live.container);
    const b = placedObject(replay.container);
    live.registry.register(a, 14_000);
    replay.registry.register(b, 14_000);
    live.store.dispatch(revisitCorrectionReceived(DRIFT));
    const recorded = JSON.parse(
      JSON.stringify(revisitCorrectionReceived(DRIFT))
    ) as ReturnType<typeof revisitCorrectionReceived>;
    replay.store.dispatch(recorded);
    expect(b.position.toArray()).toEqual(a.position.toArray());
    expect(b.quaternion.toArray()).toEqual(a.quaternion.toArray());
  });

  // Why: after the raw frame moved, the raw pose x is in a frame that no
  // longer exists; the object must keep its last corrected pose, and the
  // correction the store still holds must not reach later content.
  it.each([
    ['a relocalization', () => relocalizationObserved(RELOCALIZATION)],
    ['a reference-space reset', () => originReset(null)],
    // The library also deletes the held corrections on a tracking restart;
    // the object keeps its corrected pose all the same.
    [
      'a tracking restart',
      () =>
        odometryTrackingRestarted({
          lastValidOdomPos: [0, 0, 0],
          lastValidOdomRot: [0, 0, 0, 1],
          newOdomRot: [0, 0, 0, 1],
        }),
    ],
  ])('freezes and unregisters on %s', (_name, action) => {
    const { group, container, registry, store } = setup();
    const object = placedObject(container);
    registry.register(object, 15_000);
    store.dispatch(revisitCorrectionReceived(DRIFT));
    const corrected = rawProbes(object, group);
    store.dispatch(action());
    expect(registry.has(object)).toBe(false);
    expect(probeDistance(corrected, rawProbes(object, group))).toBe(0);
    // A held correction of the old segment moves nothing registered later.
    const late = placedObject(container, 1);
    const lateBefore = rawProbes(late, group);
    const lateBeforePose = rawPose(late, group);
    registry.register(late, 27_000);
    store.dispatch(revisitCorrectionReceived({ ...DRIFT, generation: 2 }));
    expect(probeDistance(lateBefore, rawProbes(late, group))).toBe(0);
    // A correction of the next segment is followed again.
    const next = correctionOf(
      [
        [26_000, 0, 0, 0, 0],
        [36_000, 0.4, 0, 0.3, 2],
      ],
      { segment: 1, generation: 3 }
    );
    store.dispatch(revisitCorrectionReceived(next));
    const lateAfter = rawProbes(late, group);
    expect(
      replacementError(next, 27_000, lateBeforePose, rawPose(late, group))
    ).toBeLessThan(1e-9);
    expect(probeDistance(lateBefore, lateAfter)).toBeGreaterThan(0.05);
    expect(registry.has(late)).toBe(true);
  });

  // Why: the producer's own reset (a pose jump it saw) shows only as a new
  // segment; content of the old one must freeze, not be re-placed by maps
  // of another frame.
  it('freezes objects of an older segment', () => {
    const { group, container, registry, store } = setup();
    const joined = placedObject(container);
    const recent = placedObject(container, 1);
    registry.register(joined, 15_000);
    store.dispatch(revisitCorrectionReceived(DRIFT));
    registry.register(recent, 31_000);
    const joinedPose = rawProbes(joined, group);
    const recentPose = rawProbes(recent, group);
    const next = correctionOf(
      [
        [40_000, 0, 0, 0, 0],
        [50_000, 0.6, 0, 0.3, 5],
      ],
      { segment: 1, generation: 2 }
    );
    store.dispatch(revisitCorrectionReceived(next));
    expect(registry.has(joined)).toBe(false);
    expect(registry.has(recent)).toBe(false);
    expect(probeDistance(joinedPose, rawProbes(joined, group))).toBe(0);
    expect(probeDistance(recentPose, rawProbes(recent, group))).toBe(0);
  });

  // Why: an object whose t1 lies before the first node has no map in the
  // correction; it must stay put rather than take the first node's map.
  it('freezes an object placed before the first node', () => {
    const { group, container, registry, store } = setup();
    const object = placedObject(container);
    registry.register(object, 5_000);
    const before = rawProbes(object, group);
    store.dispatch(revisitCorrectionReceived(DRIFT));
    expect(registry.has(object)).toBe(false);
    expect(probeDistance(before, rawProbes(object, group))).toBe(0);
    // Registered while that correction is in force: not taken at all.
    registry.register(object, 5_000);
    expect(registry.has(object)).toBe(false);
  });

  // Why: an object taken out of the scene must not be held or written.
  // Why: the recorder writes how many objects a switch re-placed into the
  // recording; the count must be the one of that correction: every object
  // it placed, and not one placed before its first node (that one freezes).
  it('says how many objects the last correction re-placed', () => {
    const { container, registry, store } = setup();
    expect(registry.lastApplied).toBeNull();
    registry.register(placedObject(container), 15_000);
    registry.register(placedObject(container), 31_000);
    registry.register(placedObject(container), 5_000);
    store.dispatch(revisitCorrectionReceived(DRIFT));
    expect(registry.lastApplied).toEqual({
      generation: DRIFT.generation,
      segment: DRIFT.segment,
      moved: 2,
    });
  });

  // Why: an object that follows a newer segment is kept as it is by an
  // older segment's correction; the recording must not count it as moved.
  it('counts no object that a correction of an older segment leaves in place', () => {
    const { container, registry, store } = setup();
    registry.register(placedObject(container), 45_000);
    const next = correctionOf(
      [
        [40_000, 0, 0, 0, 0],
        [50_000, 0.6, 0, 0.3, 5],
      ],
      { segment: 1, generation: 2 }
    );
    store.dispatch(revisitCorrectionReceived(next));
    expect(registry.lastApplied).toMatchObject({ segment: 1, moved: 1 });
    store.dispatch(revisitCorrectionReceived({ ...DRIFT, generation: 3 }));
    expect(registry.lastApplied).toEqual({
      generation: 3,
      segment: DRIFT.segment,
      moved: 0,
    });
  });

  it('unregisters a removed object', () => {
    const { container, registry } = setup();
    const object = placedObject(container);
    registry.register(object, 15_000);
    container.remove(object);
    expect(registry.has(object)).toBe(false);
  });

  // Why: the boundary refuses what cannot be placed instead of writing NaN.
  it('refuses bad input', () => {
    const { container, registry } = setup();
    const object = placedObject(container);
    expect(() => registry.register({} as THREE.Object3D, 1)).toThrow(TypeError);
    expect(() => registry.register(object, Number.NaN)).toThrow(RangeError);
    expect(() => registry.register(new THREE.Mesh(), 1)).toThrow(RangeError);
    expect(registry.size).toBe(0);
  });

  // Why: session end and a store swap must leave content where it is.
  it('freezes everything on dispose and on a store swap', () => {
    const { group, container, registry, store } = setup();
    const object = placedObject(container);
    registry.register(object, 15_000);
    store.dispatch(revisitCorrectionReceived(DRIFT));
    const pose = rawProbes(object, group);
    registry.attach(storeWithZero());
    expect(registry.has(object)).toBe(false);
    registry.register(object, 15_000);
    registry.dispose();
    expect(registry.size).toBe(0);
    store.dispatch(revisitCorrectionReceived({ ...DRIFT, generation: 5 }));
    expect(probeDistance(pose, rawProbes(object, group))).toBe(0);
  });

  // Why: a frame tile is held by both corrections at once. The revisit
  // registry claims no pose, so after a relocalization the AR-space
  // correction's bake must survive the next revisit correction: the revisit
  // registry has frozen the tile and never writes its stale raw pose back.
  it('composes with the AR-space correction on one tile', () => {
    const { group, container } = sceneWithContainer();
    const store = configureStore({
      reducer: {
        gpsData: gpsDataReducer,
        odometryFrame: odometryFrameReducer,
        arSpaceCorrection: arSpaceCorrectionReducer,
      },
      middleware: (d) => d({ serializableCheck: false, immutableCheck: false }),
    });
    store.dispatch(setZeroPos({ lat: 47.5, lon: 8.7 }));
    const revisit = createRevisitCorrectionRegistry({ group });
    revisit.attach(store);
    const arSpace = createArSpaceCorrectionRegistry({ group });
    arSpace.attach(store);
    const tile = placedObject(container);
    const placed = rawProbes(tile, group);
    arSpace.track(tile);
    revisit.register(tile, 15_000);

    store.dispatch(revisitCorrectionReceived(DRIFT));
    const corrected = rawProbes(tile, group);
    expect(probeDistance(placed, corrected)).toBeGreaterThan(0.5);

    store.dispatch(relocalizationObserved(RELOCALIZATION));
    const baked = rawProbes(tile, group);
    expect(revisit.has(tile)).toBe(false);
    expect(probeDistance(corrected, baked)).toBeGreaterThan(1);

    store.dispatch(
      revisitCorrectionReceived(
        correctionOf(
          [
            [26_000, 0, 0, 0, 0],
            [36_000, 0.4, 0, 0.3, 2],
          ],
          { segment: 1, generation: 2 }
        )
      )
    );
    expect(probeDistance(baked, rawProbes(tile, group))).toBe(0);
    expect(poseCommitterOf(tile)).toBe('AR-space correction');
    arSpace.dispose();
    revisit.dispose();
  });
});

const RELOCALIZATION = {
  t: 24_000,
  tLast: 23_984,
  lastPose: { position: [0, 0, 0] as const, rotation: [0, 0, 0, 1] as const },
  tPrev: 23_968,
  prevPose: { position: [0, 0, 0] as const, rotation: [0, 0, 0, 1] as const },
  newPose: { position: [3, 0, 0] as const, rotation: [0, 0, 0, 1] as const },
};
