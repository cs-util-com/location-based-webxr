// @vitest-environment jsdom
/**
 * Why these tests matter: the splat mode is the normal recorder with another
 * surface. What it adds must follow the recording itself, whichever way it
 * starts or ends, and must be gone without a trace where the mode does not
 * apply.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  startSession,
  endSession,
} from 'gps-plus-slam-app-framework/state/recording-slice';
import { poseReceived } from 'gps-plus-slam-app-framework/state/tracking-slice';
import { resetSlamAppState } from 'gps-plus-slam-app-framework/state';
import {
  createRecorderStore,
  type RecorderStore,
} from '../state/recorder-store';
import {
  packagingFailed,
  packagingStarted,
  packagingSucceeded,
  stopReset,
  stopStepReached,
} from '../state/session-export-slice';
import { NO_DEPTH_LINE, START_LINE } from './splat-scan-lines';
import {
  mountSplatScanSurface,
  type SplatScanSurface,
} from './splat-scan-surface';

const nowhere = () => Promise.resolve();
let store: RecorderStore;
let surface: SplatScanSurface;
let depthSamples: number;
const endScan = vi.fn();

const app = () => document.getElementById('app')!;
const line = () => document.getElementById('splat-scan-line')!;
const photos = () => document.getElementById('splat-scan-photos')!;
const reason = () => document.getElementById('splat-scan-reason')!;

function record(): void {
  store.dispatch(resetSlamAppState());
  store.dispatch(
    startSession({ contextTag: 't', sessionName: 's', startTime: 1 })
  );
  store.dispatch(
    poseReceived({
      pose: {
        position: { x: 0, y: 0, z: 0 },
        orientation: { x: 0, y: 0, z: 0, w: 1 },
      },
      sensorOrientation: null,
    })
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = `<div id="app"><div id="hud"></div>
    <div id="session-summary-panel"><div><h1>Recording Complete</h1>
    <div id="row"><button id="btn-share-session"></button></div></div></div></div>`;
  store = createRecorderStore({
    storageBackend: {
      createSession: () => Promise.resolve({ sessionName: 's' }),
      listSessions: () => Promise.resolve([]),
      writeAction: nowhere,
      writeFrame: nowhere,
      writeSessionMetadata: nowhere,
    },
  });
  depthSamples = 1;
  endScan.mockReset();
  surface = mountSplatScanSurface({
    store,
    app: app(),
    depthSamples: () => depthSamples,
    endScan,
  });
});
afterEach(() => {
  surface.remove();
  vi.useRealTimers();
});

describe('mountSplatScanSurface', () => {
  it('marks the page and shows nothing before a scan', () => {
    expect(app().dataset.scanFor).toBe('splat');
    expect(line().hidden).toBe(true);
    expect(photos().hidden).toBe(true);
  });

  it('shows the start line and the number of photos while a scan runs', () => {
    record();
    expect(line().hidden).toBe(false);
    expect(line().textContent).toBe(START_LINE);
    expect(photos().hidden).toBe(true);
    surface.photoSaved(1);
    expect(photos().textContent).toBe('1 photo');
    surface.photoSaved(42);
    expect(photos().textContent).toBe('42 photos');
    expect(photos().hidden).toBe(false);
  });

  // Why: the line must go at the tap on Done, not when the files are saved.
  it('is silent from the first step of the stop on, and after the end', () => {
    record();
    surface.photoSaved(3);
    store.dispatch(stopStepReached('stopping'));
    expect(line().hidden).toBe(true);
    store.dispatch(endSession());
    expect(line().hidden).toBe(true);
    expect(photos().hidden).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  // Why: a stop that failed leaves the recording running; without this the
  // scan would go on with nothing watching it.
  it('goes on when a stop failed', () => {
    record();
    store.dispatch(stopStepReached('stopping'));
    store.dispatch(stopReset());
    expect(vi.getTimerCount()).toBe(1);
  });

  it('ends a scan without depth and keeps the reason for the end page', () => {
    depthSamples = 0;
    record();
    surface.depthUnavailable();
    vi.advanceTimersByTime(16_000);
    expect(endScan).toHaveBeenCalledOnce();
    store.dispatch(stopStepReached('stopping'));
    expect(line().textContent).toBe(NO_DEPTH_LINE);
    expect(line().hidden).toBe(false);
    store.dispatch(endSession());
    expect(line().hidden).toBe(true);
    expect(reason().hidden).toBe(false);
    expect(reason().textContent).toBe(NO_DEPTH_LINE);

    // The next scan starts without it.
    depthSamples = 1;
    record();
    expect(reason().hidden).toBe(true);
  });

  it('offers the way back to the splat page above the other buttons', () => {
    const back = document.getElementById('btn-back-to-splat')!;
    expect(back.textContent).toBe('Back to the splat page');
    expect(back.getAttribute('href')).toBe('/splat/');
    expect(back.nextElementSibling?.id).toBe('row');
  });

  // Why: it is the first button on the end page. Followed while the zip is
  // written, it leaves a file that the splat page cannot open.
  it.each(['ready', 'failed'])(
    'cannot be followed while the zip is written, until it is %s',
    (end) => {
      const back = document.getElementById('btn-back-to-splat')!;
      record();
      store.dispatch(endSession());
      store.dispatch(
        packagingStarted({ sessionName: 's', zipFilename: 's.zip' })
      );
      expect(back.hasAttribute('href')).toBe(false);
      expect(back.textContent).toBe('Saving your scan...');
      store.dispatch(
        end === 'ready'
          ? packagingSucceeded({
              zipSizeBytes: 1,
              zipFileCount: 1,
              qrAnchors: [],
            })
          : packagingFailed({ error: 'full' })
      );
      expect(back.getAttribute('href')).toBe('/splat/');
      expect(back.textContent).toBe('Back to the splat page');
    }
  );

  it('leaves nothing behind when removed', () => {
    record();
    surface.remove();
    expect(app().dataset.scanFor).toBeUndefined();
    expect(document.querySelectorAll('[id*="splat"]')).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
