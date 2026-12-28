/**
 * What the Stop button and the summary's zip controls show, derived from the
 * `sessionExport` slice, and the wiring that keeps them in step with it.
 *
 * The derivation is pure ({@link describeSessionExport}, {@link stopStepLabel},
 * {@link summaryExitDecision}); the DOM writes stay in `hud.ts` and
 * `session-summary.ts`, which own those elements. {@link wireSessionExportView}
 * subscribes to the one live store; the reset for a new recording clears the
 * slice, which renders like any other change.
 *
 * @see session-export-view.ts.md
 */

import { DEFAULT_ARCHIVE_LIMITS } from 'gps-plus-slam-app-framework/storage/archive-limits';
import { formatFileSize } from 'gps-plus-slam-app-framework/utils/format-file-size';
import {
  selectSessionExport,
  type SessionExportState,
  type StopStep,
} from '../state/session-export-slice';
import {
  selectPhotoPositions,
  selectSavingPositions,
  type WithPhotoPositions,
} from '../state/photo-positions-slice';
import type { QrAnchorOutcome } from '../qr/qr-level-zip-contributor';

export const SHARE_LABEL = '📤 Share Session';
export const RETRY_LABEL = '🔁 Retry packaging';
const NEW_RECORDING_LABEL = '🔄 New Recording';
/** Said while more is written into the finished zip: by the line under the
 *  title, and by each button that waits for it. */
export const SAVING_LABEL = 'Saving, a moment';
/** On New Recording once it was tapped, until the summary is left. */
export const LEAVING_LABEL = 'One moment';

export interface SessionExportView {
  readonly share: {
    readonly hidden: boolean;
    readonly disabled: boolean;
    readonly busy: boolean;
    readonly label: string;
  };
  readonly zipSize: string;
  readonly zipFiles: string;
  readonly footnote: string;
  readonly newRecordingDisabled: boolean;
  readonly newRecordingLabel: string;
  /** The QR verdicts to show once the zip is built; null leaves the block as is. */
  readonly qrAnchors: readonly QrAnchorOutcome[] | null;
}

/**
 * The busy label of a zip build: the file count while files are added, then
 * "Finishing zip…"; plain "Packaging…" before the first report. Shared by
 * the summary and the setup screen's recovery rows.
 */
function packagingProgressLabel(filesDone: number, filesTotal: number): string {
  if (filesTotal > 0 && filesDone < filesTotal) {
    return `Packaging ${filesDone} / ${filesTotal} files…`;
  }
  return filesTotal > 0 ? 'Finishing zip…' : 'Packaging…';
}

/** What the footnote adds for a zip above the size the splat trainer opens. */
function tooLargeNote(zipSizeBytes: number | null): string {
  const limit = DEFAULT_ARCHIVE_LIMITS.maxArchiveBytes;
  return zipSizeBytes !== null && zipSizeBytes > limit
    ? ` The zip is complete, but larger than the ${formatFileSize(limit)} the splat trainer can open.`
    : '';
}

/** What the buttons wait for, some seconds at most: `saving` while more is
 *  written into the ready zip, `leaving` once the person goes on. */
type Waiting = 'saving' | 'leaving' | null;

const WAITING_LABEL = { saving: SAVING_LABEL, leaving: LEAVING_LABEL };

export function describeSessionExport(
  s: SessionExportState,
  waiting: Waiting = null
): SessionExportView {
  const noStats = {
    zipSize: '—',
    zipFiles: '—',
    qrAnchors: null,
    newRecordingLabel: NEW_RECORDING_LABEL,
  };
  switch (s.packaging) {
    case 'packaging':
      return {
        ...noStats,
        share: {
          hidden: false,
          disabled: true,
          busy: true,
          label: packagingProgressLabel(s.filesDone, s.filesTotal),
        },
        footnote:
          'Packaging the zip. Keep this page open until Share is ready.',
        newRecordingDisabled: true,
      };
    case 'ready':
      return {
        share: {
          hidden: false,
          disabled: waiting !== null,
          busy: waiting === 'saving',
          label: waiting === 'saving' ? SAVING_LABEL : SHARE_LABEL,
        },
        zipSize: s.zipSizeBytes != null ? formatFileSize(s.zipSizeBytes) : '—',
        zipFiles: s.zipFileCount != null ? String(s.zipFileCount) : '—',
        footnote: `Zip ready. The recording is also stored on this device.${tooLargeNote(s.zipSizeBytes)}`,
        newRecordingDisabled: waiting !== null,
        newRecordingLabel:
          waiting === null ? NEW_RECORDING_LABEL : WAITING_LABEL[waiting],
        qrAnchors: s.qrAnchors,
      };
    case 'failed':
      return {
        ...noStats,
        share: {
          hidden: false,
          disabled: false,
          busy: false,
          label: RETRY_LABEL,
        },
        footnote: `Packaging failed (${s.error ?? 'unknown error'}). The recording is still stored on this device.`,
        newRecordingDisabled: false,
      };
    default:
      return {
        ...noStats,
        share: {
          hidden: true,
          disabled: true,
          busy: false,
          label: SHARE_LABEL,
        },
        footnote: 'The recording is stored on this device.',
        newRecordingDisabled: false,
      };
  }
}

/** The busy Stop button's label per step; null once the stop is done. */
export function stopStepLabel(step: StopStep): string | null {
  switch (step) {
    case 'stopping':
      return '⏹ Stopping…';
    case 'saving':
      return '⏹ Saving data…';
    case 'closingAr':
      return '⏹ Closing AR…';
    default:
      return null;
  }
}

/**
 * May the user leave the summary (New Recording, Back)? Not while the zip is
 * being built, which would end the job's page state and lose the zip, nor
 * while more is written into it (`saving`). After a
 * failure, or while a built zip has not left the device, only with a
 * confirmation ({@link summaryExitConfirmMessage}).
 */
export function summaryExitDecision(
  s: SessionExportState,
  saving = false
): 'allow' | 'block' | 'confirm' {
  if (saving || s.packaging === 'packaging') return 'block';
  if (s.packaging === 'failed') return 'confirm';
  if (s.packaging === 'ready' && !s.delivered) return 'confirm';
  return 'allow';
}

/** The question asked when {@link summaryExitDecision} says `confirm`. */
export function summaryExitConfirmMessage(s: SessionExportState): string {
  if (s.packaging === 'ready') {
    return 'The zip of this recording has not been shared yet. Leave anyway? The recording stays stored on this device, and the setup screen offers to complete its zip.';
  }
  return 'The zip of this recording could not be built. Leave anyway? The recording stays stored on this device.';
}

function waitingOf(state: WithPhotoPositions): Waiting {
  if (selectSavingPositions(state)) return 'saving';
  return selectPhotoPositions(state).leaving ? 'leaving' : null;
}

interface ExportViewStore {
  getState(): { sessionExport?: SessionExportState } & WithPhotoPositions;
  subscribe(listener: () => void): () => void;
}

export interface SessionExportRenderers {
  readonly renderSummary: (view: SessionExportView) => void;
  readonly renderStopStep: (label: string) => void;
}

/**
 * Render the slice now and on every change (the reset for a new recording
 * included). Returns the disposer.
 */
export function wireSessionExportView(
  store: ExportViewStore,
  renderers: SessionExportRenderers
): () => void {
  let last: SessionExportState | null = null;
  let lastWaiting: Waiting = null;
  const render = (): void => {
    const state = store.getState();
    const s = selectSessionExport(state);
    const waiting = waitingOf(state);
    if (s === last && waiting === lastWaiting) return;
    const previous = last;
    last = s;
    lastWaiting = waiting;
    if (s.stopStep !== null && s.stopStep !== previous?.stopStep) {
      const label = stopStepLabel(s.stopStep);
      if (label !== null) renderers.renderStopStep(label);
    }
    renderers.renderSummary(describeSessionExport(s, waiting));
  };
  render();
  return store.subscribe(render);
}
