/**
 * One store for every recording saves what a store per recording saved.
 *
 * The recorder used to build a new store at the start-over from the summary
 * and again at Start Recording; it now resets its one live store at both
 * points (`resetSlamAppState`, keep-list in `recorder-store.ts`). This test
 * records two sessions both ways, through a backend that keeps every
 * written action, and compares what each session saved.
 */

import { describe, it, expect } from 'vitest';
import {
  add2dImage,
  recordDepthSample,
  recordDiagnostic,
  recordGpsEvent,
  resetSlamAppState,
  setZeroPos,
} from 'gps-plus-slam-app-framework/state';
import {
  endSession,
  startSession,
} from 'gps-plus-slam-app-framework/state/recording-slice';
import { relocalizationObserved } from 'gps-plus-slam-app-framework/state/ar-space-correction-slice';
import {
  originReset,
  poseLost,
  poseReceived,
} from 'gps-plus-slam-app-framework/state/tracking-slice';
import type { StorageBackend } from 'gps-plus-slam-app-framework/storage/storage-backend';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage/null-storage-backend';
import { createRecorderStore, type RecorderStore } from './recorder-store';
import {
  compassStoreOptions,
  DEFAULT_RECORDING_OPTIONS,
  type CompassDebugOptions,
} from './recording-options';
import {
  addRefPointEntry,
  setImportedRefPointEntries,
  type RefPointEntry,
} from './ref-points-slice';
import { navigateTo } from './routing-slice';

interface Written {
  readonly index: number;
  readonly action: unknown;
}

/** A backend that keeps every written action (session boundaries by index). */
function capturingBackend(): { backend: StorageBackend; written: Written[] } {
  const written: Written[] = [];
  const backend: StorageBackend = {
    createSession: () => Promise.resolve({ sessionName: 's' }),
    listSessions: () => Promise.resolve([]),
    writeAction: (action, index) => {
      written.push({ index, action: JSON.parse(JSON.stringify(action)) });
      return Promise.resolve();
    },
    writeFrame: () => Promise.resolve(),
    writeSessionMetadata: () => Promise.resolve(),
  };
  return { backend, written };
}

const T0 = 1_700_000_000_000;

/** Where a recording happens and how many fixes it gets. */
interface Place {
  readonly lat: number;
  readonly lon: number;
  readonly fixes: number;
}

interface Script {
  readonly name: string;
  readonly first: Place;
  readonly second: Place;
}

const SCRIPTS: readonly Script[] = [
  {
    name: 'same place, 4 fixes twice',
    first: { lat: 50, lon: 8, fixes: 4 },
    second: { lat: 50, lon: 8, fixes: 4 },
  },
  {
    name: 'moved 0.05 degrees, 6 fixes',
    first: { lat: 50, lon: 8, fixes: 4 },
    second: { lat: 50.05, lon: 8.05, fixes: 6 },
  },
];

const COMPASS: ReadonlyArray<{
  readonly name: string;
  readonly debug: CompassDebugOptions | undefined;
}> = [
  { name: 'defaults', debug: undefined },
  {
    name: 'all five on, vote weight 0.4',
    debug: {
      ...DEFAULT_RECORDING_OPTIONS.compassDebug,
      coldStartOverride: true,
      rotationPrior: true,
      webXRConsistency: true,
      experiment: true,
      consensusSolverComparison: true,
      voteWeight: 0.4,
    },
  },
  {
    name: 'cold start off',
    debug: {
      ...DEFAULT_RECORDING_OPTIONS.compassDebug,
      coldStartOverride: false,
    },
  },
];

const pose = (i: number) =>
  poseReceived({
    pose: {
      position: { x: i * 0.1, y: 0, z: 0 },
      orientation: { x: 0, y: 0, z: 0, w: 1 },
    },
    sensorOrientation: { alpha: i, beta: 0, gamma: 0, absolute: true },
  });

const imported: RefPointEntry[] = [
  {
    id: '8a1fb46622dffff',
    timestamp: T0 - 86_400_000,
    rawGpsPoint: {
      id: 'old',
      latitude: 50,
      longitude: 8,
      latLongAccuracy: 4,
      timestamp: T0 - 86_400_000,
    },
  },
];

/**
 * The AR session before the first recording: tracking, lost once with an
 * origin reset and found again, and imported marks.
 */
function enterAr(store: RecorderStore): void {
  for (let i = 0; i < 5; i++) store.dispatch(pose(i));
  store.dispatch(poseLost());
  store.dispatch(originReset(null));
  for (let i = 5; i < 8; i++) store.dispatch(pose(i));
  store.dispatch(setImportedRefPointEntries(imported));
}

/** One recording, as the recording flow dispatches it. */
async function record(
  store: RecorderStore,
  place: Place,
  startTime: number
): Promise<void> {
  store.dispatch(navigateTo('recording'));
  store.dispatch(
    startSession({
      contextTag: 'park',
      sessionName: `recording-${startTime}`,
      startTime,
    })
  );
  store.dispatch(
    recordDiagnostic({ kind: 'device-info', atMs: startTime, detail: {} })
  );
  store.dispatch(pose(10));
  store.dispatch(setZeroPos({ lat: place.lat, lon: place.lon }));
  // The compass opt-ins are listener effects after the first fix.
  await Promise.resolve();
  for (let i = 0; i < place.fixes; i++) {
    store.dispatch(pose(11 + i));
    store.dispatch(
      recordGpsEvent({
        odomPosition: [i * 2, 0, -i],
        odomRotation: [0, 0, 0, 1],
        rawGpsPoint: {
          id: `fix-${startTime}-${i}`,
          latitude: place.lat + i * 1e-5,
          longitude: place.lon,
          latLongAccuracy: 5,
          timestamp: startTime + i * 1000,
        },
      })
    );
  }
  store.dispatch(
    addRefPointEntry({
      id: '8a1fb46622dffff',
      timestamp: startTime + 500,
      rawGpsPoint: {
        id: `mark-${startTime}`,
        latitude: place.lat,
        longitude: place.lon,
        latLongAccuracy: 4,
        timestamp: startTime + 500,
      },
    })
  );
  store.dispatch(
    add2dImage({
      imageFile: `frames/${startTime}.jpg`,
      position: [0.4, 1.2, -2],
      rotation: [0, 0, 0, 1],
      screenRotation: 0,
      capturedAt: startTime + 700,
    })
  );
  // One relocalization: the AR-space correction a replay re-derives from
  // the recorded observations.
  store.dispatch(
    relocalizationObserved({
      t: startTime + 600,
      tLast: startTime + 567,
      lastPose: { position: [0, 1.5, 0], rotation: [0, 0, 0, 1] },
      tPrev: null,
      prevPose: null,
      newPose: { position: [2, 1.5, -3], rotation: [0, 0, 0, 1] },
    })
  );
  store.dispatch(
    recordDepthSample({
      timestamp: startTime + 800,
      cameraPos: [0, 0, 0],
      cameraRot: [0, 0, 0, 1],
      projectionMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, -1, 0, 0, -0.2, 0],
      points: [{ screenX: 0.5, screenY: 0.5, depthM: 2 }],
    })
  );
  store.dispatch(endSession());
  await store.flushPendingActionWrites();
}

/** Split the written actions into sessions: each starts at index 1. */
function sessions(written: readonly Written[]): Written[][] {
  const out: Written[][] = [];
  for (const w of written) {
    if (w.index === 1) out.push([]);
    out[out.length - 1]?.push(w);
  }
  return out;
}

/** Today's design: a store per recording, and one for the start-over. */
async function recordWithStorePerRecording(
  debug: CompassDebugOptions | undefined,
  script: Script
): Promise<Written[][]> {
  const { backend, written } = capturingBackend();
  const build = () =>
    createRecorderStore({
      storageBackend: backend,
      ...compassStoreOptions(debug),
    });
  const first = build();
  enterAr(first);
  await record(first, script.first, T0);
  // The start-over from the summary built a store with the imported marks.
  const startOver = build();
  startOver.dispatch(setImportedRefPointEntries(imported));
  // Start Recording built another and carried the screen over.
  const second = build();
  second.dispatch(navigateTo(startOver.getState().routing.currentScreen));
  await record(second, script.second, T0 + 600_000);
  return sessions(written);
}

/**
 * Every slice outside the designed keep-list is as a new store's after the
 * reset, so a slice added to the keep-list by mistake (one a recording
 * fills but never saves, which the saved actions would not show) fails here.
 */
function expectFreshOutsideKeepList(
  store: RecorderStore,
  debug: CompassDebugOptions | undefined
): void {
  const fresh = createRecorderStore({
    storageBackend: new NullStorageBackend(),
    readCompassOptions: () => compassStoreOptions(debug),
  }).getState() as unknown as Record<string, unknown>;
  const state = store.getState() as unknown as Record<string, unknown>;
  // Spelled out here, not read from RECORDER_KEEP_ON_RESET: a slice added
  // to that list must fail this check, not widen it.
  const kept = [
    'scenario',
    'routing',
    'unfinishedSheet',
    'qrDetected',
    'recordingCounter',
  ];
  const cleared = Object.keys(state).filter((key) => !kept.includes(key));
  expect(Object.keys(state).sort()).toEqual(Object.keys(fresh).sort());
  for (const key of cleared) {
    expect({ key, value: state[key] }).toEqual({ key, value: fresh[key] });
  }
}

/** The new design: one store, reset at both of those points. */
async function recordWithOneStore(
  debug: CompassDebugOptions | undefined,
  script: Script
): Promise<{ sessions: Written[][]; store: RecorderStore }> {
  const { backend, written } = capturingBackend();
  const store = createRecorderStore({
    storageBackend: backend,
    readCompassOptions: () => compassStoreOptions(debug),
  });
  enterAr(store);
  await record(store, script.first, T0);
  // The first recording filled the AR-space correction; the reset must
  // clear it (the check below), or the second would start from it.
  expect(store.getState().arSpaceCorrection?.observations).toHaveLength(1);
  store.dispatch(resetSlamAppState());
  store.dispatch(setImportedRefPointEntries(imported));
  store.dispatch(resetSlamAppState());
  expectFreshOutsideKeepList(store, debug);
  await record(store, script.second, T0 + 600_000);
  return { sessions: sessions(written), store };
}

describe('one store for every recording', () => {
  // Parameters of the verdict: three compass settings (they decide which
  // opt-in actions a recording carries) and two recording scripts (the
  // second recording at the same place or moved, with more fixes).
  const cases = COMPASS.flatMap((compass) =>
    SCRIPTS.map((script) => ({ compass, script }))
  );

  it.each(cases)(
    'saves the same actions as a store per recording ($compass.name; $script.name)',
    async ({ compass, script }) => {
      // Why this test matters: the recorder resets its one store where it
      // built a new one. A recording is only worth what its saved actions
      // replay to, so the second recording must save exactly what it saved
      // with its own store: the same actions and payloads, the compass
      // opt-ins included, numbered from 1 again.
      const swap = await recordWithStorePerRecording(compass.debug, script);
      const one = await recordWithOneStore(compass.debug, script);

      expect(one.sessions).toHaveLength(2);
      expect(one.sessions).toEqual(swap);
      const second = one.sessions[1] ?? [];
      expect(second[0]?.index).toBe(1);
      expect(
        second.some((w) =>
          (w.action as { type: string }).type.startsWith(
            'gpsData/setColdStartOverrideEnabled'
          )
        )
      ).toBe(true);
    }
  );

  it('leaves a tracking loss of the first recording out of the second', () => {
    // Why this test matters: tracking can be lost, with an origin reset,
    // when the operator taps Start. A store per recording began the next
    // recording with fresh tracking, so its first pose was a first
    // acquisition. Had the one store kept the loss, that first pose would
    // read as a restart built from the old recording's last pose, and the
    // app would save a restart action into the new recording.
    const one = createRecorderStore({
      storageBackend: new NullStorageBackend(),
    });
    for (let i = 0; i < 3; i++) one.dispatch(pose(i));
    one.dispatch(poseLost());
    one.dispatch(originReset(null));
    one.dispatch(resetSlamAppState());
    one.dispatch(pose(20));

    const fresh = createRecorderStore({
      storageBackend: new NullStorageBackend(),
    });
    fresh.dispatch(pose(20));

    expect(one.getState().tracking.lastRestartedPayload).toBeNull();
    expect(one.getState().tracking).toEqual(fresh.getState().tracking);
  });
});
