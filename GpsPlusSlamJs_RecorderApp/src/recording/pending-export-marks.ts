/**
 * Puts a recording on, and takes it off, the durable list of recordings that
 * have not left the device as a zip (`storage/pending-exports.ts`).
 *
 * A recording goes on the list as soon as its folder exists (Start) and once
 * more at Stop, with its end time. It comes off only when the zip left the
 * page (a delivered share or download), when the zip was written to the
 * picked save file, or when the user leaves a summary whose zip is ready.
 * Whatever happens in between (a crash while recording, a page closed while
 * packaging, a zip never shared) leaves it listed for the setup screen.
 * See pending-export-marks.ts.md.
 */

import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import {
  pendingExportStore,
  type PendingExport,
} from '../storage/pending-exports';
import { disableBeforeUnloadWarning } from '../ui/navigation';
import { showToast, TOAST_DURATION_ERROR } from '../ui/toast';

const log = createLogger('PendingExportMarks');

/**
 * List the recording (again). A failure is shown as a toast, which stays
 * visible over the summary and the recording controls, and does not stop
 * the caller: the recording's files are still written.
 */
export async function noteRecordingNotDelivered(
  entry: PendingExport
): Promise<void> {
  try {
    await pendingExportStore.add(entry);
  } catch (err) {
    log.error('Could not put the recording on the recovery list:', err);
    showToast(
      'Could not add this recording to the recovery list - see logs. Its files stay on this device.',
      { severity: 'error', duration: TOAST_DURATION_ERROR }
    );
  }
}

/**
 * The recording's zip is safe (delivered, written to the save file, or the
 * user left its ready summary): lift the leave-page warning and take it off
 * the list. A failed removal is only logged: the row shows once more on the
 * setup screen and can be removed there.
 */
export function releaseRecording(sessionName: string): void {
  disableBeforeUnloadWarning();
  pendingExportStore.remove(sessionName).catch((err: unknown) => {
    log.warn('Could not take the recording off the recovery list:', err);
  });
}
