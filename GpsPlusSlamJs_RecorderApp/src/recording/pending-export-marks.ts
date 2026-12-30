/**
 * Puts a recording on, and takes it off, the durable list of recordings that
 * have not left the device as a zip (`storage/pending-exports.ts`).
 *
 * A recording goes on the list as soon as its folder exists (Start) and once
 * more at Stop, with its end time. It comes off only when a complete zip
 * was written to the picked save file and its size read back equal (then
 * its browser copy is deleted too). A delivered share only lifts the
 * leave-page warning. Whatever happens otherwise (a crash while recording,
 * a page closed while packaging, a zip only shared) leaves it listed.
 * See pending-export-marks.ts.md.
 */

import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import {
  pendingExportStore,
  type PendingExport,
} from '../storage/pending-exports';
import type { SessionFolderRef } from '../storage/session-folders';
import { disableBeforeUnloadWarning } from '../ui/navigation';
import { showToast, TOAST_DURATION_ERROR } from '../ui/toast';
import type { ReleaseOutcome, ReleaseProof } from './unfinished-recordings';
import { releaseRecordingFolder } from './unfinished-recordings-app';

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
 * The recording's zip left the page (a delivered share or download): lift
 * the leave-page warning. The recording stays on the list and its folder
 * stays: a share proves nothing about the zip that arrived, so only a
 * size-verified write to the picked file, or a confirmed loss, ever
 * releases it.
 */
export function recordingDelivered(): void {
  disableBeforeUnloadWarning();
}

/**
 * The recording's zip was written to the picked file: lift the leave-page
 * warning, and release the recording (delete its browser copy, take it off
 * the list) when `proof` holds. A refusal is only logged: the recording
 * stays listed for the setup screen. A release cut short after its mark
 * is only logged too: the next load deletes the rest of the folder and
 * the entry. The release runs in the background; the promise says what came
 * of it and never rejects.
 */
export function recordingWrittenToFile(
  ref: SessionFolderRef,
  proof: ReleaseProof
): Promise<ReleaseOutcome> {
  disableBeforeUnloadWarning();
  return releaseWrittenRecording(ref, proof);
}

/**
 * The release alone, for a recording whose warning was lifted before: when the
 * browser copy had to wait for a second write into the same file. It leaves
 * the warning as it is, since another recording may run by then. Resolves when
 * the release is over, with what came of it.
 */
export function releaseWrittenRecording(
  ref: SessionFolderRef,
  proof: ReleaseProof
): Promise<ReleaseOutcome> {
  return releaseRecordingFolder(ref, proof).then((outcome) => {
    if (outcome.kind === 'refused') {
      log.warn(
        `Kept the browser copy of ${ref.sessionName} (${outcome.reason})`
      );
    } else if (outcome.kind === 'interrupted') {
      log.warn(
        `The release of ${ref.sessionName} failed after its mark: the next load deletes the rest`
      );
    }
    return outcome;
  });
}
