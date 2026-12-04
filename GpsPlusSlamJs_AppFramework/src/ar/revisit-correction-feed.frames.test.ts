import '../test-setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as Lib from 'gps-plus-slam-js';
import type { RevisitWorkerLike } from 'gps-plus-slam-js';
import { startRevisitCorrectionFeed } from './revisit-correction-feed';
import { clearXrFrameUpdates, runXrFrameUpdates } from './xr-frame-loop';

/** The client's `getStats` calls, counted through a wrapped client. */
const statsCalls = vi.hoisted(() => ({ n: 0 }));

vi.mock('gps-plus-slam-js', async (importOriginal) => {
  const lib = await importOriginal<typeof Lib>();
  return {
    ...lib,
    createRevisitCorrectionClient: (
      ...args: Parameters<typeof lib.createRevisitCorrectionClient>
    ) => {
      const client = lib.createRevisitCorrectionClient(...args);
      const getStats = client.getStats.bind(client);
      client.getStats = () => {
        statsCalls.n++;
        return getStats();
      };
      return client;
    },
  };
});

const worker = (): RevisitWorkerLike => ({
  onmessage: null,
  onerror: null,
  postMessage: () => {},
  terminate: () => {},
});

const POSE = {
  views: [
    {
      transform: {
        position: { x: 0, y: 1.5, z: 0 },
        orientation: { x: 0, y: 0, z: 0, w: 1 },
      },
      projectionMatrix: new Float32Array(16),
    },
  ],
};

afterEach(() => clearXrFrameUpdates());

describe('startRevisitCorrectionFeed frame cost', () => {
  // Why: the stop check builds the client's stats object; on every render
  // frame that is 60 objects a second for a stop the client also reports
  // as a check record. A frame asks at most once a second.
  it('asks the client whether it stopped at most once a second', () => {
    let clock = 0;
    const feed = startRevisitCorrectionFeed({
      createWorker: worker,
      licenseKey: 'k',
      now: () => clock,
    });
    statsCalls.n = 0;
    for (let i = 0; i < 60; i++) {
      clock = i * 16;
      runXrFrameUpdates({
        frame: { getViewerPose: () => POSE } as unknown as XRFrame,
        referenceSpace: {} as XRReferenceSpace,
        session: {} as XRSession,
        pose: null,
        dt: 0.016,
        elapsed: i * 0.016,
      });
    }
    expect(statsCalls.n).toBeLessThanOrEqual(1);
    feed.dispose();
  });
});
