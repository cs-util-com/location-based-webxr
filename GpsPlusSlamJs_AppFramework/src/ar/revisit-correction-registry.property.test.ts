/**
 * Property tests for the revisit correction registry.
 *
 * Why these tests matter: the unit tests pin one drift; these check the
 * re-placement contract for any correction (random node count, spacing,
 * drift and yaw, either sign), any registration time and any order of
 * corrections, through the library's own correction functions as the
 * oracle:
 * - the object ends at `C_now^-1 C(t1) x` (origin and orientation);
 * - an object placed at or after the last node never moves;
 * - a sequence of corrections leaves the object exactly where the last one
 *   alone puts it (no accumulation, no dependence on what came before);
 * - across a finished segment and an open one, any `t1` (before every
 *   segment, inside the finished one, in the gap, exactly at the new
 *   segment's start, inside the open one), registered before or after the
 *   new segment began, ends on the library's raw-frame map
 *   (`getRevisitCorrectionInRawFrameAt`) after every correction of the open
 *   segment.
 */
import '../test-setup';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';
import * as THREE from 'three';
import {
  getRevisitCorrectionInRawFrameAt,
  gpsDataReducer,
  revisitCorrectionReceived,
  setRevisitAlignmentEnabled,
  setZeroPos,
  type RevisitCorrection,
} from 'gps-plus-slam-js';
import { createRevisitCorrectionRegistry } from './revisit-correction-registry';
import { odometryFrameReducer } from '../state/odometry-frame-slice';
import {
  correctionOf,
  placedObject,
  rawPose,
  replacementError,
  sceneWithContainer,
} from '../test-utils/revisit-correction-fixtures';

const T0 = 1_700_000_000_000;

/** A correction of 1 to 8 nodes on the capture clock, segment 0. */
const correctionArb = (generation: number): fc.Arbitrary<RevisitCorrection> =>
  fc
    .array(
      fc.tuple(
        fc.integer({ min: 200, max: 20_000 }),
        fc.double({ min: -3, max: 3, noNaN: true }),
        fc.double({ min: -0.5, max: 0.5, noNaN: true }),
        fc.double({ min: -3, max: 3, noNaN: true }),
        fc.double({ min: -179, max: 180, noNaN: true })
      ),
      { minLength: 1, maxLength: 8 }
    )
    .map((steps) => {
      let t = T0;
      const nodes = steps.map(([dt, x, y, z, yaw]) => {
        t += dt;
        return [t, x, y, z, yaw] as const;
      });
      return correctionOf(nodes, { generation });
    });

function setup() {
  const { group, container } = sceneWithContainer();
  const registry = createRevisitCorrectionRegistry({ group });
  const store = configureStore({
    reducer: { gpsData: gpsDataReducer, odometryFrame: odometryFrameReducer },
    middleware: (d) => d({ serializableCheck: false, immutableCheck: false }),
  });
  store.dispatch(setZeroPos({ lat: 47.5, lon: 8.7 }));
  registry.attach(store);
  return { group, container, registry, store };
}

/** A correction of 1 to 4 nodes from `start` on, of the given segment. */
const segmentArb = (
  start: number,
  segment: number,
  generation: number
): fc.Arbitrary<RevisitCorrection> =>
  fc
    .array(
      fc.tuple(
        fc.integer({ min: 0, max: 10_000 }),
        fc.double({ min: -3, max: 3, noNaN: true }),
        fc.double({ min: -0.5, max: 0.5, noNaN: true }),
        fc.double({ min: -3, max: 3, noNaN: true }),
        fc.double({ min: -179, max: 180, noNaN: true })
      ),
      { minLength: 1, maxLength: 4 }
    )
    .map((steps) => {
      let t = start;
      const nodes = steps.map(([dt, x, y, z, yaw], i) => {
        t += i === 0 ? dt : dt + 200;
        return [t, x, y, z, yaw] as const;
      });
      return correctionOf(nodes, {
        segment,
        generation,
        segmentStartT: start,
      });
    });

/** Origin distance plus orientation angle (rad) of `after` from `f(t1) before`. */
function oracleError(
  state: unknown,
  t1: number,
  before: ReturnType<typeof rawPose>,
  after: ReturnType<typeof rawPose>
): number {
  const f = getRevisitCorrectionInRawFrameAt(
    state as Parameters<typeof getRevisitCorrectionInRawFrameAt>[0],
    t1
  );
  if (f === null) return Number.POSITIVE_INFINITY;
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

const span = (c: RevisitCorrection) => ({
  first: c.nodeTimes[0]!,
  last: c.nodeTimes[c.nodeTimes.length - 1]!,
});

describe('revisit correction registry properties', () => {
  it('re-places at C_now^-1 C(t1) x for any correction and t1', () => {
    fc.assert(
      fc.property(
        correctionArb(1),
        fc.double({ min: 0, max: 1.2, noNaN: true }),
        fc.integer({ min: 0, max: 3 }),
        (c, u, seed) => {
          const { group, container, registry, store } = setup();
          const { first, last } = span(c);
          const t1 = first + u * (last - first);
          const object = placedObject(container, seed);
          const before = rawPose(object, group);
          registry.register(object, t1);
          store.dispatch(revisitCorrectionReceived(c));
          const after = rawPose(object, group);
          expect(replacementError(c, t1, before, after)).toBeLessThan(1e-7);
          // At or after the last node: not moved at all.
          const moved =
            t1 >= last
              ? Math.hypot(
                  ...after.position.map((v, i) => v - before.position[i]!)
                )
              : 0;
          expect(moved).toBeLessThan(1e-9);
        }
      ),
      { numRuns: 200 }
    );
  });

  it('lands where the last correction alone puts it', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 1, max: 1000 }), {
          minLength: 2,
          maxLength: 4,
        }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (generations, u) => {
          const corrections = generations.map(
            (g) => fc.sample(correctionArb(g), { numRuns: 1, seed: g })[0]!
          );
          const final = corrections[corrections.length - 1]!;
          // A t1 every correction covers, so the object stays registered.
          const t1 = T0 + 20_000 + u * 5000;
          const many = setup();
          const once = setup();
          const a = placedObject(many.container);
          const b = placedObject(once.container);
          many.registry.register(a, t1);
          once.registry.register(b, t1);
          for (const c of corrections) {
            many.store.dispatch(revisitCorrectionReceived(c));
          }
          once.store.dispatch(revisitCorrectionReceived(final));
          const pa = rawPose(a, many.group);
          const pb = rawPose(b, once.group);
          pa.position.forEach((v, i) =>
            expect(v).toBeCloseTo(pb.position[i]!, 9)
          );
          pa.rotation.forEach((v, i) =>
            expect(v).toBeCloseTo(pb.rotation[i]!, 9)
          );
        }
      ),
      { numRuns: 100 }
    );
  });

  it('follows the chained map across a finished and an open segment for any t1', () => {
    const scenario = correctionArb(1).chain((finished) => {
      const last = span(finished).last;
      return fc
        .integer({ min: 0, max: 5000 })
        .chain((gap) =>
          fc.tuple(
            fc.constant(finished),
            fc.constant(last + gap),
            segmentArb(last + gap, 1, 2),
            segmentArb(last + gap, 1, 3)
          )
        );
    });
    // Where a tile's t1 falls: 0 before every segment, 1 inside the
    // finished one, 2 its last node, 3 the gap, 4 the new start, 5 inside
    // the open one; `u` places it inside its range.
    const pick = fc.tuple(
      fc.integer({ min: 0, max: 5 }),
      fc.double({ min: 0, max: 1, noNaN: true }),
      fc.boolean()
    );
    fc.assert(
      fc.property(
        scenario,
        fc.array(pick, { minLength: 1, maxLength: 4 }),
        ([finished, start, open, openLater], picks) => {
          const { group, container, registry, store } = setup();
          store.dispatch(setRevisitAlignmentEnabled(true));
          const { first, last } = span(finished);
          const t1Of = ([where, u]: (typeof picks)[number]): number =>
            [
              first - 1 - u * 10_000,
              first + u * (last - first),
              last,
              last + u * (start - last),
              start,
              start + u * 15_000,
            ][where]!;
          const tiles = picks.map((p, i) => ({
            object: placedObject(container, i),
            t1: t1Of(p),
            early: p[2],
            before: null as ReturnType<typeof rawPose> | null,
          }));
          const registerAll = (early: boolean) => {
            for (const tile of tiles.filter((x) => x.early === early)) {
              tile.before = rawPose(tile.object, group);
              registry.register(tile.object, tile.t1);
            }
          };
          registerAll(true);
          store.dispatch(revisitCorrectionReceived(finished));
          store.dispatch(revisitCorrectionReceived(open));
          registerAll(false);
          for (const c of [open, openLater]) {
            store.dispatch(revisitCorrectionReceived(c));
            for (const tile of tiles) {
              expect(registry.has(tile.object)).toBe(true);
              expect(
                oracleError(
                  store.getState(),
                  tile.t1,
                  tile.before!,
                  rawPose(tile.object, group)
                )
              ).toBeLessThan(1e-6);
            }
          }
        }
      ),
      { numRuns: 150 }
    );
  });
});
