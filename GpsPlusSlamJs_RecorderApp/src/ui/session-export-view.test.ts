import { describe, expect, it, vi } from 'vitest';
import {
  packagingFailed,
  packagingStarted,
  packagingSucceeded,
  sessionExportReducer,
  stopStepReached,
  zipDelivered,
  type SessionExportState,
} from '../state/session-export-slice';
import { resetSlamAppState } from 'gps-plus-slam-app-framework/state';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage/null-storage-backend';
import { createRecorderStore } from '../state/recorder-store';
import {
  describeSessionExport,
  stopStepLabel,
  summaryExitConfirmMessage,
  summaryExitDecision,
  wireSessionExportView,
  type SessionExportView,
} from './session-export-view';

const reduce = (...actions: Parameters<typeof sessionExportReducer>[1][]) =>
  actions.reduce<SessionExportState>(
    (s, a) => sessionExportReducer(s, a),
    sessionExportReducer(undefined, { type: '@@init' })
  );
const started = packagingStarted({ sessionName: 'r', zipFilename: 'r.zip' });

describe('describeSessionExport', () => {
  // Why: the summary shows before the zip exists; its numbers must not be
  // stale or invented until it does.
  it('has the numbers of the zip and the QR verdicts only once it is ready', () => {
    const none = { zipSize: '—', zipFiles: '—', qrAnchors: null };
    expect(describeSessionExport(reduce())).toEqual(none);
    expect(describeSessionExport(reduce(started))).toEqual(none);
    expect(
      describeSessionExport(reduce(started, packagingFailed({ error: 'x' })))
    ).toEqual(none);
    const built = packagingSucceeded({
      zipSizeBytes: 2048,
      zipFileCount: 9,
      qrAnchors: [],
    });
    expect(describeSessionExport(reduce(started, built))).toEqual({
      zipSize: '2.0 KB',
      zipFiles: '9',
      qrAnchors: [],
    });
  });
});

describe('stopStepLabel and summaryExitDecision', () => {
  // Why: each awaited stop step gets its own label; done has none (the
  // controls are hidden by then).
  it('labels every step but done', () => {
    expect(stopStepLabel('stopping')).toContain('Stopping');
    expect(stopStepLabel('saving')).toContain('Saving');
    expect(stopStepLabel('closingAr')).toContain('Closing AR');
    expect(stopStepLabel('done')).toBeNull();
  });

  // Why: leaving the summary mid-packaging would abandon the zip; after a
  // failure, or with a built zip that never left the device, the user
  // decides, knowingly. Only a delivered zip (or none started) leaves freely.
  it('blocks while packaging, confirms after a failure or for an unshared zip, allows otherwise', () => {
    const built = packagingSucceeded({
      zipSizeBytes: 1,
      zipFileCount: 1,
      qrAnchors: [],
    });
    expect(summaryExitDecision(reduce(started))).toBe('block');
    expect(
      summaryExitDecision(reduce(started, packagingFailed({ error: 'x' })))
    ).toBe('confirm');
    expect(summaryExitDecision(reduce(started, built))).toBe('confirm');
    expect(summaryExitDecision(reduce(started, built, zipDelivered('r')))).toBe(
      'allow'
    );
    expect(summaryExitDecision(reduce())).toBe('allow');
    // While more is written into a zip that is safe otherwise.
    const delivered = reduce(started, built, zipDelivered('r'));
    expect(summaryExitDecision(delivered, true)).toBe('block');
  });

  // Why: the question must say what is at stake: no zip at all after a
  // failure, an unshared zip that is dropped (the recording stays listed).
  it('words the leave question for a failed and for an unshared zip', () => {
    const failed = summaryExitConfirmMessage(
      reduce(started, packagingFailed({ error: 'x' }))
    );
    const unshared = summaryExitConfirmMessage(
      reduce(
        started,
        packagingSucceeded({ zipSizeBytes: 1, zipFileCount: 1, qrAnchors: [] })
      )
    );
    expect(failed).toContain('could not be built');
    expect(unshared).toContain('not been shared');
    expect(unshared).toContain('offers to complete its zip');
  });
});

describe('wireSessionExportView', () => {
  // Why: the views must follow the slice live, and a second recording (the
  // reset of the one store) must start them from an empty slice, or the
  // summary would offer the previous recording's zip.
  it('renders on change and starts a second recording empty', () => {
    const first = createRecorderStore({
      storageBackend: new NullStorageBackend(),
    });
    const renderSummary = vi.fn<(view: SessionExportView) => void>();
    const renderStopStep = vi.fn();
    const dispose = wireSessionExportView(first, {
      renderSummary,
      renderStopStep,
    });
    expect(renderSummary).toHaveBeenCalledTimes(1);

    first.dispatch(stopStepReached('saving'));
    expect(renderStopStep).toHaveBeenLastCalledWith('⏹ Saving data…');
    first.dispatch(started);
    first.dispatch(
      packagingSucceeded({ zipSizeBytes: 1, zipFileCount: 7, qrAnchors: [] })
    );
    expect(renderSummary.mock.calls.at(-1)?.[0].zipFiles).toBe('7');

    first.dispatch(resetSlamAppState());
    expect(renderSummary.mock.calls.at(-1)?.[0].zipFiles).toBe('—');
    const calls = renderSummary.mock.calls.length;

    dispose();
    first.dispatch(started);
    expect(renderSummary).toHaveBeenCalledTimes(calls);
  });
});
