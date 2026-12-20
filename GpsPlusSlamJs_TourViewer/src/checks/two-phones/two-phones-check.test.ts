// @vitest-environment jsdom
/**
 * Why these tests matter: the person goes through this page alone, once,
 * outdoors. Each step must show what to do next, a button must never stay
 * dead, and what was measured must reach the file.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { phoneAir } from "../../test-support/phone-air";
import { pageMemory, roundOf } from "../../test-support/two-phones-results";
import { saveResults } from "./check-results";
import {
  startTwoPhonesCheck,
  type TwoPhonesCheckDeps,
} from "./two-phones-check";

const PAGE = readFileSync(
  resolve(
    dirname(fileURLToPath(import.meta.url)),
    "../../..",
    "two-phones-check.html",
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
const text = (id: string): string => byId(id).textContent ?? "";
const press = (words: string): void => {
  const button = [...document.querySelectorAll("button")].find(
    (b) => b.textContent === words && b.closest("[hidden]") === null,
  );
  if (button === undefined) throw new Error(`No button "${words}"`);
  expect(button.disabled).toBe(false);
  button.click();
};
const says = (id: string, words: string): Promise<void> =>
  vi.waitFor(() => expect(text(id)).toContain(words));
const goTo = (step: number): void =>
  byId("steps").querySelectorAll("button")[step - 1]!.click();

function setUp(deps: Partial<TwoPhonesCheckDeps> = {}) {
  const air = phoneAir();
  const storage = pageMemory();
  const files: string[] = [];
  const share = {
    canShare: () => false,
    download: vi.fn((_: Blob, name: string) => {
      files.push(name);
      return Promise.resolve(true);
    }),
  };
  const open = (): void =>
    startTwoPhonesCheck(document, {
      storage,
      share: share as unknown as NonNullable<TwoPhonesCheckDeps["share"]>,
      device: () => Promise.resolve({ model: "Phone" }),
      ...deps,
      phone: {
        camera: { start: () => Promise.resolve(true), stop: vi.fn() },
        scan: () => Promise.resolve(),
        keepOffline: () => Promise.resolve(),
        createLink: air.createLink,
        ...deps.phone,
      },
    });
  open();
  return { air, files, share, open };
}

async function showingCode(): Promise<void> {
  goTo(2);
  press("I show first");
  press("This phone's hotspot");
  press("Next step");
  press("Show my code");
  await vi.waitFor(() => expect(byId("code").hidden).toBe(false));
}

describe("the two phones check", () => {
  it("goes on with step 2 after Chrome was stopped", async () => {
    const { open } = setUp();
    expect(text("progress")).toContain("Step 1 of 6");
    press("Get ready");
    await says("status", "opens without internet");
    document.body.innerHTML = /<body>([\s\S]*)<script type="module">/.exec(
      PAGE,
    )![1]!;
    open();
    expect(text("progress")).toContain("Step 2 of 6");
  });

  it("asks for the choices of step 2 before it connects", () => {
    setUp();
    goTo(3);
    expect(text("todo")).toContain("First choose in step 2");
    expect((byId("start") as HTMLButtonElement).disabled).toBe(true);
  });

  // Why this test matters: who uses a keyboard or a screen reader would be
  // thrown back to the top of the page after every choice.
  it("keeps the place of the person after a choice", () => {
    setUp();
    goTo(2);
    const button = [...byId("setup").querySelectorAll("button")].find(
      (b) => b.textContent === "I scan first",
    )!;
    button.focus();
    button.click();
    const now = document.activeElement!;
    expect(now.textContent).toBe("I scan first");
    expect(now.getAttribute("aria-pressed")).toBe("true");
  });

  // Why this test matters: it walks the page from the code to a count, and a
  // link that fails during the count must read as lost, not as Stop.
  it("shows the code as a picture and as text, and opens the link", async () => {
    const { air } = setUp();
    await showingCode();
    await vi.waitFor(() =>
      expect((byId("code") as HTMLImageElement).src).toContain("svg"),
    );
    expect((byId("code-text") as HTMLTextAreaElement).value).toBe("OFFER");
    press("Scan the other phone's code");
    expect(byId("camera").hidden).toBe(false);
    const paste = byId("paste") as HTMLTextAreaElement;
    paste.value = "MENU";
    press("Use this code");
    await says("status", "not a code of this page");
    expect(byId("status").getAttribute("role")).toBe("alert");
    paste.value = "ANSWER";
    press("Use this code");
    await says("status", "The link is open.");
    expect(paste.value).toBe("");
    press("The link is open");
    goTo(4);
    press("Count for 30 seconds");
    expect(byId("stop").hidden).toBe(false);
    expect((byId("next") as HTMLButtonElement).disabled).toBe(true);
    air.all("failed");
    await vi.waitFor(
      () => expect(text("status")).toContain("The link was lost."),
      {
        timeout: 5000,
      },
    );
    expect(byId("stop").hidden).toBe(true);
    expect(text("result")).toContain("is gone now");
  });

  // Why this test matters: the browser may ask the person before it copies.
  // Its late answer must not take Stop away from a count that runs.
  it("leaves a running count alone when the copy ends late", async () => {
    let copied = (): void => undefined;
    const writeText = (): Promise<void> =>
      new Promise((resolve) => (copied = resolve));
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    setUp();
    await showingCode();
    press("Scan the other phone's code");
    (byId("paste") as HTMLTextAreaElement).value = "ANSWER";
    byId("copy").click();
    press("Use this code");
    await says("status", "The link is open.");
    goTo(4);
    press("Count for 30 seconds");
    copied();
    await Promise.resolve();
    await Promise.resolve();
    expect(byId("stop").hidden).toBe(false);
    expect(text("status")).toContain("Counting");
    byId("stop").click();
    vi.unstubAllGlobals();
  });

  // Why this test matters: a tick says "you need not do this again". A count
  // that was stopped and a screen that was hidden for a second are not done.
  it("ticks the count and the lock only when they measured something", () => {
    const storage = pageMemory();
    const numbers = {
      sent: 5,
      answered: 5,
      lost: 0,
      lostPercent: 0,
      roundTripMs: null,
      longestSilenceMs: 200,
      received: 5,
      missed: 0,
    };
    const at = "2026-12-19T12:00:00.000Z";
    const ticksWith = (endedEarly: boolean, hiddenMs: number): string[] => {
      const round = {
        ...roundOf({ opened: true }),
        counts: [
          {
            at,
            plannedMs: 30_000,
            startedHere: true,
            hidden: false,
            endedEarly,
            numbers,
          },
        ],
        locks: [
          {
            at,
            plannedMs: 10_000,
            hiddenMs,
            backAfterMs: 5,
            stateAfter: "open" as const,
          },
        ],
      };
      saveResults(storage, { preparations: [], rounds: [round], failures: [] });
      setUp({ storage });
      return [...byId("steps").querySelectorAll("button")]
        .slice(3, 5)
        .map((chip) => chip.textContent ?? "");
    };
    expect(ticksWith(true, 1000)).toEqual(["4", "5"]);
    expect(ticksWith(false, 9000)).toEqual(["4 \u2713", "5 \u2713"]);
  });

  it("says what to try when the link does not open", async () => {
    const { air } = setUp();
    await showingCode();
    air.all("failed");
    expect(text("result")).toContain("The link did not open.");
    expect(text("result")).toContain("Nearby devices");
    expect(text("result")).toContain("This phone's addresses: 192.168.43.1");
    expect(byId("probe").hidden).toBe(false);
    press("Start over");
    await vi.waitFor(() => expect(byId("code").hidden).toBe(false));
  });

  it("saves one file, and says so when that fails", async () => {
    const { files, share } = setUp();
    goTo(6);
    expect((byId("start") as HTMLButtonElement).disabled).toBe(true);
    goTo(1);
    press("Get ready");
    await says("status", "opens without internet");
    goTo(6);
    press("Save the results file");
    await says("status", "downloads");
    expect(files[0]).toMatch(/two-phones-check\.json$/);
    share.download.mockRejectedValueOnce(new Error("Disk full."));
    press("Save the results file");
    await says("status", "Disk full.");
    expect((byId("start") as HTMLButtonElement).disabled).toBe(false);
  });
});
