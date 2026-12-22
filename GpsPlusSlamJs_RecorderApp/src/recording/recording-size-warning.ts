/**
 * Counts what a recording writes and warns once when it nears the size
 * other pages open. A warning only: it never blocks or stops a recording.
 *
 * @see recording-size-warning.ts.md
 */

import { DEFAULT_ARCHIVE_LIMITS } from 'gps-plus-slam-app-framework/storage/archive-limits';
import { formatFileSize } from 'gps-plus-slam-app-framework/utils/format-file-size';
import type { RecorderStore } from '../state/recorder-store';
import {
  recordingBytesWritten,
  selectSizeWarningDue,
  sizeWarningShown,
} from '../state/recording-size-slice';

export const SIZE_WARNING_MESSAGE = `This recording nears ${formatFileSize(DEFAULT_ARCHIVE_LIMITS.maxArchiveBytes)}, the most the tour viewer and the splat trainer can open. Stop it soon and start a new recording.`;

/**
 * The listener for the storage's written bytes: adds them up in `store` and
 * calls `warn` with {@link SIZE_WARNING_MESSAGE} once per recording.
 */
export function countRecordingBytes(
  store: Pick<RecorderStore, 'dispatch' | 'getState'>,
  warn: (message: string) => void
): (bytes: number) => void {
  return (bytes) => {
    store.dispatch(recordingBytesWritten(bytes));
    if (!selectSizeWarningDue(store.getState())) return;
    store.dispatch(sizeWarningShown());
    warn(SIZE_WARNING_MESSAGE);
  };
}
