/**
 * The `?perf=1` "Copy perf log" button under the frame readout.
 *
 * The button copies `perf-log.ts`'s report through the framework's shared
 * `copyWithFeedback` (busy, then "Copied" or the failure). A phone may
 * refuse the clipboard, so a failed copy shows the report in a read-only,
 * pre-selected text box with a line saying why: the text still gets out.
 *
 * Mounted only with `?perf=1`; without it nothing here exists.
 *
 * @see perf-log-panel.ts.md
 */

import { copyWithFeedback } from "gps-plus-slam-app-framework/utils/copy-with-feedback";
import { createLogger } from "gps-plus-slam-app-framework/utils/logger";

const log = createLogger("PerfLog");

export const COPY_PERF_LOG_LABELS = Object.freeze({
  idle: "Copy perf log",
  busy: "Copying…",
  done: "Copied",
  failed: "Copy failed - text below",
});

/** How long "Copied" stays before the idle label returns (ms). */
const CONFIRM_MS = 2500;

export interface PerfLogPanel {
  dispose(): void;
}

export interface PerfLogPanelOptions {
  /**
   * The clipboard write; defaults to `navigator.clipboard.writeText`, and
   * undefined where the page has no clipboard (an http page).
   */
  readonly write?: ((text: string) => Promise<void>) | undefined;
}

function defaultWrite(): ((text: string) => Promise<void>) | undefined {
  const clipboard = navigator.clipboard as Clipboard | undefined;
  return clipboard ? (text) => clipboard.writeText(text) : undefined;
}

/**
 * The button, at the pane's top-left under the readout line. `report` is
 * called on each click, so the copy carries the session up to that moment.
 */
export function mountPerfLogPanel(
  container: HTMLElement,
  report: () => string,
  options: PerfLogPanelOptions = {},
): PerfLogPanel {
  const write = "write" in options ? options.write : defaultWrite();
  const panel = document.createElement("div");
  panel.dataset["testid"] = "perf-log";
  panel.style.cssText =
    "position:absolute;top:calc(var(--hud-bar-h, 0px) + 28px);left:4px;" +
    "z-index:5;display:flex;flex-direction:column;align-items:flex-start;" +
    "gap:4px;max-width:calc(100% - 8px);" +
    "font:11px/1.4 ui-monospace,monospace;color:#fff;";
  // The pane picks a building on pointer events: a tap here is the button's.
  for (const type of ["pointerdown", "pointerup", "click"]) {
    panel.addEventListener(type, (event) => event.stopPropagation());
  }
  const button = document.createElement("button");
  button.type = "button";
  button.dataset["testid"] = "perf-log-copy";
  button.textContent = COPY_PERF_LOG_LABELS.idle;
  button.style.cssText =
    "font:inherit;color:inherit;background:rgba(0,0,0,0.6);" +
    "border:1px solid rgba(255,255,255,0.4);border-radius:4px;" +
    "padding:4px 8px;min-height:28px;cursor:pointer;";
  panel.appendChild(button);
  container.appendChild(panel);

  let error: HTMLElement | undefined;
  let fallback: HTMLTextAreaElement | undefined;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;

  const clearFallback = (): void => {
    error?.remove();
    fallback?.remove();
    error = undefined;
    fallback = undefined;
  };

  /** Replaces any earlier fallback with one alert line saying `message`. */
  const showError = (message: string): void => {
    clearFallback();
    error = document.createElement("div");
    error.dataset["testid"] = "perf-log-error";
    error.setAttribute("role", "alert");
    error.style.cssText =
      "background:rgba(120,0,0,0.8);padding:2px 6px;border-radius:4px;";
    error.textContent = message;
    panel.append(error);
  };

  const showFallback = (text: string, cause: unknown): void => {
    log.warn("Could not copy the perf log:", cause);
    showError(
      "The clipboard refused the copy: select the text below and copy it.",
    );
    fallback = document.createElement("textarea");
    fallback.dataset["testid"] = "perf-log-fallback";
    fallback.readOnly = true;
    fallback.value = text;
    fallback.rows = 8;
    fallback.style.cssText =
      "width:min(90vw, 480px);font:inherit;color:#fff;" +
      "background:rgba(0,0,0,0.8);border:1px solid rgba(255,255,255,0.4);";
    panel.append(fallback);
    fallback.focus();
    fallback.select();
  };

  const onClick = (): void => {
    if (idleTimer !== undefined) clearTimeout(idleTimer);
    idleTimer = undefined;
    let text: string;
    try {
      text = report();
    } catch (cause) {
      // An older fallback holds an older log: it goes, so nothing on screen
      // reads as the current one.
      log.warn("Could not build the perf log:", cause);
      button.textContent = "Perf log failed";
      showError(
        `Could not build the perf log: ${cause instanceof Error ? cause.message : String(cause)}`,
      );
      return;
    }
    void copyWithFeedback(button, text, write, {
      busy: COPY_PERF_LOG_LABELS.busy,
      done: COPY_PERF_LOG_LABELS.done,
      failed: COPY_PERF_LOG_LABELS.failed,
      onDone: () => {
        clearFallback();
        idleTimer = setTimeout(() => {
          idleTimer = undefined;
          button.textContent = COPY_PERF_LOG_LABELS.idle;
        }, CONFIRM_MS);
      },
      onFailed: (cause) => showFallback(text, cause),
    });
  };
  button.addEventListener("click", onClick);

  return {
    dispose() {
      if (idleTimer !== undefined) clearTimeout(idleTimer);
      button.removeEventListener("click", onClick);
      panel.remove();
    },
  };
}
