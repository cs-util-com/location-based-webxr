import { describe, expect, it } from 'vitest';
import {
  createGpsExtentTracker,
  type GpsExtentPoint,
} from './gps-extent-tracker.js';

let nextId = 0;
/** A device fix at north `n`, east `e` (NUE metres from the session zero). */
function fix(n: number, e: number, source?: string): GpsExtentPoint {
  nextId += 1;
  return {
    id: `gps-${String(nextId)}`,
    timestamp: 1_000 * nextId,
    coordinates: [n, 400 + nextId, e],
    ...(source === undefined ? {} : { source }),
  };
}

describe('createGpsExtentTracker', () => {
  // Why this test matters: the extent is what decides whether the QR mint's
  // alignment can see a heading at all (the mint's maturity floor and the
  // uncertain-heading marker both read it). It is the largest HORIZONTAL
  // distance between two fixes: height is not a baseline for yaw.
  it('is the largest horizontal distance between two fixes, height ignored', () => {
    const tracker = createGpsExtentTracker();
    expect(tracker.update([])).toBe(0);
    expect(tracker.update([fix(0, 0)])).toBe(0);
    const list = [fix(0, 0), fix(3, 4), fix(-1, 1)];
    expect(tracker.update(list)).toBeCloseTo(5, 9);
  });

  // Why this test matters: a scanned code's synthetic GPS votes are
  // re-projections of an older code's anchor, not a walk; counting them
  // would let a code mature on evidence nobody walked (the same rule the
  // session metadata's coverage index and the mint's sample count apply).
  it('counts device fixes only, and never rounds an unknown stamp to device', () => {
    const tracker = createGpsExtentTracker();
    const list = [
      fix(0, 0),
      fix(30, 0, 'synthetic-qr'),
      fix(0, 50, 'some-future-source'),
      fix(0, 2, 'device'),
    ];
    expect(tracker.update(list)).toBeCloseTo(2, 9);
  });

  // Why this test matters: the tracker is called on every animation frame
  // with the store's growing list; it must fold only the new tail and still
  // give the same answer as a from-scratch pass.
  it('folds an appended list incrementally', () => {
    const tracker = createGpsExtentTracker();
    const list = [fix(0, 0), fix(1, 0)];
    expect(tracker.update(list)).toBeCloseTo(1, 9);
    list.push(fix(0, 7));
    expect(tracker.update(list)).toBeCloseTo(Math.hypot(1, 7), 9);
    expect(tracker.update(list)).toBeCloseTo(Math.hypot(1, 7), 9);
  });

  // Why this test matters: a Start Recording store swap or a tracking
  // restart empties the list, and the new alignment rests on the new fixes
  // only; a stale extent would mature a code on a walk the alignment never
  // saw.
  it('starts over when the list shrinks or is replaced by another one', () => {
    const tracker = createGpsExtentTracker();
    expect(tracker.update([fix(0, 0), fix(40, 0)])).toBeCloseTo(40, 9);
    expect(tracker.update([])).toBe(0);
    const longer = [fix(0, 0), fix(0, 1), fix(0, 2)];
    expect(tracker.update(longer)).toBeCloseTo(2, 9);
    // Same length or longer, but a different first fix: another list.
    const other = [fix(5, 5), fix(5, 6), fix(5, 7), fix(5, 8)];
    expect(tracker.update(other)).toBeCloseTo(3, 9);
  });

  // Why this test matters: GPS points are external data; a non-finite
  // coordinate must not poison the extent into NaN for the rest of the
  // session (NaN compares false against every floor, so the code would never
  // mature).
  it('skips a fix with a non-finite coordinate', () => {
    const tracker = createGpsExtentTracker();
    const bad: GpsExtentPoint = {
      id: 'bad',
      timestamp: 1,
      coordinates: [Number.NaN, 0, 0],
    };
    expect(tracker.update([fix(0, 0), bad, fix(0, 3)])).toBeCloseTo(3, 9);
  });

  // Why this test matters: one far-off first fix (a cold start is often
  // 20 m off) inflates the GPS extent, so the alignment would count as
  // mature while the device has moved less than 10 m, and anchors frozen at
  // maturity would keep the cold-start error. With the odometry of the same
  // fixes, the extent is bounded by how far the device itself moved.
  it('with odometry, is the smaller of the GPS and the odometry extent', () => {
    const tracker = createGpsExtentTracker();
    const far = fix(45, 0);
    const near = [fix(0, 0), fix(2, 1), fix(4, 3), fix(6, 5)];
    const points = [far, ...near];
    // The device walked 8 m north and 6 m east in all.
    const odometry: [number, number, number][] = [
      [0, 0, 0],
      [2, 0, 1],
      [4, 0, 2],
      [6, 0, 4],
      [8, 0, 6],
    ];
    expect(tracker.update(points)).toBeGreaterThan(40);
    const both = createGpsExtentTracker();
    expect(both.update(points, odometry)).toBeCloseTo(10, 9);
    // And the GPS extent bounds it when the odometry spans more.
    const wide: [number, number, number][] = odometry.map(
      ([n, u, e]) => [n * 10, u, e * 10] as [number, number, number]
    );
    expect(createGpsExtentTracker().update(points, wide)).toBeCloseTo(
      tracker.update(points),
      9
    );
  });

  // Why this test matters: the odometry is read with the same rules as the
  // fixes: a synthetic code vote's odometry is no walk either, and a
  // non-finite or missing odometry position is skipped, never NaN.
  it('reads the odometry of device fixes only, skipping bad positions', () => {
    const tracker = createGpsExtentTracker();
    const points = [
      fix(0, 0),
      fix(0, 60, 'synthetic-qr'),
      fix(50, 0),
      fix(0, 50),
    ];
    const odometry = [
      [0, 0, 0],
      [0, 0, 90],
      [Number.NaN, 0, 0],
      [0, 0, 3],
    ] as [number, number, number][];
    expect(tracker.update(points, odometry)).toBeCloseTo(3, 9);
    // An odometry list shorter than the fixes: the fixes without one count
    // for the GPS extent only.
    const short = createGpsExtentTracker();
    expect(short.update([fix(0, 0), fix(0, 50)], [[0, 0, 0]])).toBe(0);
  });

  // Why this test matters: a frame move (a tracking restart, a loop
  // closure, a relocalization) leaves the stored odometry in the old frame
  // while new poses come in the new one, so a distance across the move is
  // no distance the device walked. Compared across it, 10 m of walking and
  // a 30 m jump read as 40 m and mature the alignment on the noise this
  // bound is there to reject. The odometry extent is the largest one
  // within a frame.
  it('does not compare odometry across a frame move', () => {
    const tracker = createGpsExtentTracker();
    const before = [fix(0, 0), fix(25, 0)];
    expect(
      tracker.update(
        before,
        [
          [0, 0, 0],
          [10, 0, 0],
        ],
        0
      )
    ).toBeCloseTo(10, 9);
    const after = [...before, fix(50, 0), fix(60, 0)];
    const odometry: [number, number, number][] = [
      [0, 0, 0],
      [10, 0, 0],
      [40, 0, 0],
      [44, 0, 0],
    ];
    // The frame moved: the new poses read 30 m past the old ones.
    expect(tracker.update(after, odometry, 1)).toBeCloseTo(10, 9);
    // The same frame again: the new frame's extent grows from its own fixes.
    const more = [...after, fix(70, 0)];
    expect(tracker.update(more, [...odometry, [56, 0, 0]], 1)).toBeCloseTo(
      16,
      9
    );
  });

  // Why this test matters: a new list (a store swap, a tracking restart
  // that clears the fixes) is a new session; the odometry extent of the
  // frames before it, kept across a frame move, must not carry into it,
  // or the new session would start as walked as the old one ended.
  it('drops the earlier frames odometry extent on a new list', () => {
    const tracker = createGpsExtentTracker();
    const old = [fix(0, 0), fix(40, 0)];
    tracker.update(
      old,
      [
        [0, 0, 0],
        [30, 0, 0],
      ],
      0
    );
    // A frame move keeps the 30 m of the frame before it.
    expect(
      tracker.update(
        [...old, fix(45, 0)],
        [
          [0, 0, 0],
          [30, 0, 0],
          [90, 0, 0],
        ],
        1
      )
    ).toBeCloseTo(30, 9);
    // A shorter list, after the move: a new session that walked 5 m.
    const fresh = [fix(0, 0), fix(60, 0)];
    expect(
      tracker.update(
        fresh,
        [
          [0, 0, 0],
          [5, 0, 0],
        ],
        1
      )
    ).toBeCloseTo(5, 9);
  });

  // Why this test matters: the Tour Viewer folds the extent on every store
  // change (the authoring settle's maturity, D33), and a GPS list is
  // external data: a fix without coordinates (an older stored shape, a
  // partial record) must be skipped, never throw out of a store listener.
  it('skips a fix without coordinates instead of throwing', () => {
    const tracker = createGpsExtentTracker();
    const shapeless = { id: 'old', timestamp: 2 } as unknown as GpsExtentPoint;
    expect(tracker.update([fix(0, 0), shapeless, fix(0, 4)])).toBeCloseTo(4, 9);
  });
});
