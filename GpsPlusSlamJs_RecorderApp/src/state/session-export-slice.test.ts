import { describe, expect, it } from 'vitest';
import {
  packagingFailed,
  packagingProgressed,
  packagingStarted,
  packagingSucceeded,
  selectSessionExport,
  sessionExportReducer,
  stopReset,
  stopStepReached,
  zipDelivered,
  zipDoubted,
  zipShared,
  zipExtended,
  type SessionExportState,
} from './session-export-slice';

const init = (): SessionExportState =>
  sessionExportReducer(undefined, { type: '@@init' });

function packaging(): SessionExportState {
  return sessionExportReducer(
    init(),
    packagingStarted({ sessionName: 'rec-1', zipFilename: 'rec-1.zip' })
  );
}

describe('sessionExport slice: stop steps', () => {
  // Why: the Stop button names the step the stop is in. A step reported late
  // (an await resolving out of order) must not move the label backwards.
  it('moves the stop step forward only', () => {
    let s = sessionExportReducer(init(), stopStepReached('saving'));
    expect(s.stopStep).toBe('saving');
    s = sessionExportReducer(s, stopStepReached('stopping'));
    expect(s.stopStep).toBe('saving');
    s = sessionExportReducer(s, stopStepReached('closingAr'));
    expect(s.stopStep).toBe('closingAr');
  });

  // Why: a stop that throws restores the Stop button; the store must agree
  // so a later stop starts from the first step again.
  it('stopReset clears the step', () => {
    const s = sessionExportReducer(
      sessionExportReducer(init(), stopStepReached('saving')),
      stopReset()
    );
    expect(s.stopStep).toBeNull();
  });

  // Why: a malformed action (a typo'd step) must be ignored, never stored.
  it('ignores an unknown step', () => {
    const s = sessionExportReducer(
      init(),
      stopStepReached('teleporting' as never)
    );
    expect(s.stopStep).toBeNull();
  });
});

describe('sessionExport slice: packaging', () => {
  // Why: the summary renders "Packaging" from this transition; the counts
  // and error of a failed earlier attempt must not leak into a retry.
  it('starts packaging from idle and from failed, with clean counts', () => {
    const s = packaging();
    expect(s.packaging).toBe('packaging');
    expect(s.sessionName).toBe('rec-1');
    expect(s.zipFilename).toBe('rec-1.zip');

    const failed = sessionExportReducer(
      sessionExportReducer(
        s,
        packagingProgressed({ filesDone: 3, filesTotal: 9 })
      ),
      packagingFailed({ error: 'disk full' })
    );
    const retried = sessionExportReducer(
      failed,
      packagingStarted({ sessionName: 'rec-1', zipFilename: 'rec-1.zip' })
    );
    expect(retried.packaging).toBe('packaging');
    expect(retried.filesDone).toBe(0);
    expect(retried.filesTotal).toBe(0);
    expect(retried.error).toBeNull();
  });

  // Why: a second start while a zip is being built would run two jobs on
  // one recording; a start after ready would throw away a good zip.
  it('refuses to start while packaging or after ready', () => {
    const s = sessionExportReducer(
      packaging(),
      packagingStarted({ sessionName: 'other', zipFilename: 'o.zip' })
    );
    expect(s.sessionName).toBe('rec-1');
    const ready = sessionExportReducer(
      s,
      packagingSucceeded({ zipSizeBytes: 10, zipFileCount: 2, qrAnchors: [] })
    );
    const again = sessionExportReducer(
      ready,
      packagingStarted({ sessionName: 'other', zipFilename: 'o.zip' })
    );
    expect(again).toBe(ready);
  });

  // Why: an empty name would leave the job nothing to resolve or share.
  it('refuses a start without a session name or filename', () => {
    expect(
      sessionExportReducer(
        init(),
        packagingStarted({ sessionName: '', zipFilename: 'a.zip' })
      ).packaging
    ).toBe('idle');
    expect(
      sessionExportReducer(
        init(),
        packagingStarted({ sessionName: 'a', zipFilename: '  ' })
      ).packaging
    ).toBe('idle');
  });

  // Why: the label reads "N / M files"; a malformed or stale report must
  // never make it count backwards or past the total.
  it('accepts monotonic, in-range progress only while packaging', () => {
    let s = sessionExportReducer(
      packaging(),
      packagingProgressed({ filesDone: 4, filesTotal: 10 })
    );
    expect([s.filesDone, s.filesTotal]).toEqual([4, 10]);
    for (const bad of [
      { filesDone: 3, filesTotal: 10 },
      { filesDone: 11, filesTotal: 10 },
      { filesDone: -1, filesTotal: 10 },
      { filesDone: 5.5, filesTotal: 10 },
      { filesDone: Number.NaN, filesTotal: 10 },
    ]) {
      s = sessionExportReducer(s, packagingProgressed(bad));
      expect([s.filesDone, s.filesTotal]).toEqual([4, 10]);
    }
    const idle = sessionExportReducer(
      init(),
      packagingProgressed({ filesDone: 1, filesTotal: 2 })
    );
    expect(idle.filesDone).toBe(0);
  });

  // Why: ready is the durable final state the Share button enables on; it
  // carries the stats the summary shows and the QR verdicts the zip build
  // produced.
  it('records the zip stats and QR verdicts on success', () => {
    const anchors = [
      { text: 'GPSSLAM:a', id: 'a', written: true, detail: 'ok' },
    ];
    const s = sessionExportReducer(
      packaging(),
      packagingSucceeded({
        zipSizeBytes: 2048,
        zipFileCount: 7,
        qrAnchors: anchors as never,
      })
    );
    expect(s.packaging).toBe('ready');
    expect(s.zipSizeBytes).toBe(2048);
    expect(s.zipFileCount).toBe(7);
    expect(s.qrAnchors).toEqual(anchors);
  });

  // Why: a success with nonsense stats is a bug upstream; storing it would
  // show "NaN B". The reducer keeps the job in packaging, so the caller's
  // failure path (not a fake ready) decides what the user sees.
  it('ignores a success with invalid stats', () => {
    const s = sessionExportReducer(
      packaging(),
      packagingSucceeded({
        zipSizeBytes: -1,
        zipFileCount: 2,
        qrAnchors: [],
      })
    );
    expect(s.packaging).toBe('packaging');
  });

  // Why: the failure must be visible and retryable; an empty message still
  // has to say something.
  it('records a failure with a message, only while packaging', () => {
    const s = sessionExportReducer(packaging(), packagingFailed({ error: '' }));
    expect(s.packaging).toBe('failed');
    expect(s.error).toBe('Unknown error');
    const fromIdle = sessionExportReducer(
      init(),
      packagingFailed({ error: 'x' })
    );
    expect(fromIdle.packaging).toBe('idle');
  });

  // Why: leaving a summary skips the question only once the zip has left
  // the page, so a delivery is recorded for a built zip and nothing else.
  it('records a delivery only for a ready zip', () => {
    expect(init().delivered).toBe(false);
    expect(sessionExportReducer(init(), zipDelivered('rec-1')).delivered).toBe(
      false
    );
    expect(
      sessionExportReducer(packaging(), zipDelivered('rec-1')).delivered
    ).toBe(false);
    const failed = sessionExportReducer(
      packaging(),
      packagingFailed({ error: 'x' })
    );
    expect(sessionExportReducer(failed, zipDelivered('rec-1')).delivered).toBe(
      false
    );
    const ready = sessionExportReducer(
      packaging(),
      packagingSucceeded({ zipSizeBytes: 1, zipFileCount: 1, qrAnchors: [] })
    );
    expect(ready.delivered).toBe(false);
    expect(sessionExportReducer(ready, zipDelivered('rec-1')).delivered).toBe(
      true
    );
  });

  // Why: a share resolves long after its tap. A share of an earlier zip
  // that resolves once another recording's zip is ready must not mark
  // that one delivered, or leaving its summary would skip the question for
  // a zip that never left the device.
  it('records a delivery only for the zip of the session that was shared', () => {
    const ready = sessionExportReducer(
      packaging(),
      packagingSucceeded({ zipSizeBytes: 1, zipFileCount: 1, qrAnchors: [] })
    );
    expect(sessionExportReducer(ready, zipDelivered('rec-0')).delivered).toBe(
      false
    );
    expect(
      sessionExportReducer(ready, zipDelivered(undefined as unknown as string))
        .delivered
    ).toBe(false);
  });

  // Why: a zip written to the picked file has left the page too, but nobody
  // shared it, and what the page says next differs.
  it('tells a share from another delivery', () => {
    const ready = sessionExportReducer(
      packaging(),
      packagingSucceeded({ zipSizeBytes: 1, zipFileCount: 1, qrAnchors: [] })
    );
    const after = (a: Parameters<typeof sessionExportReducer>[1]) => {
      const { delivered, shared } = sessionExportReducer(ready, a);
      return [delivered, shared];
    };
    expect(after(zipDelivered('rec-1'))).toEqual([true, false]);
    expect(after(zipShared('rec-1'))).toEqual([true, true]);
    expect(after(zipShared('rec-0'))).toEqual([false, false]);
    expect(sessionExportReducer(packaging(), zipShared('rec-1')).shared).toBe(
      false
    );
  });

  // Why: a written file that is not proven whole keeps Share the main button.
  // A late answer for another recording must not cast that doubt.
  it('notes a doubt about the ready zip of its own session only', () => {
    const delivered = [
      packagingSucceeded({ zipSizeBytes: 1, zipFileCount: 1, qrAnchors: [] }),
      zipDelivered('rec-1'),
    ].reduce(sessionExportReducer, packaging());
    const other = sessionExportReducer(delivered, zipDoubted('rec-0'));
    expect(other.doubted).toBe(false);
    const doubted = sessionExportReducer(delivered, zipDoubted('rec-1'));
    expect(doubted).toEqual({ ...delivered, doubted: true });
    const early = sessionExportReducer(packaging(), zipDoubted('rec-1'));
    expect(early.doubted).toBe(false);
  });

  // Why: the summary shows the size and the files of the zip on the phone, also
  // after the photo positions were added; a late answer for another recording
  // must not change them.
  it('takes the new size of the ready zip of its own session only', () => {
    const ready = sessionExportReducer(
      packaging(),
      packagingSucceeded({ zipSizeBytes: 1, zipFileCount: 1, qrAnchors: [] })
    );
    const more = { sessionName: 'rec-1', zipSizeBytes: 9, zipFileCount: 2 };
    expect(sessionExportReducer(ready, zipExtended(more))).toEqual({
      ...ready,
      zipSizeBytes: 9,
      zipFileCount: 2,
    });
    for (const [state, payload] of [
      [ready, { ...more, sessionName: 'rec-0' }],
      [ready, { ...more, zipSizeBytes: NaN }],
      [packaging(), more],
    ] as const)
      expect(sessionExportReducer(state, zipExtended(payload))).toEqual(state);
  });

  // Why: views read the slice through this selector; a store without the
  // slice (a replay store, a test store) must read as idle, not crash.
  it('selects idle for a state without the slice', () => {
    expect(selectSessionExport({}).packaging).toBe('idle');
    expect(selectSessionExport({ sessionExport: packaging() }).packaging).toBe(
      'packaging'
    );
  });
});
