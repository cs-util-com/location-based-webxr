import { describe, expect, it, vi } from 'vitest';
import {
  packagingFailed,
  packagingProgressed,
  packagingStarted,
  packagingSucceeded,
  sessionExportReducer,
  stopStepReached,
  zipDelivered,
  type SessionExportState,
} from '../state/session-export-slice';
import {
  photoPositionsAwaited,
  photoPositionsEnded,
  photoPositionsSaving,
  photoPositionsStarted,
} from '../state/photo-positions-slice';
import { resetSlamAppState } from 'gps-plus-slam-app-framework/state';
import { DEFAULT_ARCHIVE_LIMITS } from 'gps-plus-slam-app-framework/storage/archive-limits';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage/null-storage-backend';
import { createRecorderStore } from '../state/recorder-store';
import {
  RETRY_LABEL,
  SHARE_LABEL,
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
  // Why: while packaging, Share must be visibly busy and not tappable, and
  // say how far it is; leaving the summary is blocked.
  it('shows a busy, disabled Share with the file count while packaging', () => {
    const v = describeSessionExport(
      reduce(started, packagingProgressed({ filesDone: 12, filesTotal: 340 }))
    );
    expect(v.share).toEqual({
      hidden: false,
      disabled: true,
      busy: true,
      label: 'Packaging 12 / 340 files…',
    });
    expect(v.newRecordingDisabled).toBe(true);
    expect(v.zipSize).toBe('—');
  });

  // Why: the line under the title is out of view when the buttons are in it,
  // so each button that waits has to say why.
  it('lets Share and New Recording say that the zip is being saved', () => {
    const ready = reduce(
      started,
      packagingSucceeded({ zipSizeBytes: 5, zipFileCount: 2, qrAnchors: [] })
    );
    const v = describeSessionExport(ready, 'saving');
    expect(v.share).toEqual({
      hidden: false,
      disabled: true,
      busy: true,
      label: 'Saving, a moment',
    });
    expect(v.newRecordingDisabled).toBe(true);
    expect(v.newRecordingLabel).toBe('Saving, a moment');
    expect(summaryExitDecision(ready, true)).toBe('block');
    const after = describeSessionExport(ready);
    expect(after.share.label).toBe(SHARE_LABEL);
    expect(after.newRecordingDisabled).toBe(false);
    expect(after.newRecordingLabel).toBe('🔄 New Recording');
  });

  // Why: the export slice does not change when the write begins, and a follower
  // of that slice alone would leave the buttons open.
  it('redraws when the write into the zip begins and ends', () => {
    const store = createRecorderStore({
      storageBackend: new NullStorageBackend(),
    });
    store.dispatch(started);
    store.dispatch(
      packagingSucceeded({ zipSizeBytes: 5, zipFileCount: 2, qrAnchors: [] })
    );
    const drawn: string[] = [];
    wireSessionExportView(store, {
      renderSummary: (v) => drawn.push(v.newRecordingLabel),
      renderStopStep: () => {},
    });
    store.dispatch(photoPositionsStarted('r'));
    store.dispatch(photoPositionsSaving('r'));
    store.dispatch(photoPositionsEnded({ sessionName: 'r', phase: 'done' }));
    expect(drawn).toEqual([
      '🔄 New Recording',
      'Saving, a moment',
      '🔄 New Recording',
    ]);
  });

  // Why: after the tap the page waits up to 3 s for the calculation to end. A
  // button that looks as before is tapped again, and Share would share a zip
  // that is about to go.
  it('says that it waits once New Recording was tapped, until the reset', () => {
    const store = createRecorderStore({
      storageBackend: new NullStorageBackend(),
    });
    store.dispatch(started);
    store.dispatch(
      packagingSucceeded({ zipSizeBytes: 1, zipFileCount: 1, qrAnchors: [] })
    );
    store.dispatch(photoPositionsStarted('r'));
    const drawn: SessionExportView[] = [];
    wireSessionExportView(store, {
      renderSummary: (v) => drawn.push(v),
      renderStopStep: () => {},
    });
    store.dispatch(photoPositionsAwaited(true));
    expect(drawn.at(-1)).toMatchObject({
      share: { disabled: true, busy: false, label: SHARE_LABEL },
      newRecordingDisabled: true,
      newRecordingLabel: 'One moment',
    });
    // A leave that failed gives the buttons back.
    store.dispatch(photoPositionsAwaited(false));
    expect(drawn.at(-1)).toEqual(drawn[0]);
    store.dispatch(photoPositionsAwaited(true));
    store.dispatch(resetSlamAppState());
    expect(drawn.at(-1)?.newRecordingLabel).toBe('🔄 New Recording');
  });

  // Why: after the last session file the contributors still run; the label
  // must not sit at "340 / 340" looking stuck.
  it('says finishing once every session file is in', () => {
    const v = describeSessionExport(
      reduce(started, packagingProgressed({ filesDone: 3, filesTotal: 3 }))
    );
    expect(v.share.label).toBe('Finishing zip…');
  });

  // Why: ready is the durable final state: Share enabled, real stats, QR
  // verdicts handed to the summary.
  it('enables Share with the stats when ready', () => {
    const v = describeSessionExport(
      reduce(
        started,
        packagingSucceeded({
          zipSizeBytes: 2048,
          zipFileCount: 9,
          qrAnchors: [],
        })
      )
    );
    expect(v.share).toEqual({
      hidden: false,
      disabled: false,
      busy: false,
      label: SHARE_LABEL,
    });
    expect(v.zipFiles).toBe('9');
    expect(v.zipSize).not.toBe('—');
    expect(v.qrAnchors).toEqual([]);
  });

  // Why: other pages refuse a zip above the archive limit; the summary is
  // where the user can still learn that, and it must not claim it for a zip
  // they open (one of exactly the limit among them).
  it('says in the footnote when the finished zip is too large for other pages', () => {
    const footnoteFor = (zipSizeBytes: number) =>
      describeSessionExport(
        reduce(
          started,
          packagingSucceeded({ zipSizeBytes, zipFileCount: 9, qrAnchors: [] })
        )
      ).footnote;
    const limit = DEFAULT_ARCHIVE_LIMITS.maxArchiveBytes;
    expect(footnoteFor(limit)).toBe(
      'Zip ready. The recording is also stored on this device.'
    );
    expect(footnoteFor(limit + 1)).toBe(
      'Zip ready. The recording is also stored on this device. ' +
        'The zip is complete, but larger than the 1.0 GB the splat trainer ' +
        'can open.'
    );
  });

  // Why: a failure is surfaced with its reason and turns Share into Retry;
  // the footnote says the recording itself is not lost.
  it('offers a retry and names the reason when packaging failed', () => {
    const v = describeSessionExport(
      reduce(started, packagingFailed({ error: 'quota exceeded' }))
    );
    expect(v.share.label).toBe(RETRY_LABEL);
    expect(v.share.disabled).toBe(false);
    expect(v.footnote).toContain('quota exceeded');
    expect(v.footnote).toContain('still stored on this device');
  });

  // Why: with nothing packaged (the no-AR harness) Share stays hidden.
  it('hides Share when idle', () => {
    expect(describeSessionExport(reduce()).share.hidden).toBe(true);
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
    expect(renderSummary.mock.calls.at(-1)?.[0].share.busy).toBe(true);

    first.dispatch(resetSlamAppState());
    expect(renderSummary.mock.calls.at(-1)?.[0].share.hidden).toBe(true);
    const calls = renderSummary.mock.calls.length;

    dispose();
    first.dispatch(started);
    expect(renderSummary).toHaveBeenCalledTimes(calls);
  });
});
