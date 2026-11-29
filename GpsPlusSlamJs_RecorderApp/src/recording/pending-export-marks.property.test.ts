/**
 * Why these tests matter: whatever the list store does (resolve or reject),
 * listing a recording never rejects and shows a toast exactly when the
 * write failed, and releasing always lifts the leave-page warning. A
 * regression on either would either abort a recording over a bookkeeping
 * file or leave a released recording guarded forever.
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

import {
  noteRecordingNotDelivered,
  releaseRecording,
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

  it('releasing always lifts the warning and removes that recording', async () => {
    await fc.assert(
      fc.asyncProperty(name, fc.boolean(), async (sessionName, fails) => {
        mockDisable.mockClear();
        mockStore.remove.mockReset();
        if (fails) mockStore.remove.mockRejectedValue(new Error('x'));
        else mockStore.remove.mockResolvedValue([]);
        releaseRecording(sessionName);
        await Promise.resolve();
        expect(mockDisable).toHaveBeenCalledTimes(1);
        expect(mockStore.remove).toHaveBeenCalledWith(sessionName);
      }),
      { numRuns: 50 }
    );
  });
});
