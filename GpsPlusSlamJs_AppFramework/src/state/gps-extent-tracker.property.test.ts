import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  createGpsExtentTracker,
  type GpsExtentPoint,
} from './gps-extent-tracker.js';

/** The definition, brute force: every pair of device fixes. */
function bruteExtent(points: readonly GpsExtentPoint[]): number {
  const device = points.filter(
    (p) =>
      (p.source === undefined || p.source === 'device') &&
      Number.isFinite(p.coordinates[0]) &&
      Number.isFinite(p.coordinates[2])
  );
  let worst = 0;
  for (const a of device)
    for (const b of device)
      worst = Math.max(
        worst,
        Math.hypot(
          a.coordinates[0] - b.coordinates[0],
          a.coordinates[2] - b.coordinates[2]
        )
      );
  return worst;
}

const pointArb = fc.record({
  n: fc.double({ min: -500, max: 500, noNaN: true }),
  e: fc.double({ min: -500, max: 500, noNaN: true }),
  synthetic: fc.boolean(),
});

/** The odometry extent, brute force, over the device fixes' odometry. */
function bruteOdometryExtent(
  points: readonly GpsExtentPoint[],
  odometry: readonly (readonly [number, number, number])[]
): number {
  const device = points
    .map((p, i) => ({ p, o: odometry[i] }))
    .filter(
      ({ p, o }) =>
        (p.source === undefined || p.source === 'device') && o !== undefined
    )
    .map(({ o }) => o!);
  let worst = 0;
  for (const a of device)
    for (const b of device)
      worst = Math.max(worst, Math.hypot(a[0] - b[0], a[2] - b[2]));
  return worst;
}

describe('createGpsExtentTracker (property)', () => {
  // Why this test matters: maturity must never be reached on GPS spread the
  // device did not walk. With the odometry of the same fixes, the extent is
  // never above the odometry extent (nor above the GPS extent), after every
  // growing prefix, whatever the fixes do.
  it('with odometry, never exceeds the odometry or the GPS extent', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            n: fc.double({ min: -500, max: 500, noNaN: true }),
            e: fc.double({ min: -500, max: 500, noNaN: true }),
            on: fc.double({ min: -30, max: 30, noNaN: true }),
            oe: fc.double({ min: -30, max: 30, noNaN: true }),
            synthetic: fc.boolean(),
          }),
          { minLength: 0, maxLength: 30 }
        ),
        fc.array(fc.integer({ min: 0, max: 30 }), { maxLength: 6 }),
        (raw, cuts) => {
          const points: GpsExtentPoint[] = raw.map((p, i) => ({
            id: `p${String(i)}`,
            timestamp: i,
            coordinates: [p.n, 0, p.e],
            ...(p.synthetic ? { source: 'synthetic-qr' } : {}),
          }));
          const odometry = raw.map(
            (p) => [p.on, 0, p.oe] as [number, number, number]
          );
          const tracker = createGpsExtentTracker();
          const prefixLengths = [...cuts, points.length]
            .map((c) => Math.min(c, points.length))
            .sort((a, b) => a - b);
          for (const len of prefixLengths) {
            const prefix = points.slice(0, len);
            const odom = odometry.slice(0, len);
            const want = Math.min(
              bruteExtent(prefix),
              bruteOdometryExtent(prefix, odom)
            );
            expect(tracker.update(prefix, odom)).toBeCloseTo(want, 9);
          }
        }
      )
    );
  });

  // Why this test matters: across a frame move the stored odometry is in
  // two frames, and a distance between them is no walk. With a frame move
  // before each call, the odometry extent must be the largest one within a
  // frame (the fixes first seen by one call share its frame), never one
  // across frames.
  it('with frame moves, compares odometry only within a frame', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            n: fc.double({ min: -500, max: 500, noNaN: true }),
            e: fc.double({ min: -500, max: 500, noNaN: true }),
            on: fc.double({ min: -60, max: 60, noNaN: true }),
            oe: fc.double({ min: -60, max: 60, noNaN: true }),
          }),
          { minLength: 0, maxLength: 30 }
        ),
        fc.array(fc.integer({ min: 0, max: 30 }), { maxLength: 6 }),
        (raw, cuts) => {
          const points: GpsExtentPoint[] = raw.map((p, i) => ({
            id: `p${String(i)}`,
            timestamp: i,
            coordinates: [p.n, 0, p.e],
          }));
          const odometry = raw.map(
            (p) => [p.on, 0, p.oe] as [number, number, number]
          );
          const tracker = createGpsExtentTracker();
          const prefixLengths = [...cuts, points.length]
            .map((c) => Math.min(c, points.length))
            .sort((a, b) => a - b);
          let from = 0;
          let withinFrames = 0;
          prefixLengths.forEach((len, frame) => {
            const prefix = points.slice(0, len);
            withinFrames = Math.max(
              withinFrames,
              bruteOdometryExtent(
                points.slice(from, len),
                odometry.slice(from, len)
              )
            );
            from = Math.max(from, len);
            const want = Math.min(bruteExtent(prefix), withinFrames);
            expect(
              tracker.update(prefix, odometry.slice(0, len), frame)
            ).toBeCloseTo(want, 6);
          });
        }
      )
    );
  });

  // Why this test matters: the incremental fold is the only thing standing
  // between the frame loop and an O(n^2) pass per frame, and it must never
  // differ from the definition, whatever slices of the list it is shown.
  it('equals the brute-force extent after every growing prefix', () => {
    fc.assert(
      fc.property(
        fc.array(pointArb, { minLength: 0, maxLength: 40 }),
        fc.array(fc.integer({ min: 0, max: 40 }), { maxLength: 8 }),
        (raw, cuts) => {
          const points: GpsExtentPoint[] = raw.map((p, i) => ({
            id: `p${String(i)}`,
            timestamp: i,
            coordinates: [p.n, 0, p.e],
            ...(p.synthetic ? { source: 'synthetic-qr' } : {}),
          }));
          const tracker = createGpsExtentTracker();
          const prefixLengths = [...cuts, points.length]
            .map((c) => Math.min(c, points.length))
            .sort((a, b) => a - b);
          for (const len of prefixLengths) {
            const prefix = points.slice(0, len);
            expect(tracker.update(prefix)).toBeCloseTo(bruteExtent(prefix), 9);
          }
        }
      )
    );
  });
});
