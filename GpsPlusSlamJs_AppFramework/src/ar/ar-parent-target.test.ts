/**
 * Tests for `createArParentTarget` and the binding registry.
 *
 * Why these tests matter: the binding that moves the AR world group and the
 * deferred anchors that re-place content to T^-1 both read T from here. If
 * the two ever read different values, content carries part of the alignment
 * twice. Maturity decides whether anchors still follow the alignment, so its
 * input (device fixes only, never the synthetic code votes) is pinned too.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import * as THREE from 'three';
import {
  GPS_POINT_SOURCE_DEVICE,
  GPS_POINT_SOURCE_SYNTHETIC_QR,
} from 'gps-plus-slam-js';
import {
  ANCHOR_DEFERRAL_AB_PERIOD_S,
  DEV_WORLD_JUMP_PERIOD_S,
  anchorDeferralFromPage,
  createArParentTarget,
  devWorldJumpFromPage,
  getArParentBinding,
  parseAnchorDeferral,
  parseDevWorldJump,
  registerArParentBinding,
  type ArParentBinding,
} from './ar-parent-target';
import { makeNonTrivialAlignment } from '../test-utils/non-trivial-alignment';
import type { SubscribableStore } from '../state/subscribe-to-selector';

interface FakePoint {
  id: string;
  timestamp: number;
  coordinates: [number, number, number];
  source?: string;
}

interface FakeState {
  gpsData: {
    zero: { lat: number; lon: number } | null;
    gpsEvents: {
      alignmentMatrix: readonly number[] | null;
      gpsPositions: FakePoint[];
      /** NUE odometry of each fix, index-parallel to `gpsPositions`. */
      odometryPositions: [number, number, number][];
    };
  };
  qrDetected?: { frameEpoch?: unknown };
  odometryFrame?: { moves: number };
}

function fakeStore(initial: Partial<FakeState['gpsData']['gpsEvents']> = {}) {
  const listeners = new Set<() => void>();
  let state: FakeState = {
    gpsData: {
      zero: { lat: 47, lon: 8 },
      gpsEvents: {
        alignmentMatrix: initial.alignmentMatrix ?? null,
        gpsPositions: initial.gpsPositions ?? [],
        odometryPositions:
          initial.odometryPositions ?? odometryOf(initial.gpsPositions ?? []),
      },
    },
  };
  const store = {
    getState: () => state,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    set(next: (s: FakeState) => FakeState) {
      state = next(state);
      for (const l of [...listeners]) l();
    },
  };
  return store as typeof store & SubscribableStore;
}

/** The odometry of fixes taken where the device was: their coordinates. */
function odometryOf(points: readonly FakePoint[]): [number, number, number][] {
  return points.map((p) => [...p.coordinates]);
}

let pointId = 0;
/** `n` points along north, spanning `spanM` metres. */
function line(n: number, spanM: number, source?: string): FakePoint[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `p${(pointId += 1)}`,
    timestamp: pointId,
    coordinates: [(spanM * i) / Math.max(1, n - 1), 0, 0] as [
      number,
      number,
      number,
    ],
    ...(source ? { source } : {}),
  }));
}

describe('createArParentTarget', () => {
  it('reads T as the store alignment, and follows it', () => {
    const a = makeNonTrivialAlignment(1);
    const store = fakeStore({ alignmentMatrix: a });
    const target = createArParentTarget(store);
    expect(target.target().toArray()).toEqual([...a]);
    const v = target.version();
    const b = makeNonTrivialAlignment(2);
    store.set((s) => ({
      ...s,
      gpsData: {
        ...s.gpsData,
        gpsEvents: { ...s.gpsData.gpsEvents, alignmentMatrix: b },
      },
    }));
    expect(target.target().toArray()).toEqual([...b]);
    expect(target.version()).toBe(v + 1);
    target.dispose();
  });

  it('ignores a null or non-finite alignment (keeps the last T)', () => {
    const a = makeNonTrivialAlignment(3);
    const store = fakeStore({ alignmentMatrix: a });
    const target = createArParentTarget(store);
    const bad = [...a];
    bad[12] = Number.NaN;
    for (const m of [null, bad]) {
      store.set((s) => ({
        ...s,
        gpsData: {
          ...s.gpsData,
          gpsEvents: { ...s.gpsData.gpsEvents, alignmentMatrix: m },
        },
      }));
      expect(target.target().toArray()).toEqual([...a]);
    }
  });

  it('reads the frame epoch structurally, 0 without the slice', () => {
    const store = fakeStore();
    const target = createArParentTarget(store);
    expect(target.frameEpoch()).toBe(0);
    store.set((s) => ({ ...s, qrDetected: { frameEpoch: 3 } }));
    expect(target.frameEpoch()).toBe(3);
    store.set((s) => ({ ...s, qrDetected: { frameEpoch: 'x' } }));
    expect(target.frameEpoch()).toBe(0);
  });

  // Why: synthetic code votes span tens of metres in one lock; counting them
  // would call a one-code alignment mature and stop the follow phase early.
  it('counts device fixes only for maturity, and keeps it once reached', () => {
    const a = makeNonTrivialAlignment(4);
    const store = fakeStore({
      alignmentMatrix: a,
      gpsPositions: [
        ...line(16, 60, GPS_POINT_SOURCE_SYNTHETIC_QR),
        ...line(5, 10, GPS_POINT_SOURCE_DEVICE),
      ],
    });
    const target = createArParentTarget(store);
    expect(target.isMature()).toBe(false);
    store.set((s) => ({
      ...s,
      gpsData: {
        ...s.gpsData,
        gpsEvents: {
          ...s.gpsData.gpsEvents,
          gpsPositions: [...s.gpsData.gpsEvents.gpsPositions, ...line(5, 40)],
          odometryPositions: odometryOf([
            ...s.gpsData.gpsEvents.gpsPositions,
            ...line(5, 40),
          ]),
        },
      },
    }));
    expect(target.isMature()).toBe(true);
    // A session data reset (positions and alignment gone) keeps it.
    store.set((s) => ({
      ...s,
      gpsData: {
        ...s.gpsData,
        gpsEvents: {
          alignmentMatrix: null,
          gpsPositions: [],
          odometryPositions: [],
        },
      },
    }));
    expect(target.isMature()).toBe(true);
  });

  // Why: one far-off first fix (a cold start is often 20 m off) spans 45 m
  // of GPS on its own. Anchors freeze at maturity, so maturity reached while
  // the device moved under 10 m freezes them at the cold-start error.
  it('is not mature on a far first fix while the device moved under 10 m', () => {
    const a = makeNonTrivialAlignment(5);
    const far: FakePoint = {
      id: 'cold',
      timestamp: 0,
      coordinates: [45, 0, 0],
    };
    const near = line(8, 6);
    const store = fakeStore({
      alignmentMatrix: a,
      gpsPositions: [far, ...near],
      // The device itself walked 6 m north from where the first fix came.
      odometryPositions: [[0, 0, 0], ...odometryOf(near)],
    });
    const target = createArParentTarget(store);
    expect(target.isMature()).toBe(false);
  });

  // Why: a frame move (a tracking restart, a relocalization) leaves the
  // stored odometry in the old frame, so 10 m walked before it and a 30 m
  // jump after it read as 40 m. Tracking loss is when the alignment is
  // worst; counting that jump as walked would mature it there.
  it('is not mature on odometry that spans the floor only across a frame move', () => {
    const fixes = line(10, 60);
    const store = fakeStore({
      alignmentMatrix: makeNonTrivialAlignment(5),
      gpsPositions: fixes.slice(0, 5),
      // 10 m walked in the first frame.
      odometryPositions: odometryOf(line(5, 10)),
    });
    const target = createArParentTarget(store);
    expect(target.isMature()).toBe(false);
    store.set((s) => ({
      ...s,
      odometryFrame: { moves: 1 },
      gpsData: {
        ...s.gpsData,
        gpsEvents: {
          ...s.gpsData.gpsEvents,
          gpsPositions: fixes,
          // The new frame reads 30 m on; the device walks 5 m in it.
          odometryPositions: [
            ...s.gpsData.gpsEvents.odometryPositions,
            ...odometryOf(line(5, 5)).map(
              ([n, u, e]) => [n + 40, u, e] as [number, number, number]
            ),
          ],
        },
      },
    }));
    expect(target.isMature()).toBe(false);
  });

  // Why: the AR loop does not ask for maturity on every store change, and
  // two relocalizations can come between two asks. Folded only when asked,
  // the fixes of both new frames would count as one span, and the jump
  // between those frames would mature the session.
  it('is not mature on two frame moves between two maturity reads', () => {
    const fixes = line(15, 60);
    const store = fakeStore({
      alignmentMatrix: makeNonTrivialAlignment(5),
      gpsPositions: fixes.slice(0, 5),
      odometryPositions: odometryOf(line(5, 5)),
    });
    const target = createArParentTarget(store);
    expect(target.isMature()).toBe(false);
    const shifted = (north: number) =>
      odometryOf(line(5, 5)).map(
        ([n, u, e]) => [n + north, u, e] as [number, number, number]
      );
    // Each new frame: 5 m walked, read 40 m apart from the other.
    for (const [moves, north, upTo] of [
      [1, 40, 10],
      [2, 0, 15],
    ] as const) {
      store.set((s) => ({
        ...s,
        odometryFrame: { moves },
        gpsData: {
          ...s.gpsData,
          gpsEvents: {
            ...s.gpsData.gpsEvents,
            gpsPositions: fixes.slice(0, upTo),
            odometryPositions: [
              ...s.gpsData.gpsEvents.odometryPositions,
              ...shifted(north),
            ],
          },
        },
      }));
    }
    expect(target.isMature()).toBe(false);
  });

  // Why: fixes already stored when the target is made belong to the frame
  // they were made in. Folded only at the first store change, a frame move
  // as that change would count them with the new frame, and the jump
  // between the two frames would mature the session.
  it('is not mature on a frame move as the first store change', () => {
    const fixes = line(15, 60);
    const store = fakeStore({
      alignmentMatrix: makeNonTrivialAlignment(5),
      gpsPositions: fixes.slice(0, 10),
      odometryPositions: odometryOf(line(10, 5)),
    });
    const target = createArParentTarget(store);
    store.set((s) => ({
      ...s,
      odometryFrame: { moves: 1 },
      gpsData: {
        ...s.gpsData,
        gpsEvents: {
          ...s.gpsData.gpsEvents,
          gpsPositions: fixes,
          odometryPositions: [
            ...s.gpsData.gpsEvents.odometryPositions,
            ...odometryOf(line(5, 5)).map(
              ([n, u, e]) => [n + 40, u, e] as [number, number, number]
            ),
          ],
        },
      },
    }));
    expect(target.isMature()).toBe(false);
  });

  // Why: for any fixes, however far apart, maturity must never come while
  // the device's own movement (its odometry extent) is under the floor;
  // the floor is the evidence that the yaw is observable.
  it('is never mature while the odometry extent is under the floor (property)', () => {
    const coordinate = fc.double({ min: -200, max: 200, noNaN: true });
    // Inside a 19.9 m radius: any two odometry positions are under 40 m apart.
    const inDisc = fc
      .tuple(
        fc.double({ min: 0, max: 19.9, noNaN: true }),
        fc.double({ min: 0, max: 2 * Math.PI, noNaN: true })
      )
      .map(
        ([r, th]) =>
          [r * Math.cos(th), 0, r * Math.sin(th)] as [number, number, number]
      );
    fc.assert(
      fc.property(
        fc.array(fc.tuple(coordinate, coordinate, inDisc), {
          minLength: 1,
          maxLength: 40,
        }),
        (fixes) => {
          const points: FakePoint[] = fixes.map(([n, e], i) => ({
            id: `f${String(i)}`,
            timestamp: i,
            coordinates: [n, 0, e],
          }));
          const store = fakeStore({
            alignmentMatrix: makeNonTrivialAlignment(6),
            gpsPositions: points,
            odometryPositions: fixes.map(([, , o]) => o),
          });
          const target = createArParentTarget(store);
          expect(target.isMature()).toBe(false);
          target.dispose();
        }
      ),
      { numRuns: 200 }
    );
  });

  it('starts the session clock at the first tick', () => {
    const target = createArParentTarget(fakeStore());
    target.tick(100);
    expect(target.sessionElapsedS(130)).toBe(30);
    expect(target.sessionElapsedS(Number.NaN)).toBe(0);
  });

  it('composes the dev jump onto T (jump x alignment), once per period', () => {
    const a = makeNonTrivialAlignment(5);
    const store = fakeStore({ alignmentMatrix: a });
    const target = createArParentTarget(store, {
      devJump: { metres: 2, degrees: 10, periodS: DEV_WORLD_JUMP_PERIOD_S },
    });
    const v = target.version();
    target.tick(0);
    target.tick(9.9);
    expect(target.version()).toBe(v);
    target.tick(10);
    const jump = new THREE.Matrix4()
      .makeTranslation(2, 0, 0)
      .multiply(
        new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(10))
      );
    const want = jump.multiply(new THREE.Matrix4().fromArray([...a])).toArray();
    target
      .target()
      .toArray()
      .forEach((v, i) => expect(v).toBeCloseTo(want[i]!, 9));
    expect(target.version()).toBe(v + 1);
    // The alignment changing keeps the jump on top of it.
    const b = makeNonTrivialAlignment(6);
    store.set((s) => ({
      ...s,
      gpsData: {
        ...s.gpsData,
        gpsEvents: { ...s.gpsData.gpsEvents, alignmentMatrix: b },
      },
    }));
    const want2 = new THREE.Matrix4()
      .makeTranslation(2, 0, 0)
      .multiply(new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(10)))
      .multiply(new THREE.Matrix4().fromArray([...b]))
      .toArray();
    target
      .target()
      .toArray()
      .forEach((v, i) => expect(v).toBeCloseTo(want2[i]!, 9));
  });

  it('refuses an invalid dev jump and ignores a zero one', () => {
    const store = fakeStore();
    expect(() =>
      createArParentTarget(store, {
        devJump: { metres: 1, degrees: 0, periodS: 0 },
      })
    ).toThrow(RangeError);
    const target = createArParentTarget(store, {
      devJump: { metres: 0, degrees: 0, periodS: 10 },
    });
    target.tick(0);
    target.tick(100);
    expect(target.version()).toBe(0);
  });
});

describe('the dev jump from the page', () => {
  it('parses metres and degrees, and nothing without them', () => {
    expect(parseDevWorldJump('?devWorldJumpM=3')).toEqual({
      metres: 3,
      degrees: 0,
      periodS: DEV_WORLD_JUMP_PERIOD_S,
    });
    expect(parseDevWorldJump('?devWorldJumpDeg=-5')).toMatchObject({
      degrees: -5,
    });
    expect(parseDevWorldJump('')).toBeNull();
    expect(parseDevWorldJump('?devWorldJumpM=abc')).toBeNull();
  });

  // Why: the switches work in a production build behind ?debug=1, so the
  // address is untrusted input: a huge jump (1e308 m) would turn every
  // transform to NaN after a few jumps and the content would vanish.
  it('clamps the jump to 100 m and 180 deg either way', () => {
    expect(
      parseDevWorldJump('?devWorldJumpM=1e308&devWorldJumpDeg=-1e308')
    ).toEqual({
      metres: 100,
      degrees: -180,
      periodS: DEV_WORLD_JUMP_PERIOD_S,
    });
    expect(
      parseDevWorldJump('?devWorldJumpM=-250&devWorldJumpDeg=200')
    ).toMatchObject({
      metres: -100,
      degrees: 180,
    });
    expect(
      parseDevWorldJump('?devWorldJumpM=100&devWorldJumpDeg=180')
    ).toMatchObject({
      metres: 100,
      degrees: 180,
    });
  });

  // Why: the reader exists only in development builds; vitest runs with
  // `import.meta.env.DEV === true`, a production bundle folds it away
  // (`ar-parent-target.build.test.ts`).
  it('reads the page only under import.meta.env.DEV', () => {
    const g = globalThis as { location?: unknown };
    const before = g.location;
    g.location = { search: '?devWorldJumpM=1' };
    try {
      expect((import.meta as { env?: { DEV?: boolean } }).env?.DEV).toBe(true);
      expect(devWorldJumpFromPage()).toMatchObject({ metres: 1 });
    } finally {
      g.location = before;
    }
  });
});

// Why: `?anchors=0` is the field test's switch for a frame-time comparison
// with the deferral off; any other value, or none, must keep it on, and a
// target says which it is to the anchor sets that read it.
describe('the anchor deferral switch from the page', () => {
  it('is off only for anchors=0', () => {
    expect(parseAnchorDeferral('?anchors=0')).toBe(false);
    expect(parseAnchorDeferral('?debug=1&anchors=0')).toBe(false);
    expect(parseAnchorDeferral('')).toBe(true);
    expect(parseAnchorDeferral('?anchors=1')).toBe(true);
    expect(parseAnchorDeferral('?anchors=')).toBe(true);
    expect(parseAnchorDeferral('?anchors=off')).toBe(true);
  });

  it('reads the page under import.meta.env.DEV, and a target carries it', () => {
    const g = globalThis as { location?: unknown };
    const before = g.location;
    g.location = { search: '?anchors=0' };
    try {
      expect(anchorDeferralFromPage()).toBe(false);
    } finally {
      g.location = before;
    }
    expect(createArParentTarget(fakeStore()).defersAnchors()).toBe(true);
    expect(
      createArParentTarget(fakeStore(), { deferAnchors: false }).defersAnchors()
    ).toBe(false);
  });

  // Why: the field test's frame-time comparison runs in ONE session
  // (`anchors=ab`), so both halves share the scene, the phone's heat and
  // the GPS; the target must say which half a frame belongs to, on the
  // session clock, starting with the deferral on.
  it('parses anchors=ab, and alternates on and off by the session clock', () => {
    expect(parseAnchorDeferral('?anchors=ab')).toBe('ab');
    expect(parseAnchorDeferral('?anchors=AB ')).toBe('ab');
    const target = createArParentTarget(fakeStore(), { deferAnchors: 'ab' });
    // Before the first tick the session has not started: on.
    expect(target.defersAnchors()).toBe(true);
    const p = ANCHOR_DEFERRAL_AB_PERIOD_S;
    const seen: boolean[] = [];
    for (const at of [0, p - 0.01, p, 2 * p - 0.01, 2 * p, 3 * p + 1]) {
      target.tick(100 + at);
      seen.push(target.defersAnchors());
    }
    expect(seen).toEqual([true, true, false, false, true, false]);
  });
});

describe('the binding registry', () => {
  it('registers one binding per group; unregister removes only its own', () => {
    const group = new THREE.Group();
    const make = (): ArParentBinding => ({
      group,
      target: createArParentTarget(fakeStore()),
      step: () => undefined,
      attachPass: () => () => undefined,
      onDispose: () => () => undefined,
    });
    const first = make();
    const second = make();
    const unFirst = registerArParentBinding(first);
    expect(getArParentBinding(group)).toBe(first);
    const unSecond = registerArParentBinding(second);
    unFirst();
    expect(getArParentBinding(group)).toBe(second);
    unSecond();
    expect(getArParentBinding(group)).toBeNull();
  });
});
