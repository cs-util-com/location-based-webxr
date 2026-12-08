import '../test-setup';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { configureStore } from '@reduxjs/toolkit';
import {
  getRevisitCorrectionInRawFrameAt,
  gpsDataReducer,
  odometryTrackingRestarted,
  revisitCorrectionReceived,
  setRevisitAlignmentEnabled,
  setZeroPos,
  type RevisitCorrectionTransform,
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

  // Why: the producer's own reset (a pose jump it saw) starts a new segment
  // without moving the raw frame, and the alignment solve keeps mapping the
  // finished segment's pairs by its correction chained to the open one. A
  // tile of the finished segment must follow that map on every correction
  // of the open segment, whether it was registered before or after the
  // reset; frozen, it would drift off the corrected path with each one.
  it('follows the chained map for a finished segment, registered before or after a client reset', () => {
    const { group, container, registry, store } = setup();
    store.dispatch(setRevisitAlignmentEnabled(true));
    const early = placedObject(container);
    const late = placedObject(container);
    const before = rawPose(early, group);
    registry.register(early, 15_000);
    store.dispatch(revisitCorrectionReceived(DRIFT));
    store.dispatch(revisitCorrectionReceived(AFTER_CLIENT_RESET));
    registry.register(late, 15_000);
    const first = rawProbes(early, group);
    expect(probeDistance(first, rawProbes(late, group))).toBeLessThan(1e-9);
    expect(
      poseError(oracle(store, 15_000), 15_000, before, rawPose(early, group))
    ).toBeLessThan(1e-9);

    store.dispatch(revisitCorrectionReceived(OPEN_SEGMENT_LATER));
    for (const tile of [early, late]) {
      expect(registry.has(tile)).toBe(true);
      expect(
        poseError(oracle(store, 15_000), 15_000, before, rawPose(tile, group))
      ).toBeLessThan(1e-9);
    }
    expect(probeDistance(first, rawProbes(early, group))).toBeGreaterThan(0.2);
    expect(registry.lastApplied).toMatchObject({ segment: 1, moved: 2 });
  });

  // Why: the segment boundary is where the newest segment's own map and the
  // library's chained lookup meet; a tile captured exactly at the open
  // segment's start must land where the library maps that time.
  it('places a tile captured exactly at the segment start by the library map', () => {
    const { group, container, registry, store } = setup();
    store.dispatch(setRevisitAlignmentEnabled(true));
    store.dispatch(revisitCorrectionReceived(DRIFT));
    store.dispatch(revisitCorrectionReceived(AFTER_CLIENT_RESET));
    store.dispatch(revisitCorrectionReceived(OPEN_SEGMENT_LATER));
    const tile = placedObject(container);
    const before = rawPose(tile, group);
    registry.register(tile, 35_000);
    expect(
      poseError(oracle(store, 35_000), 35_000, before, rawPose(tile, group))
    ).toBeLessThan(1e-6);
    expect(registry.has(tile)).toBe(true);
  });

  // Why: the library maps a pose from before the first segment by that
  // segment's map at its start, and the alignment is solved on it; a tile
  // captured then must sit on the same corrected path, not stay raw.
  it('places an object from before the first segment by its map', () => {
    const { group, container, registry, store } = setup();
    store.dispatch(setRevisitAlignmentEnabled(true));
    const object = placedObject(container);
    const before = rawPose(object, group);
    registry.register(object, 5_000);
    store.dispatch(revisitCorrectionReceived(DRIFT));
    expect(registry.has(object)).toBe(true);
    expect(
      poseError(oracle(store, 5_000), 5_000, before, rawPose(object, group))
    ).toBeLessThan(1e-9);
    // Registered while that correction is in force: placed and held.
    const again = placedObject(container, 1);
    registry.register(again, 5_000);
    expect(registry.has(again)).toBe(true);
  });

  // Why: the recorder writes how many objects a switch re-placed into the
  // recording; the count must be the one of that correction: every object
  // it placed, the one from before its first node too.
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
      moved: 3,
    });
  });

  // Why: a correction of an older segment after a newer one (never sent by
  // the feed) must leave the newer placement as it is; the recording must
  // not count it as moved.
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

  // Why: an object taken out of the scene must not be held or written.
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

  // Why: the producer's own reset (a pose jump it saw) starts a new segment
  // without moving the raw frame. A tile whose pose was captured in the
  // finished segment but placed after the reset must still take that
  // segment's last correction, chained into the newest frame, as the
  // alignment solve maps its pairs; left raw it would sit off the corrected
  // path by the whole drift of the finished segment.
  it("A tile placed before a client reset that moved no frame keeps its segment's last correction.", () => {
    const { group, container, registry, store } = setup();
    store.dispatch(revisitCorrectionReceived(DRIFT));
    store.dispatch(revisitCorrectionReceived(AFTER_CLIENT_RESET));
    const tile = placedObject(container);
    const before = rawPose(tile, group);
    const beforeProbes = rawProbes(tile, group);
    registry.register(tile, 15_000);

    // The oracle: the library's own map for a pose at 15 s, in the raw frame.
    store.dispatch(setRevisitAlignmentEnabled(true));
    const f = getRevisitCorrectionInRawFrameAt(
      store.getState() as unknown as Parameters<
        typeof getRevisitCorrectionInRawFrameAt
      >[0],
      15_000
    );
    expect(f).not.toBeNull();
    expect(poseError(f!, 15_000, before, rawPose(tile, group))).toBeLessThan(
      1e-9
    );
    expect(probeDistance(beforeProbes, rawProbes(tile, group))).toBeGreaterThan(
      0.5
    );
    // Held: the open segment's next correction moves the chained map.
    expect(registry.has(tile)).toBe(true);
  });

  // Why: a relocalization moves the raw frame under the tile, and the live
  // feed starts a new segment at every frame move, so the next correction
  // is of a new segment. With the AR-space correction hooked in, that
  // correction must place the tile from its raw pose by the chained map AND
  // keep the jump: before, the tile froze at the relocalization and every
  // later drift correction passed it by.
  it('After a relocalization, the next segment re-places a tile with the jump still applied.', () => {
    const withJump = composedScene();
    const twin = composedScene();
    for (const s of [withJump, twin]) {
      s.revisit.register(s.tile, 15_000);
      s.store.dispatch(revisitCorrectionReceived(DRIFT));
    }
    withJump.store.dispatch(relocalizationObserved(RELOCALIZATION));
    expect(withJump.revisit.has(withJump.tile)).toBe(true);
    const twinFirst = rawProbes(twin.tile, twin.group);
    for (const s of [withJump, twin]) {
      s.store.dispatch(revisitCorrectionReceived(AFTER_RELOCALIZATION));
    }
    // The twin saw no relocalization: its tile holds the revisit placement
    // alone. The same placement, put through the AR-space correction from
    // the tile's capture time, is where the tile must be.
    const control = new THREE.Mesh();
    control.position.copy(twin.tile.position);
    control.quaternion.copy(twin.tile.quaternion);
    control.scale.copy(twin.tile.scale);
    withJump.container.add(control);
    withJump.arSpace.track(control, { capturedAt: 15_000 });
    const got = rawProbes(withJump.tile, withJump.group);
    expect(probeDistance(got, rawProbes(control, withJump.group))).toBeLessThan(
      1e-9
    );
    expect(
      probeDistance(got, rawProbes(twin.tile, twin.group))
    ).toBeGreaterThan(1);
    // And the new segment did move it, by the library's chained map.
    expect(
      probeDistance(twinFirst, rawProbes(twin.tile, twin.group))
    ).toBeGreaterThan(0.05);
    twin.store.dispatch(setRevisitAlignmentEnabled(true));
    expect(
      poseError(
        oracle(twin.store, 15_000),
        15_000,
        twin.before,
        rawPose(twin.tile, twin.group)
      )
    ).toBeLessThan(1e-9);
    for (const s of [withJump, twin]) {
      s.arSpace.dispose();
      s.revisit.dispose();
    }
  });

  // Why: the hook re-dates the AR-space correction on every write. Called
  // on an unrelated dispatch it would do that work once per frame (every
  // recorded pose dispatches), and a write without a new correction would
  // be wasted scene work on the phone.
  it('re-places and calls the hook only when a correction arrives, never per dispatch', () => {
    const { group, container } = sceneWithContainer();
    const placed: number[] = [];
    const registry = createRevisitCorrectionRegistry({
      group,
      onPlaced: (_object, t) => placed.push(t),
    });
    const store = storeWithZero();
    registry.attach(store);
    const tile = placedObject(container);
    registry.register(tile, 15_000);
    expect(placed).toEqual([15_000]);
    store.dispatch(revisitCorrectionReceived(DRIFT));
    expect(placed).toEqual([15_000, 15_000]);
    tile.updateMatrix();
    const pose = tile.matrix.clone();
    for (let i = 0; i < 5; i++) store.dispatch({ type: 'unrelated/tick' });
    expect(placed).toEqual([15_000, 15_000]);
    tile.updateMatrix();
    expect(tile.matrix.equals(pose)).toBe(true);
    // Registered while a correction is in force: placed, and hooked once.
    registry.register(placedObject(container, 1), 16_000);
    expect(placed).toEqual([15_000, 15_000, 16_000]);
    registry.dispose();
  });

  // Why: a producer's reset starts the new segment at the reset
  // (`segmentStartT`), before its first node. A tile captured between the
  // two belongs to the new segment: it must follow it, not freeze with the
  // old one or be mapped by the finished segment.
  it('follows a new segment from its start, before its first node', () => {
    const { container, registry, store } = setup();
    store.dispatch(revisitCorrectionReceived(DRIFT));
    const early = placedObject(container);
    registry.register(early, 37_000);
    store.dispatch(revisitCorrectionReceived(AFTER_CLIENT_RESET));
    expect(registry.has(early)).toBe(true);
    const late = placedObject(container, 1);
    registry.register(late, 36_000);
    expect(registry.has(late)).toBe(true);
    expect(registry.lastApplied).toMatchObject({ segment: 1, moved: 1 });
  });

  // Why: after a frame move the finished segment's correction describes a
  // frame that no longer exists; a tile captured in it after the move must
  // not be mapped by it.
  it('maps by no finished segment from before a frame move', () => {
    const { group, container, registry, store } = setup();
    store.dispatch(revisitCorrectionReceived(DRIFT));
    store.dispatch(originReset(null));
    store.dispatch(revisitCorrectionReceived(AFTER_CLIENT_RESET));
    const tile = placedObject(container);
    const before = rawProbes(tile, group);
    registry.register(tile, 15_000);
    expect(probeDistance(before, rawProbes(tile, group))).toBe(0);
    expect(registry.has(tile)).toBe(false);
  });

  // Why: after a frame move, the segments that start after it are all in
  // the new frame. When the producer later resets itself, the segment that
  // just finished is still in that frame, and a tile captured in it must
  // keep following its chained map. Bounding by the open segment alone
  // would freeze that tile at the producer's reset, off the corrected path.
  it('keeps following a tile of a finished segment that started after a frame move', () => {
    const { group, container, registry, store } = setup();
    store.dispatch(setRevisitAlignmentEnabled(true));
    store.dispatch(revisitCorrectionReceived(DRIFT));
    store.dispatch(originReset(null));
    store.dispatch(revisitCorrectionReceived(AFTER_CLIENT_RESET));
    const tile = placedObject(container);
    const before = rawPose(tile, group);
    registry.register(tile, 45_000);
    expect(registry.has(tile)).toBe(true);
    store.dispatch(
      revisitCorrectionReceived(
        correctionOf(
          [
            [60_000, 0, 0, 0, 0],
            [70_000, 0.5, 0, 0.2, 4],
          ],
          { segment: 2, generation: 3, segmentStartT: 55_000 }
        )
      )
    );
    expect(registry.has(tile)).toBe(true);
    expect(registry.lastApplied).toMatchObject({ segment: 2, moved: 1 });
    expect(
      poseError(oracle(store, 45_000), 45_000, before, rawPose(tile, group))
    ).toBeLessThan(1e-9);
  });

  // Why: the recording's switch note counts what a correction moved; a tile
  // that a later segment's correction places by its finished segment was
  // moved by it, and stays held for the next one.
  it('counts and holds a tile placed by a finished segment', () => {
    const { group, container } = sceneWithContainer();
    const registry = createRevisitCorrectionRegistry({ group });
    const tile = placedObject(container);
    const before = rawProbes(tile, group);
    registry.register(tile, 15_000);
    const store = storeWithZero();
    store.dispatch(revisitCorrectionReceived(DRIFT));
    store.dispatch(revisitCorrectionReceived(AFTER_CLIENT_RESET));
    registry.attach(store);
    expect(registry.lastApplied).toMatchObject({ segment: 1, moved: 1 });
    expect(probeDistance(before, rawProbes(tile, group))).toBeGreaterThan(0.5);
    expect(registry.has(tile)).toBe(true);
  });
});

/** Seg-1 correction of a producer that reset itself at 35 s, frame unmoved. */
const AFTER_CLIENT_RESET = correctionOf(
  [
    [40_000, 0, 0, 0, 0],
    [50_000, 0.6, 0, 0.3, 5],
  ],
  { segment: 1, generation: 2, segmentStartT: 35_000 }
);

/** A later correction of the open segment 1: the drift grew. */
const OPEN_SEGMENT_LATER = correctionOf(
  [
    [40_000, 0, 0, 0, 0],
    [50_000, 0.6, 0, 0.3, 5],
    [60_000, 1.4, 0.1, 0.9, 11],
  ],
  { segment: 1, generation: 3, segmentStartT: 35_000 }
);

/** The live feed's new segment after the relocalization at 24 s. */
const AFTER_RELOCALIZATION = correctionOf(
  [
    [26_000, 0, 0, 0, 0],
    [36_000, 0.4, 0, 0.3, 2],
  ],
  { segment: 1, generation: 2, segmentStartT: 24_000 }
);

/** The library's own raw-frame map at `t` (the switch must be on). */
function oracle(
  store: { getState(): unknown },
  t: number
): RevisitCorrectionTransform {
  const f = getRevisitCorrectionInRawFrameAt(
    store.getState() as Parameters<typeof getRevisitCorrectionInRawFrameAt>[0],
    t
  );
  expect(f).not.toBeNull();
  return f!;
}

/**
 * How far `after` is from `f(t1)` applied to `before`: origin distance plus
 * the angle (rad) between the orientations.
 */
function poseError(
  f: RevisitCorrectionTransform,
  t1: number,
  before: ReturnType<typeof rawPose>,
  after: ReturnType<typeof rawPose>
): number {
  const p = f.correctPosition(t1, before.position);
  const q = new THREE.Quaternion(...f.correctRotation(t1, before.rotation));
  const d = q.invert().multiply(new THREE.Quaternion(...after.rotation));
  const angle = 2 * Math.asin(Math.min(1, Math.hypot(d.x, d.y, d.z)));
  return (
    Math.hypot(
      p[0] - after.position[0],
      p[1] - after.position[1],
      p[2] - after.position[2]
    ) + angle
  );
}

/** A store, both registries wired as the RecorderApp wires them, one tile. */
function composedScene() {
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
  const arSpace = createArSpaceCorrectionRegistry({ group });
  arSpace.attach(store);
  const revisit = createRevisitCorrectionRegistry({
    group,
    onPlaced: (object, t) => {
      arSpace.untrack(object);
      arSpace.track(object, { capturedAt: t });
    },
  });
  revisit.attach(store);
  const tile = placedObject(container);
  const before = rawPose(tile, group);
  return { group, container, store, arSpace, revisit, tile, before };
}

const RELOCALIZATION = {
  t: 24_000,
  tLast: 23_984,
  lastPose: { position: [0, 0, 0] as const, rotation: [0, 0, 0, 1] as const },
  tPrev: 23_968,
  prevPose: { position: [0, 0, 0] as const, rotation: [0, 0, 0, 1] as const },
  newPose: { position: [3, 0, 0] as const, rotation: [0, 0, 0, 1] as const },
};
