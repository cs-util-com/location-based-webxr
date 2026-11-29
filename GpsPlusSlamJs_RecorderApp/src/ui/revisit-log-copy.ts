/**
 * The settings modal's "Copy revisit correction log" button: copies the
 * log of the current (or last) AR session's revisit correction to the
 * clipboard, through the framework's `copyWithFeedback` (busy and disabled
 * while the write runs, the real outcome after). A failed copy also says so
 * on the app's error line.
 *
 * Sidecar: `revisit-log-copy.ts.md`.
 */

import {
  copyWithFeedback,
  type CopyButton,
} from 'gps-plus-slam-app-framework/utils/copy-with-feedback';

export const REVISIT_LOG_COPY_LABELS = Object.freeze({
  idle: 'Copy revisit correction log',
  busy: 'Copying...',
  done: 'Log copied',
  failed: 'Copy failed, try again',
});

/** What is copied when no session has written a line yet. */
export const REVISIT_LOG_EMPTY =
  'No revisit correction log yet: switch the revisit correction on and enter AR.';

export const REVISIT_LOG_COPY_FAILED =
  'Could not copy the revisit correction log to the clipboard.';

export interface RevisitLogCopyDeps {
  readonly button: CopyButton & {
    addEventListener(type: 'click', listener: () => void): void;
    removeEventListener(type: 'click', listener: () => void): void;
  };
  /** The log text, or null when no session has run. */
  readonly getLog: () => string | null;
  /** Normally `navigator.clipboard.writeText`; undefined where there is none. */
  readonly copyText: ((text: string) => Promise<void>) | undefined;
  /** The app's error channel. */
  readonly showError: (message: string) => void;
}

export interface RevisitLogCopy {
  /** What a click does; resolves whether the log was copied. */
  copy(): Promise<boolean>;
  /** Remove the click listener. */
  dispose(): void;
}

export function wireRevisitLogCopy(deps: RevisitLogCopyDeps): RevisitLogCopy {
  const { button } = deps;
  button.textContent = REVISIT_LOG_COPY_LABELS.idle;
  const copy = (): Promise<boolean> => {
    let text: string;
    try {
      const log = deps.getLog();
      text = log === null || log === '' ? REVISIT_LOG_EMPTY : log;
    } catch {
      text = REVISIT_LOG_EMPTY;
    }
    return copyWithFeedback(button, text, deps.copyText, {
      busy: REVISIT_LOG_COPY_LABELS.busy,
      done: REVISIT_LOG_COPY_LABELS.done,
      failed: REVISIT_LOG_COPY_LABELS.failed,
      onFailed: () => deps.showError(REVISIT_LOG_COPY_FAILED),
    });
  };
  const onClick = (): void => void copy();
  button.addEventListener('click', onClick);
  return {
    copy,
    dispose: () => button.removeEventListener('click', onClick),
  };
}
