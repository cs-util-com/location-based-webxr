/**
 * Why these tests matter: these two calls decide whether a recording is
 * offered again after the page dies. Listing must never stop the recording
 * flow and must say so visibly when it fails; a share must never release;
 * a write to the picked file releases only through the proof-checking
 * release.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockStore, mockDisable, mockShowToast } = vi.hoisted(() => ({
  mockStore: {
    add: vi.fn().mockResolvedValue([]),
    remove: vi.fn().mockResolvedValue([]),
  },
  mockDisable: vi.fn(),
  mockShowToast: vi.fn(),
}));
vi.mock('../storage/pending-exports', () => ({
  pendingExportStore: mockStore,
}));
vi.mock('../ui/navigation', () => ({
  disableBeforeUnloadWarning: mockDisable,
}));
vi.mock('../ui/toast', () => ({
  showToast: mockShowToast,
  TOAST_DURATION_ERROR: 8000,
}));
const { mockRelease } = vi.hoisted(() => ({ mockRelease: vi.fn() }));
vi.mock('./unfinished-recordings-app', () => ({
  releaseRecordingFolder: mockRelease,
}));

import {
  noteRecordingNotDelivered,
  recordingDelivered,
  recordingWrittenToFile,
  releaseWrittenRecording,
} from './pending-export-marks';

const entry = {
  sessionName: 'recording-1',
  scenarioName: 'Default',
  recordedAt: 1_000,
};

describe('pending-export-marks', () => {
  beforeEach(() => vi.clearAllMocks());

  // Why: the entry is what the setup screen offers; it is stored as given.
  it('lists the recording as given', async () => {
    await noteRecordingNotDelivered(entry);
    expect(mockStore.add).toHaveBeenCalledWith(entry);
    expect(mockShowToast).not.toHaveBeenCalled();
  });

  // Why: a failed list write must be seen (a toast is visible over the
  // summary and the recording controls) and must not reject, or Start and
  // Stop would abort over a bookkeeping file.
  it('shows a failed listing as an error toast and resolves', async () => {
    mockStore.add.mockRejectedValueOnce(new Error('no opfs'));
    await expect(noteRecordingNotDelivered(entry)).resolves.toBeUndefined();
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.stringContaining('recovery list'),
      expect.objectContaining({ severity: 'error' })
    );
  });

  // Why: a delivered share proves nothing about the zip that arrived; it
  // lifts the leave warning and must neither take the recording off the
  // list nor delete its browser copy.
  it('a delivered share lifts the warning and releases nothing', () => {
    recordingDelivered();
    expect(mockDisable).toHaveBeenCalledTimes(1);
    expect(mockStore.remove).not.toHaveBeenCalled();
    expect(mockRelease).not.toHaveBeenCalled();
  });

  // Why: a zip written to the picked file lifts the warning and hands the
  // proof to the release, which alone decides; a refusal only logs and
  // never rejects into the packaging flow.
  it('a write to the picked file releases with its proof, a refusal only logs', async () => {
    const ref = { scenarioName: 'Default', sessionName: 'recording-1' };
    const proof = {
      kind: 'verified-write',
      bytes: 9,
      sizeReadBack: 9,
      filesInZip: 3,
    } as const;
    mockRelease.mockResolvedValueOnce({ kind: 'refused', reason: 'unproven' });
    const released = recordingWrittenToFile(ref, proof);
    // What came of it decides whether the scan may go on to the splat page.
    await expect(released).resolves.toEqual({
      kind: 'refused',
      reason: 'unproven',
    });
    expect(mockDisable).toHaveBeenCalledTimes(1);
    expect(mockRelease).toHaveBeenCalledWith(ref, proof);
    expect(mockShowToast).not.toHaveBeenCalled();
  });

  // Why: a release cut short after its mark is no refusal: the entry is
  // marked released and the next load deletes the rest of the folder.
  // The log must say so, not stay silent or claim the copy was kept.
  it('logs a release cut short after its mark as finished by the next load', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const ref = { scenarioName: 'Default', sessionName: 'recording-1' };
      mockRelease.mockResolvedValueOnce({ kind: 'interrupted' });
      void recordingWrittenToFile(ref, {
        kind: 'verified-write',
        bytes: 9,
        sizeReadBack: 9,
        filesInZip: 3,
      });
      await vi.waitFor(() =>
        expect(warn.mock.calls.flat().join(' ')).toContain(
          'the next load deletes the rest'
        )
      );
      expect(warn.mock.calls.flat().join(' ')).not.toContain('Kept');
      expect(mockShowToast).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  // Why: this release may come when the next recording already runs, whose
  // leave-page warning it must not lift.
  it('releases alone without touching the leave-page warning', async () => {
    mockRelease.mockResolvedValueOnce({ kind: 'released' });
    const ref = { scenarioName: 'Default', sessionName: 'recording-1' };
    const proof = {
      kind: 'verified-write',
      bytes: 5,
      sizeReadBack: 5,
      filesInZip: 2,
    } as const;
    await expect(releaseWrittenRecording(ref, proof)).resolves.toEqual({
      kind: 'released',
    });
    expect(mockRelease).toHaveBeenCalledWith(ref, proof);
    expect(mockDisable).not.toHaveBeenCalled();
  });
});
