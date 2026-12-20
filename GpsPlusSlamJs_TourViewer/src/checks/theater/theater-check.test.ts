// @vitest-environment jsdom
/**
 * Why these tests matter: one person runs this page once, alone, with
 * nobody to ask. A step that fails must say so and can be repeated, a
 * button must never stay dead, and what was measured must reach the file.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CheckHardware, RunUi } from "./check-runs";
import { STEPS, type StepId } from "./check-steps";
import {
  latencyResult,
  micResult,
  swingsResult,
} from "../../test-support/theater-check-results";
import { startTheaterCheck, type TheaterCheckDeps } from "./theater-check";

const PAGE = readFileSync(
  resolve(
    dirname(fileURLToPath(import.meta.url)),
    "../../..",
    "theater-check.html",
  ),
  "utf8",
);

beforeEach(() => {
  // The page's own markup, without its module script.
  document.body.innerHTML = (/<body>([\s\S]*)<script type="module">/.exec(
    PAGE,
  ) ?? ["", ""])[1]!;
});
afterEach(() => {
  document.body.innerHTML = "";
});

const byId = (id: string): HTMLElement => document.getElementById(id)!;
const start = (): HTMLButtonElement => byId("start") as HTMLButtonElement;
const text = (id: string): string => byId(id).textContent ?? "";
const settled = (state: "done" | "error"): Promise<void> =>
  vi.waitFor(() => expect(byId("status").dataset["state"]).toBe(state));
const goTo = (id: StepId): void =>
  byId("steps")
    .querySelectorAll("button")
    [STEPS.findIndex((s) => s.id === id)]!.click();

async function parsed(blob: Blob): Promise<unknown> {
  const reader = new FileReader();
  const read = new Promise((r) => (reader.onload = r));
  reader.readAsText(blob);
  await read;
  return JSON.parse(reader.result as string);
}

function memory() {
  const kept = new Map<string, string>();
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
}

function setUp(
  deps: Partial<TheaterCheckDeps> = {},
  { browserStorage = false } = {},
) {
  const hardware = {
    prepare: vi.fn<CheckHardware["prepare"]>(() =>
      Promise.resolve({ arSupported: true }),
    ),
    runMic: vi.fn<CheckHardware["runMic"]>(() => Promise.resolve(micResult())),
    runSwings: vi.fn<CheckHardware["runSwings"]>(() =>
      Promise.resolve(swingsResult([-60, -60, -60, -60, -60])),
    ),
    runLatency: vi.fn<CheckHardware["runLatency"]>(() =>
      Promise.resolve(latencyResult()),
    ),
    device: () => Promise.resolve({ model: "Phone" }),
  };
  const files: { name: string; blob: Blob }[] = [];
  const share = {
    canShare: () => false,
    download: vi.fn((blob: Blob, name: string) => {
      files.push({ name, blob });
      return Promise.resolve(true);
    }),
  };
  const all = {
    hardware,
    storage: memory(),
    share,
    now: () => new Date(2030, 4, 6, 7, 8),
    ...deps,
  };
  const { storage: _own, ...without } = all;
  startTheaterCheck(document, browserStorage ? without : all);
  return { ...all, hardware, share, files };
}

describe("the voice and motion check page", () => {
  it("goes through every step and writes one file with all of them", async () => {
    const { hardware, files } = setUp();
    for (const step of STEPS) {
      expect(text("title")).toBe(step.title);
      start().click();
      expect(start().disabled).toBe(true);
      await settled("done");
      await vi.waitFor(() => expect(start().disabled).toBe(false));
      byId("question").querySelector("button")?.click();
      byId("next").click();
    }
    expect(
      hardware.runMic.mock.calls.map(([processing]) => processing),
    ).toEqual([true, false]);
    // The clicks are corrected by what the swings measured.
    expect(hardware.runLatency.mock.calls).toEqual([[-60], [-60], [-60]]);
    expect(files).toHaveLength(1);
    expect(files[0]!.name).toBe("2030-05-06-0708-theater-check.json");
    expect(byId("next").hidden).toBe(true);
    expect(text("result")).not.toContain("not done");
  });

  it("puts the answer to a step's question into the file", async () => {
    const { share } = setUp();
    goTo("mic-on");
    expect(byId("question").hidden).toBe(true);
    start().click();
    await settled("done");
    await vi.waitFor(() => expect(start().disabled).toBe(false));
    const quieter = (): HTMLButtonElement =>
      [...byId("question").querySelectorAll("button")].find(
        (b) => b.textContent === "Quieter",
      )!;
    quieter().click();
    expect(quieter().getAttribute("aria-pressed")).toBe("true");
    goTo("file");
    start().click();
    await settled("done");
    expect(await parsed(share.download.mock.calls[0]![0])).toMatchObject({
      device: { model: "Phone" },
      runs: [{ step: "mic-on", answer: "Quieter" }],
    });
  });

  // Why this test matters: the delay of clicks that came out of the phone is
  // not the earphones', and the answer is the only sign of it.
  it("takes the answer about the earphones into the result", async () => {
    setUp();
    goTo("bluetooth");
    start().click();
    await settled("done");
    await vi.waitFor(() => expect(start().disabled).toBe(false));
    const answer = (words: string): void =>
      [...byId("question").querySelectorAll("button")]
        .find((b) => b.textContent === words)!
        .click();
    answer("From the phone");
    expect(text("result")).toContain("does not belong to the earphones");
    answer("In the earphones");
    expect(text("result")).not.toContain("does not belong to the earphones");
  });

  // Why this test matters: some browser errors carry a name and no words, and
  // "It did not work:" alone helps nobody.
  it("names an error that has no words", async () => {
    const { hardware } = setUp();
    const silent = new Error("");
    silent.name = "InvalidStateError";
    hardware.runSwings.mockRejectedValueOnce(silent);
    goTo("swings");
    start().click();
    await settled("error");
    expect(text("status")).toContain("InvalidStateError");
  });

  it("says why a step failed, and lets it be repeated", async () => {
    const { hardware } = setUp();
    const denied = new Error("x");
    denied.name = "NotAllowedError";
    hardware.runSwings.mockRejectedValueOnce(denied);
    goTo("swings");
    start().click();
    await settled("error");
    expect(byId("status").getAttribute("role")).toBe("alert");
    expect(text("status")).toContain("did not allow");
    expect(byId("ar-overlay").hidden).toBe(true);
    await vi.waitFor(() => expect(start().disabled).toBe(false));
    expect(text("steps")).not.toContain("✓");
    start().click();
    await settled("done");
    expect(text("steps")).toContain("✓");
  });

  it("stops at the first step on a phone without AR", async () => {
    const { hardware } = setUp();
    hardware.prepare.mockResolvedValueOnce({ arSupported: false });
    start().click();
    await settled("error");
    expect(text("status")).toContain("cannot start AR");
  });

  it("shows what to do in AR, and Stop ends the run", async () => {
    const { hardware } = setUp();
    let ui!: RunUi;
    hardware.runMic.mockImplementationOnce((_processing, given) => {
      ui = given;
      return new Promise((done) =>
        given.signal.addEventListener("abort", () => done(micResult())),
      );
    });
    goTo("mic-on");
    start().click();
    expect(byId("ar-overlay").hidden).toBe(false);
    ui.onTick(null);
    expect(text("ar-prompt")).toContain("floor");
    ui.onTick({
      index: 0,
      leftMs: 2100,
      segment: {
        id: "a",
        kind: "walk",
        characters: 0,
        seconds: 5,
        title: "Walk around slowly.",
      },
    });
    expect(text("ar-prompt")).toBe("Walk around slowly.");
    expect(text("ar-countdown")).toBe("3");
    byId("ar-stop").click();
    await settled("done");
    expect(byId("ar-overlay").hidden).toBe(true);
  });

  // Why this test matters: who uses a keyboard or a screen reader would be
  // thrown back to the top of the page after every press.
  it("keeps the place of the person after a press", () => {
    setUp();
    const chip = byId("steps").querySelectorAll("button")[2]!;
    chip.focus();
    chip.click();
    const now = document.activeElement!;
    expect(now.textContent).toBe("3");
    expect(now.getAttribute("aria-current")).toBe("step");
  });

  it("goes on at the first open step after a reload", async () => {
    const { storage } = setUp();
    goTo("mic-on");
    start().click();
    await settled("done");
    setUp({ storage });
    expect(text("title")).toBe(STEPS[2]!.title);
    goTo("mic-on");
    expect(text("result")).toContain("the microphone heard you");
  });

  it("lists a run that ended early as one to repeat", async () => {
    const { hardware } = setUp();
    const whole = micResult();
    hardware.runMic.mockResolvedValueOnce({
      ...whole,
      ar: { ...whole.ar, complete: false },
    });
    goTo("mic-on");
    start().click();
    await settled("done");
    await vi.waitFor(() => expect(start().disabled).toBe(false));
    expect(text("steps")).not.toContain("✓");
    goTo("file");
    expect(text("result")).toContain("Voice and moves: not complete");
  });

  it("warns when the phone keeps nothing", async () => {
    setUp({
      storage: {
        getItem: () => null,
        setItem() {
          throw new Error("full");
        },
      },
    });
    goTo("speaker");
    start().click();
    await settled("done");
    expect(text("status")).toContain("Do not close this page");
  });

  // Why this test matters: a browser set to block site data throws on the
  // mere look at its storage, and the page would stay empty.
  it("starts and warns where the browser forbids its storage", async () => {
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    try {
      setUp({}, { browserStorage: true });
    } finally {
      vi.restoreAllMocks();
    }
    goTo("speaker");
    start().click();
    await settled("done");
    expect(text("status")).toContain("Do not close this page");
  });

  // Why this test matters: a check mark says "leave it", so a step whose own
  // words ask for another try must not carry one.
  it("marks no step done that could not be judged", async () => {
    const { hardware } = setUp();
    hardware.runSwings.mockResolvedValueOnce(swingsResult([1, 1, 1, 1, 900]));
    goTo("swings");
    start().click();
    await settled("done");
    await vi.waitFor(() => expect(start().disabled).toBe(false));
    expect(text("steps")).not.toContain("✓");
    expect(text("status")).toContain("please repeat this step");
    goTo("file");
    expect(text("result")).toContain("Six swings: not complete, please repeat");
  });

  it("lets a person send a file that holds only what failed", async () => {
    const { hardware, share } = setUp();
    const denied = new Error("denied");
    denied.name = "NotAllowedError";
    hardware.runMic.mockRejectedValueOnce(denied);
    hardware.prepare.mockResolvedValueOnce({ arSupported: false });
    goTo("file");
    expect(start().disabled).toBe(true);
    for (const step of ["prepare", "mic-on"] as const) {
      goTo(step);
      start().click();
      await settled("error");
      await vi.waitFor(() => expect(start().disabled).toBe(false));
    }
    goTo("file");
    start().click();
    await settled("done");
    const at = new Date(2030, 4, 6, 7, 8).toISOString();
    expect(await parsed(share.download.mock.calls[0]![0])).toMatchObject({
      runs: [],
      failures: [
        { step: "prepare", at, name: "Error" },
        { step: "mic-on", at, name: "NotAllowedError" },
      ],
    });
  });

  it("says when no file left the page, and offers none without results", async () => {
    const { share } = setUp();
    goTo("file");
    expect(start().disabled).toBe(true);
    goTo("speaker");
    start().click();
    await settled("done");
    await vi.waitFor(() => expect(start().disabled).toBe(false));
    share.download.mockResolvedValueOnce(false);
    goTo("file");
    start().click();
    await settled("error");
    expect(text("status")).toContain("No file left the page");
  });
});
