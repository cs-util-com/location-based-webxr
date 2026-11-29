/**
 * What the Stop button and the summary's zip controls show, derived from the
 * `sessionExport` slice, and the wiring that keeps them in step with it.
 *
 * The derivation is pure ({@link describeSessionExport}, {@link stopStepLabel},
 * {@link summaryExitDecision}); the DOM writes stay in `hud.ts` and
 * `session-summary.ts`, which own those elements. {@link wireSessionExportView}
 * follows the store ref, so the view re-attaches when a new recording swaps
 * the store.
 *
 * @see session-export-view.ts.md
 */

import { formatFileSize } from 'gps-plus-slam-app-framework/utils/format-file-size';
import {
  selectSessionExport,
  type SessionExportState,
  type StopStep,
} from '../state/session-export-slice';
import { followStore, type StoreRef } from '../state/store-ref';
import type { QrAnchorOutcome } from '../qr/qr-level-zip-contributor';

export const SHARE_LABEL = '📤 Share Session';
export const RETRY_LABEL = '🔁 Retry packaging';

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
  /** The QR verdicts to show once the zip is built; null leaves the block as is. */
  readonly qrAnchors: readonly QrAnchorOutcome[] | null;
}

/**
 * The busy label of a zip build: the file count while files are added, then
 * "Finishing zip…"; plain "Packaging…" before the first report. Shared by
 * the summary and the setup screen's recovery rows.
 */
export function packagingProgressLabel(
  filesDone: number,
  filesTotal: number
): string {
  if (filesTotal > 0 && filesDone < filesTotal) {
    return `Packaging ${filesDone} / ${filesTotal} files…`;
  }
  return filesTotal > 0 ? 'Finishing zip…' : 'Packaging…';
}

export function describeSessionExport(
  s: SessionExportState
): SessionExportView {
  const noStats = { zipSize: '—', zipFiles: '—', qrAnchors: null };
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
          disabled: false,
          busy: false,
          label: SHARE_LABEL,
        },
        zipSize: s.zipSizeBytes != null ? formatFileSize(s.zipSizeBytes) : '—',
        zipFiles: s.zipFileCount != null ? String(s.zipFileCount) : '—',
        footnote: 'Zip ready. The recording is also stored on this device.',
        newRecordingDisabled: false,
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
 * being built: that would end the job's page state and lose the zip. After a
 * failure, or while a built zip has not left the device, only with a
 * confirmation ({@link summaryExitConfirmMessage}).
 */
export function summaryExitDecision(
  s: SessionExportState
): 'allow' | 'block' | 'confirm' {
  if (s.packaging === 'packaging') return 'block';
  if (s.packaging === 'failed') return 'confirm';
  if (s.packaging === 'ready' && !s.delivered) return 'confirm';
  return 'allow';
}

/** The question asked when {@link summaryExitDecision} says `confirm`. */
export function summaryExitConfirmMessage(s: SessionExportState): string {
  if (s.packaging === 'ready') {
    return 'The zip of this recording has not been shared yet. Leave anyway? The recording stays stored on this device, under Not shared yet on the setup screen.';
  }
  return 'The zip of this recording could not be built. Leave anyway? The recording stays stored on this device.';
}

interface ExportViewStore {
  getState(): { sessionExport?: SessionExportState };
  subscribe(listener: () => void): () => void;
}

export interface SessionExportRenderers {
  readonly renderSummary: (view: SessionExportView) => void;
  readonly renderStopStep: (label: string) => void;
}

/**
 * Render the slice now and on every change, following store swaps.
 * Returns the disposer.
 */
export function wireSessionExportView<T extends ExportViewStore>(
  storeRef: StoreRef<T>,
  renderers: SessionExportRenderers
): () => void {
  return followStore(storeRef, (store) => {
    let last: SessionExportState | null = null;
    const render = (): void => {
      const s = selectSessionExport(store.getState());
      if (s === last) return;
      const previous = last;
      last = s;
      if (s.stopStep !== null && s.stopStep !== previous?.stopStep) {
        const label = stopStepLabel(s.stopStep);
        if (label !== null) renderers.renderStopStep(label);
      }
      renderers.renderSummary(describeSessionExport(s));
    };
    render();
    return store.subscribe(render);
  });
}
