/**
 * What the Stop button and the summary's numbers of the zip show, derived from
 * the `sessionExport` slice, the wiring that keeps them in step with it, and
 * whether the summary may be left. The summary's buttons: `end-page-model.ts`.
 *
 * The derivation is pure ({@link describeSessionExport}, {@link stopStepLabel},
 * {@link summaryExitDecision}); the DOM writes stay in `hud.ts` and
 * `session-summary.ts`, which own those elements. {@link wireSessionExportView}
 * subscribes to the one live store; the reset for a new recording clears the
 * slice, which renders like any other change.
 *
 * @see session-export-view.ts.md
 */

import { formatFileSize } from 'gps-plus-slam-app-framework/utils/format-file-size';
import {
  selectSessionExport,
  type SessionExportState,
  type StopStep,
} from '../state/session-export-slice';
import type { QrAnchorOutcome } from '../qr/qr-level-zip-contributor';

/** Said while more is written into the finished zip: by the line under the
 *  title, and by each button that waits for it. */
export const SAVING_LABEL = 'Saving, a moment';

export interface SessionExportView {
  readonly zipSize: string;
  readonly zipFiles: string;
  /** The QR verdicts to show once the zip is built; null leaves the block as is. */
  readonly qrAnchors: readonly QrAnchorOutcome[] | null;
}

export function describeSessionExport(
  s: SessionExportState
): SessionExportView {
  const ready = s.packaging === 'ready';
  return {
    zipSize:
      ready && s.zipSizeBytes != null ? formatFileSize(s.zipSizeBytes) : '—',
    zipFiles: ready && s.zipFileCount != null ? String(s.zipFileCount) : '—',
    qrAnchors: ready ? s.qrAnchors : null,
  };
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

interface ExportViewStore {
  getState(): { sessionExport?: SessionExportState };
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
}
