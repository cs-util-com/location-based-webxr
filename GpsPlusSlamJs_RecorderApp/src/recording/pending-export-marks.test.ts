/**
 * Why these tests matter: these two calls decide whether a recording is
 * offered again after the page dies. Listing must never stop the recording
 * flow and must say so visibly when it fails; releasing must lift the
 * leave-page warning even when the list cannot be written.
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

import {
  noteRecordingNotDelivered,
  releaseRecording,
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

  // Why: releasing lifts the warning and removes the entry; a failed
  // removal only logs (the row shows once more and can be removed there).
  it('lifts the warning and removes the entry, even when removal fails', async () => {
    mockStore.remove.mockRejectedValueOnce(new Error('locked'));
    expect(() => releaseRecording('recording-1')).not.toThrow();
    expect(mockDisable).toHaveBeenCalledTimes(1);
    expect(mockStore.remove).toHaveBeenCalledWith('recording-1');
    await Promise.resolve();
    expect(mockShowToast).not.toHaveBeenCalled();
  });
});
