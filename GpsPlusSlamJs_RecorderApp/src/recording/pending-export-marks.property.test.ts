/**
 * Why these tests matter: whatever the list store does (resolve or reject),
 * listing a recording never rejects and shows a toast exactly when the
 * write failed; a share never releases a recording, and a write to the
 * picked file always lifts the leave-page warning and hands its proof to
 * the release. A regression would abort a recording over a bookkeeping
 * file, delete a recording on a share, or leave a written one guarded.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';

const { mockStore, mockDisable, mockShowToast } = vi.hoisted(() => ({
  mockStore: { add: vi.fn(), remove: vi.fn() },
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
} from './pending-export-marks';

const name = fc.stringMatching(/^[A-Za-z0-9_-]{1,40}$/);

describe('pending-export-marks (properties)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('listing resolves and toasts exactly on a failed write', async () => {
    await fc.assert(
      fc.asyncProperty(
        name,
        name,
        fc.nat(),
        fc.boolean(),
        async (sessionName, scenarioName, recordedAt, fails) => {
          mockShowToast.mockClear();
          mockStore.add.mockReset();
          if (fails) mockStore.add.mockRejectedValue(new Error('x'));
          else mockStore.add.mockResolvedValue([]);
          const entry = { sessionName, scenarioName, recordedAt };
          await expect(
            noteRecordingNotDelivered(entry)
          ).resolves.toBeUndefined();
          expect(mockStore.add).toHaveBeenCalledWith(entry);
          expect(mockShowToast).toHaveBeenCalledTimes(fails ? 1 : 0);
        }
      ),
      { numRuns: 50 }
    );
  });

  it('a share never releases; a write always lifts the warning and hands its proof on', async () => {
    await fc.assert(
      fc.asyncProperty(
        name,
        name,
        fc.nat(),
        fc.boolean(),
        async (sessionName, scenarioName, bytes, released) => {
          mockDisable.mockClear();
          mockRelease.mockReset();
          mockRelease.mockResolvedValue(
            released
              ? { kind: 'released' }
              : { kind: 'refused', reason: 'unproven' }
          );
          recordingDelivered();
          expect(mockRelease).not.toHaveBeenCalled();
          const ref = { scenarioName, sessionName };
          const proof = {
            kind: 'verified-write',
            bytes,
            sizeReadBack: bytes,
            filesInZip: 1,
          } as const;
          void recordingWrittenToFile(ref, proof);
          await Promise.resolve();
          expect(mockDisable).toHaveBeenCalledTimes(2);
          expect(mockRelease).toHaveBeenCalledWith(ref, proof);
          expect(mockStore.remove).not.toHaveBeenCalled();
        }
      ),
      { numRuns: 50 }
    );
  });
});
