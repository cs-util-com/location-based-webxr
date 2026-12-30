/**
 * Why these tests matter: the reducer also runs on actions from a file, and
 * undo rewrites its history. No order of presses may leave a state that the
 * screen or a replay cannot handle.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { UnknownAction } from '@reduxjs/toolkit';
import { MAX_RAYS } from '../measuring/point-end';
import { rayFrom } from '../test-utils/measuring-rays';
import {
  areaClosed,
  lineFinished,
  lineReopened,
  measurementsReducer,
  measuringLeft,
  openRaysDropped,
  pointDeleted,
  rayFired,
  retakeStarted,
  stepUndone,
  type MeasurementsState,
} from './measurements-slice';

const start = measurementsReducer(undefined, { type: 'start' });
const run = (actions: readonly UnknownAction[]): MeasurementsState =>
  actions.reduce(measurementsReducer, start);

/** Few ids, so that many of them exist. */
const number = fc.integer({ min: 1, max: 12 });
const ray = fc
  .record({ frame: fc.constantFrom(0, 0, 0, 1), completesPoint: fc.boolean() })
  .map(({ frame, completesPoint }) =>
    rayFired({ ray: rayFrom([0, 1, 0], 0, { frame }), completesPoint })
  );
/** Every step that undo takes back. */
const press: fc.Arbitrary<UnknownAction> = fc.oneof(
  { weight: 6, arbitrary: ray },
  fc.constantFrom(lineFinished(), areaClosed()),
  number.map((n) => lineReopened({ measurementId: `m${n}` })),
  number.map((n) => retakeStarted({ pointId: `p${n}` })),
  number.map((n) => pointDeleted({ pointId: `p${n}` }))
);
const anyAction = fc.oneof(
  { weight: 6, arbitrary: press },
  fc.constantFrom(stepUndone(), openRaysDropped(), measuringLeft())
);
const actions = fc.array(anyAction, { maxLength: 40 });

const shown = ({ measurements, activeId, open }: MeasurementsState) => ({
  measurements,
  activeId,
  open,
});

describe('measurementsReducer, any order of actions', () => {
  it('keeps every state and its history sound', () => {
    fc.assert(
      fc.property(actions, (list) => {
        const state = run(list);
        for (const doc of [state, ...state.past]) {
          const points = doc.measurements.flatMap((m) => m.points);
          const ids = [...doc.measurements, ...points].map((x) => x.id);
          expect(new Set(ids).size).toBe(ids.length);
          const active = doc.measurements.find((m) => m.id === doc.activeId);
          expect(doc.activeId === null || active?.isClosed === false).toBe(
            true
          );
          for (const { rays } of [...points, ...(doc.open ? [doc.open] : [])]) {
            expect(new Set(rays.map((r) => r.frame)).size).toBeLessThan(2);
            expect(rays.length).toBeLessThanOrEqual(MAX_RAYS);
          }
        }
      })
    );
  });

  it('takes back exactly the last step', () => {
    fc.assert(
      fc.property(actions, press, (list, last) => {
        const before = run(list);
        const after = measurementsReducer(before, last);
        // Nothing happened, or rays of an older frame were dropped as well.
        fc.pre(after.past.length === before.past.length + 1);
        expect(shown(measurementsReducer(after, stepUndone()))).toEqual(
          shown(before)
        );
      })
    );
  });

  it('brings no open point back after leaving it', () => {
    fc.assert(
      fc.property(actions, (list) => {
        const before = run(list);
        fc.pre(before.open !== null);
        let state = measurementsReducer(before, measuringLeft());
        while (state.past.length > 0) {
          expect(state.open).toBeNull();
          state = measurementsReducer(state, stepUndone());
        }
      })
    );
  });

  it('survives whatever a file holds', () => {
    const types = [rayFired, lineReopened, retakeStarted, pointDeleted];
    const junk = fc.record({
      type: fc.constantFrom(...types.map((t) => t.type)),
      payload: fc.anything(),
    });
    fc.assert(
      fc.property(actions, junk, (list, bad) => {
        const state = run(list);
        expect(measurementsReducer(state, bad)).toBe(state);
      })
    );
  });
});
