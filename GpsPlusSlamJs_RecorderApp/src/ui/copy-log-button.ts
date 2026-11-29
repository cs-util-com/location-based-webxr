/**
 * The Copy log button: copies the log text through the framework's
 * `copyWithFeedback` (busy, then the outcome on the button), says the
 * outcome as a toast too, and on a refused clipboard shows the text
 * pre-selected in a read-only box, so it still gets out. The same pattern
 * as the OsmDemo perf log's copy button.
 *
 * @see copy-log-button.ts.md
 */

import { copyWithFeedback } from 'gps-plus-slam-app-framework/utils/copy-with-feedback';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';

const log = createLogger('CopyLog');

export const COPY_LOG_LABELS = Object.freeze({
  idle: '📋 Copy Log',
  busy: 'Copying…',
  done: 'Copied',
  failed: 'Copy failed',
});

export const COPY_LOG_MESSAGES = Object.freeze({
  done: 'Log copied',
  failed: 'The clipboard refused the copy: select the text below and copy it.',
  unreadable: 'Could not read the log.',
});

/** How long "Copied" stays before the idle label returns (ms). */
const CONFIRM_MS = 2500;

export interface CopyLogButtonDeps {
  readonly button: HTMLButtonElement;
  /** Where the manual-copy box appears after a refused copy. */
  readonly fallbackHost: HTMLElement;
  /** The log text, read at the tap. */
  readonly getText: () => string;
  /**
   * The clipboard write; `navigator.clipboard.writeText` by default, and
   * undefined where the page has none (an http page).
   */
  readonly write?: ((text: string) => Promise<void>) | undefined;
  /** Shows one outcome message (the app's toast). */
  readonly notify: (message: string, severity: 'info' | 'error') => void;
}

export interface CopyLogButton {
  /** Removes the manual-copy box and restores the idle label. */
  reset(): void;
  dispose(): void;
}

function defaultWrite(): ((text: string) => Promise<void>) | undefined {
  const clipboard = (globalThis.navigator as Navigator | undefined)?.clipboard;
  return clipboard ? (text) => clipboard.writeText(text) : undefined;
}

export function wireCopyLogButton(deps: CopyLogButtonDeps): CopyLogButton {
  const { button, fallbackHost } = deps;
  const write = 'write' in deps ? deps.write : defaultWrite();
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let fallback: HTMLTextAreaElement | undefined;

  const clearFallback = (): void => {
    fallback?.remove();
    fallback = undefined;
    fallbackHost.classList.add('hidden');
  };

  const showFallback = (text: string): void => {
    clearFallback();
    fallback = document.createElement('textarea');
    fallback.dataset['testid'] = 'copy-log-fallback';
    fallback.readOnly = true;
    fallback.value = text;
    fallback.rows = 8;
    fallback.className =
      'w-full mt-2 p-2 text-xs font-mono bg-gray-900 text-gray-100 border border-gray-600 rounded';
    fallbackHost.append(fallback);
    fallbackHost.classList.remove('hidden');
    fallback.focus();
    fallback.select();
  };

  const clearTimer = (): void => {
    if (idleTimer !== undefined) clearTimeout(idleTimer);
    idleTimer = undefined;
  };

  const onClick = (): void => {
    if (button.disabled) return;
    clearTimer();
    let text: string;
    try {
      text = deps.getText();
    } catch (cause) {
      log.warn('Could not read the log to copy:', cause);
      deps.notify(COPY_LOG_MESSAGES.unreadable, 'error');
      return;
    }
    void copyWithFeedback(button, text, write, {
      busy: COPY_LOG_LABELS.busy,
      done: COPY_LOG_LABELS.done,
      failed: COPY_LOG_LABELS.failed,
      onDone: () => {
        clearFallback();
        deps.notify(COPY_LOG_MESSAGES.done, 'info');
        idleTimer = setTimeout(() => {
          idleTimer = undefined;
          button.textContent = COPY_LOG_LABELS.idle;
        }, CONFIRM_MS);
      },
      onFailed: (cause) => {
        log.warn('Could not copy the log:', cause);
        deps.notify(COPY_LOG_MESSAGES.failed, 'error');
        showFallback(text);
      },
    });
  };
  button.addEventListener('click', onClick);

  return {
    reset() {
      clearTimer();
      clearFallback();
      button.textContent = COPY_LOG_LABELS.idle;
    },
    dispose() {
      clearTimer();
      clearFallback();
      button.removeEventListener('click', onClick);
    },
  };
}
