// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ShareOrDownloadDeps } from "gps-plus-slam-app-framework/storage";

import {
  mountPerfLogPanel,
  PERF_LOG_LABELS,
  perfLogFileName,
  type PerfLogPanelOptions,
} from "./perf-log-panel.js";

/**
 * The `?perf=1` perf-log file button: shares on a coarse-pointer device with
 * file sharing, downloads otherwise, names the file with the local date first,
 * and follows the async-UI rule across busy, done, not-delivered, and failed
 * outcomes.
 */

const flush = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};

const FIXED_CLOCK = () => new Date(2026, 11, 8, 7, 31, 45);
const FIXED_ID = () => "a1b2c3d4";
const EXPECTED_FILE = "2026-12-08-0731-osmdemo-perf-log-a1b2c3d4.json";

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

function mount(
  options: PerfLogPanelOptions = {},
  report: () => string = () => "THE REPORT",
) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const panel = mountPerfLogPanel(container, report, {
    now: FIXED_CLOCK,
    id: FIXED_ID,
    ...options,
  });
  const button = container.querySelector<HTMLButtonElement>(
    '[data-testid="perf-log-export"]',
  );
  if (button === null) throw new Error("no button");
  return { container, panel, button };
}

describe("perfLogFileName", () => {
  // Why: phone and desktop exports sort chronologically when the local date
  // and minute lead the file name (`YYYY-MM-DD-HHMM-osmdemo-perf-log-<id>.json`).
  it("prefixes the local date and minute before osmdemo-perf-log-<id>.json", () => {
    expect(perfLogFileName(FIXED_CLOCK(), "a1b2c3d4")).toBe(EXPECTED_FILE);
  });
});

describe("mountPerfLogPanel", () => {
  // Why: the button label must match what happens on tap - "Share perf log"
  // only on a coarse-pointer device with file sharing, "Download perf log"
  // everywhere else (including desktop browsers that implement Web Share).
  it("labels the button Share on coarse-pointer devices with file sharing, else Download", () => {
    const shareCapable: ShareOrDownloadDeps = {
      coarsePointer: () => true,
      canShare: () => true,
      share: () => Promise.resolve(),
    };
    const desktopWithShare: ShareOrDownloadDeps = {
      coarsePointer: () => false,
      canShare: () => true,
      share: () => Promise.resolve(),
    };
    const phoneWithoutShare: ShareOrDownloadDeps = {
      coarsePointer: () => true,
      canShare: () => false,
      share: () => Promise.resolve(),
    };

    expect(mount({ shareDeps: shareCapable }).button.textContent).toBe(
      PERF_LOG_LABELS.share.idle,
    );
    expect(mount({ shareDeps: desktopWithShare }).button.textContent).toBe(
      PERF_LOG_LABELS.download.idle,
    );
    expect(mount({ shareDeps: phoneWithoutShare }).button.textContent).toBe(
      PERF_LOG_LABELS.download.idle,
    );
  });

  // Why: the async-UI rule requires busy (disabled) while the export runs,
  // then a clear confirmation that resets to idle, with the dated file name
  // and report text delivered to the download handler.
  it("downloads the report with busy, done, and idle states", async () => {
    vi.useFakeTimers();
    let resolveDownload!: (delivered: boolean) => void;
    const seen: { filename: string; type: string; text: string }[] = [];
    const { button, container } = mount({
      shareDeps: {
        coarsePointer: () => false,
        canShare: () => false,
        download: async (blob, filename, fileType) => {
          seen.push({
            filename,
            type: fileType.mimeType,
            text: await blob.text(),
          });
          return new Promise<boolean>((resolve) => {
            resolveDownload = resolve;
          });
        },
      },
    });

    expect(button.textContent).toBe(PERF_LOG_LABELS.download.idle);
    button.click();
    expect(button.textContent).toBe(PERF_LOG_LABELS.download.busy);
    expect(button.disabled).toBe(true);

    await flush();
    resolveDownload(true);
    await flush();

    expect(seen).toEqual([
      {
        filename: EXPECTED_FILE,
        type: "application/json",
        text: "THE REPORT",
      },
    ]);
    expect(button.textContent).toBe(PERF_LOG_LABELS.download.done);
    expect(button.disabled).toBe(false);
    expect(
      container.querySelector('[data-testid="perf-log-error"]'),
    ).toBeNull();

    vi.advanceTimersByTime(3000);
    expect(button.textContent).toBe(PERF_LOG_LABELS.download.idle);
  });

  // Why: on a phone, the share route passes a File with the dated name and
  // JSON MIME type to navigator.share and shows the share busy/done labels.
  it("shares the report as a File on a coarse-pointer device", async () => {
    vi.useFakeTimers();
    let sharedFiles: File[] = [];
    const { button } = mount({
      shareDeps: {
        coarsePointer: () => true,
        canShare: () => true,
        share: ({ files }) => {
          sharedFiles = files;
          return Promise.resolve();
        },
      },
    });

    expect(button.textContent).toBe(PERF_LOG_LABELS.share.idle);
    button.click();
    expect(button.textContent).toBe(PERF_LOG_LABELS.share.busy);
    expect(button.disabled).toBe(true);

    await flush();
    expect(sharedFiles).toHaveLength(1);
    expect(sharedFiles[0]?.name).toBe(EXPECTED_FILE);
    expect(sharedFiles[0]?.type).toBe("application/json");
    expect(await sharedFiles[0]?.text()).toBe("THE REPORT");
    expect(button.textContent).toBe(PERF_LOG_LABELS.share.done);
    expect(button.disabled).toBe(false);

    vi.advanceTimersByTime(3000);
    expect(button.textContent).toBe(PERF_LOG_LABELS.share.idle);
  });

  // Why: Web Share rejects with AbortError when the user dismisses the sheet;
  // shareOrDownloadBlob reports delivered: false, which is "not delivered",
  // never a failure alert.
  it("shows not delivered without an error alert when the share sheet is dismissed", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { button, container } = mount({
      shareDeps: {
        coarsePointer: () => true,
        canShare: () => true,
        share: () =>
          Promise.reject(new DOMException("dismissed", "AbortError")),
      },
    });

    button.click();
    await flush();

    expect(button.textContent).toBe(PERF_LOG_LABELS.notDelivered);
    expect(button.disabled).toBe(false);
    expect(
      container.querySelector('[data-testid="perf-log-error"]'),
    ).toBeNull();
    expect(warn).not.toHaveBeenCalled();

    vi.advanceTimersByTime(3000);
    expect(button.textContent).toBe(PERF_LOG_LABELS.share.idle);
    warn.mockRestore();
  });

  // Why: a real download failure must re-enable the button, show the failed
  // label, and announce the error in a role="alert" element.
  it("shows the failed state and alert when the download throws", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { button, container } = mount({
      shareDeps: {
        coarsePointer: () => false,
        canShare: () => false,
        download: () => Promise.reject(new Error("disk full")),
      },
    });

    button.click();
    await flush();

    expect(button.textContent).toBe(PERF_LOG_LABELS.failed);
    expect(button.disabled).toBe(false);
    const error = container.querySelector('[data-testid="perf-log-error"]');
    expect(error?.getAttribute("role")).toBe("alert");
    expect(error?.textContent).toContain("disk full");
    warn.mockRestore();
  });

  // Why: a report builder that throws must show the failed state and alert
  // without attempting to export.
  it("shows the failed state and alert when report() throws", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const download = vi.fn(() => Promise.resolve(true));
    const { button, container } = mount(
      {
        shareDeps: {
          coarsePointer: () => false,
          canShare: () => false,
          download,
        },
      },
      () => {
        throw new Error("no timeline");
      },
    );

    button.click();

    expect(download).not.toHaveBeenCalled();
    expect(button.textContent).toBe(PERF_LOG_LABELS.failed);
    expect(button.disabled).toBe(false);
    const error = container.querySelector('[data-testid="perf-log-error"]');
    expect(error?.getAttribute("role")).toBe("alert");
    expect(error?.textContent).toContain("no timeline");
    warn.mockRestore();
  });

  // Why: a later successful export must clear an earlier error alert.
  it("clears an earlier error alert on a later success", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let fail = true;
    const { button, container } = mount({
      shareDeps: {
        coarsePointer: () => false,
        canShare: () => false,
        download: () =>
          fail ? Promise.reject(new Error("disk full")) : Promise.resolve(true),
      },
    });

    button.click();
    await flush();
    expect(
      container.querySelector('[data-testid="perf-log-error"]'),
    ).not.toBeNull();

    fail = false;
    button.click();
    await flush();
    expect(
      container.querySelector('[data-testid="perf-log-error"]'),
    ).toBeNull();
    expect(button.textContent).toBe(PERF_LOG_LABELS.download.done);
    warn.mockRestore();
  });

  // Why: the 3D pane picks on pointer events; a tap on the button must not
  // also select a building under it.
  it("keeps its pointer events from the pane under it", () => {
    const { container, button } = mount({
      shareDeps: {
        coarsePointer: () => false,
        canShare: () => false,
        download: () => Promise.resolve(true),
      },
    });
    const onPane = vi.fn();
    container.addEventListener("pointerdown", onPane);
    container.addEventListener("pointerup", onPane);
    button.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    button.dispatchEvent(new Event("pointerup", { bubbles: true }));
    expect(onPane).not.toHaveBeenCalled();
  });

  // Why: disposing the view must remove the panel and cancel any pending
  // confirmation timer so nothing fires against detached DOM.
  it("removes itself and clears its confirmation timer on dispose", async () => {
    vi.useFakeTimers();
    const { container, button, panel } = mount({
      shareDeps: {
        coarsePointer: () => false,
        canShare: () => false,
        download: () => Promise.resolve(true),
      },
    });
    button.click();
    await flush();
    panel.dispose();
    expect(container.children).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
