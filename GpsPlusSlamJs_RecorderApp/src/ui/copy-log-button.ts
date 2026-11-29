/**
 * Copy log: copies the log text through the framework's `copyWithFeedback`
 * (busy, then the outcome on the button), says the outcome as a toast too,
 * and on a refused clipboard hands the text to a manual-copy view, so it
 * still gets out. The same pattern as the OsmDemo perf log's copy button.
 *
 * Two surfaces share the one flow (`copyLogWithFeedback`): the session
 * summary's Copy Log button (`wireCopyLogButton`, with a pre-selected box
 * below the buttons) and the HUD menu's Copy log row (`hud-menu-items.ts`,
 * with the menu's manual-copy sheet).
 *
 * @see copy-log-button.ts.md
 */

import {
  copyWithFeedback,
  type CopyButton,
} from 'gps-plus-slam-app-framework/utils/copy-with-feedback';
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
  failed: 'The clipboard refused the copy: copy the selected text by hand.',
  unreadable: 'Could not read the log.',
});

/** How long "Copied" stays before the idle label returns (ms). */
const CONFIRM_MS = 2500;

/** What one copy of the log needs, on any surface. */
export interface CopyLogDeps {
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

export interface CopyLogHooks {
  readonly onCopied?: () => void;
  /** The clipboard refused: show `text` for a copy by hand. */
  readonly onRefused: (text: string) => void;
}

export type CopyLogOutcome = 'copied' | 'refused' | 'unreadable';

export interface CopyLogButtonDeps extends CopyLogDeps {
  readonly button: HTMLButtonElement;
  /** Where the manual-copy box appears after a refused copy. */
  readonly fallbackHost: HTMLElement;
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

/**
 * One copy of the log: reads the text, writes it with the busy and outcome
 * labels on `target`, and says the outcome as a toast. Both async outcomes
 * end visibly; a refused copy hands the text to `hooks.onRefused`.
 */
export async function copyLogWithFeedback(
  target: CopyButton,
  deps: CopyLogDeps,
  hooks: CopyLogHooks
): Promise<CopyLogOutcome> {
  let text: string;
  try {
    text = deps.getText();
  } catch (cause) {
    log.warn('Could not read the log to copy:', cause);
    deps.notify(COPY_LOG_MESSAGES.unreadable, 'error');
    return 'unreadable';
  }
  const write = 'write' in deps ? deps.write : defaultWrite();
  const copied = await copyWithFeedback(target, text, write, {
    busy: COPY_LOG_LABELS.busy,
    done: COPY_LOG_LABELS.done,
    failed: COPY_LOG_LABELS.failed,
    onDone: () => {
      deps.notify(COPY_LOG_MESSAGES.done, 'info');
      hooks.onCopied?.();
    },
    onFailed: (cause) => {
      log.warn('Could not copy the log:', cause);
      deps.notify(COPY_LOG_MESSAGES.failed, 'error');
      hooks.onRefused(text);
    },
  });
  return copied ? 'copied' : 'refused';
}

/** The session summary's Copy Log button, with its manual-copy box. */
export function wireCopyLogButton(deps: CopyLogButtonDeps): CopyLogButton {
  const { button, fallbackHost } = deps;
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
    void copyLogWithFeedback(button, deps, {
      onCopied: () => {
        clearFallback();
        idleTimer = setTimeout(() => {
          idleTimer = undefined;
          button.textContent = COPY_LOG_LABELS.idle;
        }, CONFIRM_MS);
      },
      onRefused: showFallback,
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
