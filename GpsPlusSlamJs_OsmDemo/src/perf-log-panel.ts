/**
 * The `?perf=1` perf-log file button under the frame readout.
 *
 * Exports `perf-log.ts`'s report as a dated `.json` file through the
 * framework's `shareOrDownloadBlob` (shared on a coarse-pointer device with
 * file sharing, downloaded otherwise). Follows the async-UI rule across busy,
 * done, not-delivered, and failed states.
 *
 * Mounted only with `?perf=1`; without it nothing here exists.
 *
 * @see perf-log-panel.ts.md
 */

import {
  JSON_FILE_TYPE,
  prefersFileShare,
  shareOrDownloadBlob,
  type ShareOrDownloadDeps,
} from "gps-plus-slam-app-framework/storage";
import { datedFileName } from "gps-plus-slam-app-framework/utils/dated-file-name";
import { createLogger } from "gps-plus-slam-app-framework/utils/logger";

const log = createLogger("PerfLog");

export const PERF_LOG_LABELS = Object.freeze({
  share: Object.freeze({
    idle: "Share perf log",
    busy: "Sharing…",
    done: "Shared",
  }),
  download: Object.freeze({
    idle: "Download perf log",
    busy: "Downloading…",
    done: "Downloaded",
  }),
  notDelivered: "Not delivered",
  failed: "Perf log failed",
});

/** How long a completion or not-delivered label stays before idle returns (ms). */
const CONFIRM_MS = 2500;

export interface PerfLogPanel {
  dispose(): void;
}

export interface PerfLogPanelOptions {
  /** Injected browser capabilities for `prefersFileShare` and `shareOrDownloadBlob`. */
  readonly shareDeps?: ShareOrDownloadDeps;
  /** Clock for the `YYYY-MM-DD-HHMM-` prefix; defaults to `() => new Date()`. */
  readonly now?: () => Date;
  /** Short unique id for `osmdemo-perf-log-<id>.json`. */
  readonly id?: () => string;
}

/** Build the dated perf-log file name (`YYYY-MM-DD-HHMM-osmdemo-perf-log-<id>.json`). */
export function perfLogFileName(now: Date, id: string): string {
  return datedFileName(`osmdemo-perf-log-${id}.json`, now, "prefix");
}

function defaultId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID().slice(0, 8);
  }
  return Math.random().toString(36).slice(2, 10);
}

/**
 * The button, at the pane's top-left under the readout line. `report` is
 * called on each click, so the exported file carries the session up to that
 * moment.
 */
export function mountPerfLogPanel(
  container: HTMLElement,
  report: () => string,
  options: PerfLogPanelOptions = {},
): PerfLogPanel {
  const shareDeps = options.shareDeps ?? {};
  const now = options.now ?? (() => new Date());
  const id = options.id ?? defaultId;
  const willShare = prefersFileShare(JSON_FILE_TYPE, shareDeps);
  const idleLabel = willShare
    ? PERF_LOG_LABELS.share.idle
    : PERF_LOG_LABELS.download.idle;
  const busyLabel = willShare
    ? PERF_LOG_LABELS.share.busy
    : PERF_LOG_LABELS.download.busy;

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
  button.dataset["testid"] = "perf-log-export";
  button.textContent = idleLabel;
  button.style.cssText =
    "font:inherit;color:inherit;background:rgba(0,0,0,0.6);" +
    "border:1px solid rgba(255,255,255,0.4);border-radius:4px;" +
    "padding:4px 8px;min-height:28px;cursor:pointer;";
  panel.appendChild(button);
  container.appendChild(panel);

  let error: HTMLElement | undefined;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  const clearError = (): void => {
    error?.remove();
    error = undefined;
  };

  /** Replaces any earlier error with one alert line saying `message`. */
  const showError = (message: string): void => {
    clearError();
    error = document.createElement("div");
    error.dataset["testid"] = "perf-log-error";
    error.setAttribute("role", "alert");
    error.style.cssText =
      "background:rgba(120,0,0,0.8);padding:2px 6px;border-radius:4px;";
    error.textContent = message;
    panel.append(error);
  };

  const scheduleIdleReset = (): void => {
    if (idleTimer !== undefined) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      idleTimer = undefined;
      button.textContent = idleLabel;
    }, CONFIRM_MS);
  };

  const onClick = (): void => {
    if (button.disabled) return;
    if (idleTimer !== undefined) clearTimeout(idleTimer);
    idleTimer = undefined;

    let text: string;
    try {
      text = report();
    } catch (cause) {
      log.warn("Could not build the perf log:", cause);
      button.textContent = PERF_LOG_LABELS.failed;
      showError(
        `Could not build the perf log: ${cause instanceof Error ? cause.message : String(cause)}`,
      );
      return;
    }

    const filename = perfLogFileName(now(), id());
    const blob = new Blob([text], { type: JSON_FILE_TYPE.mimeType });
    clearError();
    button.disabled = true;
    button.textContent = busyLabel;

    void shareOrDownloadBlob(blob, filename, JSON_FILE_TYPE, shareDeps).then(
      (result) => {
        if (disposed) return;
        button.disabled = false;
        if (result.delivered) {
          button.textContent =
            result.route === "share"
              ? PERF_LOG_LABELS.share.done
              : PERF_LOG_LABELS.download.done;
        } else {
          button.textContent = PERF_LOG_LABELS.notDelivered;
        }
        scheduleIdleReset();
      },
      (cause: unknown) => {
        if (disposed) return;
        button.disabled = false;
        log.warn("Could not export the perf log:", cause);
        button.textContent = PERF_LOG_LABELS.failed;
        showError(
          `Could not export the perf log: ${cause instanceof Error ? cause.message : String(cause)}`,
        );
      },
    );
  };

  button.addEventListener("click", onClick);

  return {
    dispose() {
      disposed = true;
      if (idleTimer !== undefined) clearTimeout(idleTimer);
      idleTimer = undefined;
      button.removeEventListener("click", onClick);
      panel.remove();
    },
  };
}
