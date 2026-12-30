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
  handoverBegun,
  handoverEnded,
  handoverRefused,
} from '../state/scan-handover-slice';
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
const leaveFor = vi.fn();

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
  leaveFor.mockReset();
  surface = mountSplatScanSurface({
    store,
    app: app(),
    depthSamples: () => depthSamples,
    endScan,
    leaveFor,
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

  const onward = () => document.getElementById('btn-continue-to-splat')!;
  /** A scan that ended, with its zip `ready` or `failed`. */
  function packed(end: 'ready' | 'failed'): void {
    record();
    store.dispatch(endSession());
    store.dispatch(packagingStarted({ sessionName: 's', zipFilename: 'z' }));
    expectSaving();
    store.dispatch(
      end === 'ready'
        ? packagingSucceeded({
            zipSizeBytes: 1,
            zipFileCount: 1,
            qrAnchors: [],
          })
        : packagingFailed({ error: 'full' })
    );
  }
  function expectSaving(): void {
    expect(onward().classList.contains('hidden')).toBe(false);
    expect(onward().textContent).toBe('Saving your scan...');
    expect(onward().hasAttribute('href')).toBe(false);
  }

  // Why: it is the first button on the end page. Followed too early, it
  // leaves a scan that the splat page cannot open.
  it.each([true, false])(
    'goes on to this scan once it is safe, above the other buttons (copy: %s)',
    (copied) => {
      packed('ready');
      store.dispatch(handoverBegun('scan-1'));
      expectSaving();
      onward().click();
      expect(leaveFor).not.toHaveBeenCalled();
      store.dispatch(handoverEnded({ scanId: 'scan-1', copied }));
      expect(onward().textContent).toBe('Continue');
      expect(onward().getAttribute('href')).toBe('/splat/?scan=scan-1');
      expect(onward().nextElementSibling?.id).toBe('row');
      onward().click();
      expect(leaveFor).toHaveBeenCalledExactlyOnceWith('/splat/?scan=scan-1');
    }
  );

  // Why: a scan that is not proven whole in a file would be left behind.
  it('offers no way on without a zip that is safe', () => {
    packed('failed');
    expect(onward().classList.contains('hidden')).toBe(true);
    // Retry: packing again may still end well.
    store.dispatch(packagingStarted({ sessionName: 's', zipFilename: 'z' }));
    expectSaving();
    store.dispatch(
      packagingSucceeded({ zipSizeBytes: 1, zipFileCount: 1, qrAnchors: [] })
    );
    // A zip that is only in the page, to be shared.
    expect(onward().classList.contains('hidden')).toBe(true);
    store.dispatch(handoverBegun('a'));
    store.dispatch(handoverRefused('a'));
    expect(onward().classList.contains('hidden')).toBe(true);
  });

  it('leaves the tab alone when the link opens another one', () => {
    packed('ready');
    store.dispatch(handoverBegun('a'));
    store.dispatch(handoverEnded({ scanId: 'a', copied: true }));
    const event = new MouseEvent('click', { ctrlKey: true, cancelable: true });
    onward().dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(leaveFor).not.toHaveBeenCalled();
  });

  it('leaves nothing behind when removed', () => {
    record();
    surface.remove();
    expect(app().dataset.scanFor).toBeUndefined();
    expect(document.querySelectorAll('[id*="splat"]')).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
