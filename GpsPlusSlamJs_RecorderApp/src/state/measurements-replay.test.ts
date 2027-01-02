/**
 * Why these tests matter: measurements live nowhere but in the recording. A
 * replay has to bring back exactly what the person saw, and a recording
 * without any must be what it always was.
 */
import { describe, expect, it } from 'vitest';
import type { UnknownAction } from '@reduxjs/toolkit';
import type { Vector3 } from 'gps-plus-slam-app-framework/core';
import { resetSlamAppState } from 'gps-plus-slam-app-framework/state';
import {
  endSession,
  startSession,
} from 'gps-plus-slam-app-framework/state/recording-slice';
import { relocalizationObserved } from 'gps-plus-slam-app-framework/state/ar-space-correction-slice';
import { originReset } from 'gps-plus-slam-app-framework/state/tracking-slice';
import { measurePoint } from 'gps-plus-slam-app-framework/utils/measured-point';
import { doesPointEnd } from '../measuring/point-end';
import { createSurveyPointTestStore } from '../test-utils/survey-point-store';
import {
  pointActions,
  rayFrom,
  raysAt,
} from 'gps-plus-slam-app-framework/test-utils/measuring-rays';
import {
  areaClosed,
  lineFinished,
  openRaysDropped,
  rayFired,
  retakeStarted,
  stepUndone,
} from 'gps-plus-slam-app-framework/state/measurements-slice';
import { selectMeasurementsView } from 'gps-plus-slam-app-framework/state/measurements-view';
import { measurementsOfRecording } from 'gps-plus-slam-app-framework/state/recording-measurements';
import { modeOpened } from './measuring-mode-slice';
import { createRecorderStore } from './recorder-store';

const start = startSession({ contextTag: 'T', sessionName: 's', startTime: 0 });

/** Runs the actions in a recording; gives the live store and what the
 *  recording holds, as it comes back from its files. */
async function record(actions: readonly UnknownAction[]) {
  const written: UnknownAction[] = [];
  const nowhere = () => Promise.resolve();
  const store = createRecorderStore({
    storageBackend: {
      createSession: () => Promise.resolve({ sessionName: 's' }),
      listSessions: () => Promise.resolve([]),
      writeAction: (action, index) => {
        written[index - 1] = JSON.parse(
          JSON.stringify(action)
        ) as UnknownAction;
        return Promise.resolve();
      },
      writeFrame: nowhere,
      writeSessionMetadata: nowhere,
    },
  });
  [start, ...actions].forEach((action) => store.dispatch(action));
  await store.flushPendingActionWrites();
  return { store, written };
}

function replay(written: readonly UnknownAction[]) {
  const store = createSurveyPointTestStore();
  written.forEach((action) => store.dispatch(action));
  return store;
}

const [A, B, C] = [
  [0, 0, -3],
  [1, 0, -3],
  [1, 0, -4],
] as [Vector3, Vector3, Vector3];
const [stray] = raysAt(A).map((ray) =>
  rayFired({ ray, completesPoint: false })
);

describe('measurements in a recording', () => {
  // Why: this is the promise of the measuring mode.
  it('are the same on a replay', async () => {
    const { store, written } = await record([
      modeOpened(),
      ...[A, B, C].flatMap((mark) => pointActions(mark)),
      areaClosed(),
      ...pointActions(A),
      stray!,
      stepUndone(),
      ...pointActions(B),
      lineFinished(),
      retakeStarted({ pointId: 'p2' }),
      ...pointActions([0.1, 0, -3]),
      stray!,
      endSession(),
    ]);
    const live = store.getState();
    const again = replay(written).getState();
    expect(live.measurements.measurements).toHaveLength(2);
    expect(live.measurements.open).toBeNull();
    expect(again.measurements).toEqual(live.measurements);
    expect(selectMeasurementsView(again)).toEqual(selectMeasurementsView(live));
    expect(written.map((a) => a.type)).not.toContain(modeOpened.type);
  });

  // Why: other pages read the lengths without this app's store. They must
  // name the very numbers the person saw.
  it('are the same for a page that only reads the recording', async () => {
    const { store, written } = await record([
      ...[A, B, C].flatMap((mark) => pointActions(mark)),
      areaClosed(),
      ...pointActions(A),
      ...pointActions(B),
      stray!,
      endSession(),
    ]);
    const live = selectMeasurementsView(store.getState()).measurements;
    const { measurements } = measurementsOfRecording(written);
    expect(measurements).toMatchObject(
      live.map(({ id, isClosed, points, segments }) => ({
        id,
        isClosed,
        points: points.map(({ position, errorM }) => ({ position, errorM })),
        segments: segments.map(({ lengthM, errorM }) => ({ lengthM, errorM })),
      }))
    );
    expect(measurements.map((m) => m.areaM2)).toEqual([
      live[0]!.area!.levelM2,
      undefined,
    ]);
  });

  // Why: the reset of the origin is not in the recorded actions. If anything
  // hung on it, the replay would go another way than the person did.
  it('are the same after an origin reset the recording does not hold', async () => {
    const { store, written } = await record([
      ...pointActions(A),
      stray!,
      originReset(null),
      openRaysDropped(),
      ...pointActions(B, { frame: 1 }),
      stepUndone(),
      ...pointActions(C, { frame: 1 }).slice(-1),
      endSession(),
    ]);
    expect(written.map((a) => a.type)).not.toContain(originReset.type);
    const live = store.getState();
    const again = replay(written).getState();
    expect(again.measurements).toEqual(live.measurements);
    expect(selectMeasurementsView(live).active!.isUncertain).toBe(true);
  });

  // Why: a relocalization moves the marks that were there before it. The
  // replay has to move them by as much, or its lengths differ.
  it('are the same after a relocalization between two points', async () => {
    const jump = relocalizationObserved({
      t: 2000,
      tLast: 1990,
      lastPose: { position: [0, 1, 0], rotation: [0, 0, 0, 1] },
      tPrev: null,
      prevPose: null,
      newPose: { position: [3, 1, 0], rotation: [0, 0, 0, 1] },
    });
    const { store, written } = await record([
      ...pointActions(A),
      jump,
      ...pointActions(B, { frame: 1, capturedAt: 3000 }),
      endSession(),
    ]);
    expect(written.map((a) => a.type)).toContain(jump.type);
    const live = selectMeasurementsView(store.getState());
    expect(live.active!.points[0]!.position).not.toEqual(
      selectMeasurementsView(replay([start, ...pointActions(A)]).getState())
        .active!.points[0]!.position
    );
    expect(selectMeasurementsView(replay(written).getState())).toEqual(live);
  });

  // Why: the many recordings that exist, and those of people who never
  // measure, must not change by a byte.
  it('leave a recording without any as it was', async () => {
    const { store, written } = await record([modeOpened(), endSession()]);
    expect(written.map((a) => a.type)).toEqual([start.type, endSession.type]);
    const fresh = createSurveyPointTestStore().getState().measurements;
    expect(store.getState().measurements).toBe(fresh);
  });

  // Why: the store lives as long as the page; yesterday's lengths must not
  // stand in today's recording.
  it('do not reach the next recording', async () => {
    const { store } = await record([modeOpened(), ...pointActions(A)]);
    store.dispatch(resetSlamAppState());
    const fresh = createSurveyPointTestStore().getState();
    expect(store.getState().measurements).toEqual(fresh.measurements);
    expect(store.getState().measuringMode).toEqual(fresh.measuringMode);
  });

  // Why: which rays belong to a point was decided when they were shot. A
  // rule that would end the point earlier must not cut an old one apart.
  it('keeps the points of a recording made under another rule', () => {
    const rays = [-30, 30, 30, 0].map((turn) => rayFrom(A, turn));
    expect(doesPointEnd(measurePoint(rays.slice(0, 3)), 3)).toBe(true);
    const old = rays.map((ray, i) =>
      rayFired({ ray, completesPoint: i === rays.length - 1 })
    );
    const written = JSON.parse(
      JSON.stringify([start, ...old, ...pointActions(B)])
    ) as UnknownAction[];
    const { measurements, open } = replay(written).getState().measurements;
    expect(open).toBeNull();
    expect(measurements[0]!.points.map((p) => p.rays.length)).toEqual([4, 3]);
  });
});
