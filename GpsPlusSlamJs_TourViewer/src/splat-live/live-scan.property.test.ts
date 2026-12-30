// @vitest-environment jsdom
/**
 * Why this test matters: a person scans, lets the phone die, saves a part,
 * saves all, opens the page again. In no order of all that may the copy of a
 * scan go without a reason they gave, may an unsaved splat go without a tap
 * that says so, or may a scan start by itself when it should not. What the
 * recorder has not saved yet must never be touched.
 */
import { Blob as NodeBlob, File as NodeFile } from "node:buffer";

import fc from "fast-check";
import type { MockOPFSDirectoryHandle } from "gps-plus-slam-app-framework/test-utils/browser-mocks";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { keptBed } from "../test-support/kept-run-bed.js";
import { idle, LIVE_DIR } from "../test-support/live-run-bed.js";
import {
  fileShelf,
  handOver,
  recordingOf,
  SCANS,
  type ScanPage,
  scanVisit,
} from "../test-support/scan-visit-bed.js";

beforeEach(() => {
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal("Blob", NodeBlob);
  vi.stubGlobal("File", NodeFile);
  vi.stubGlobal("matchMedia", () =>
    Object.assign(new EventTarget(), { matches: false }),
  );
});
afterEach(() => void vi.unstubAllGlobals());

const BUTTONS = ["use", "drop", "instead", "main", "second", "now"] as const;
type Button = (typeof BUTTONS)[number];
type Event =
  /** A scan is recorded; the recorder dies at a step of the hand-over. */
  | { readonly does: "scan"; readonly long: boolean; readonly dieAt: number }
  /** The page is opened, by "Continue" of the newest scan or without. */
  | { readonly does: "visit"; readonly asks: boolean; readonly blind: boolean }
  /** One of the buttons that are there. */
  | { readonly does: "tap"; readonly nth: number }
  | { readonly does: "splat" | "end" | "file" | "back" | "disk" | "spoil" }
  /** The page dies so many steps of the storage from now. */
  | { readonly does: "die"; readonly after: number }
  /** One step of the storage from now fails. */
  | { readonly does: "fail"; readonly after: number };

const steps = fc.nat({ max: 12 });
const event: fc.Arbitrary<Event> = fc.oneof(
  {
    weight: 2,
    arbitrary: fc.record({
      ...{ does: fc.constant("scan" as const), long: fc.boolean() },
      dieAt: fc.oneof({ weight: 4, arbitrary: fc.constant(Infinity) }, steps),
    }),
  },
  {
    weight: 4,
    arbitrary: fc.record({
      ...{ does: fc.constant("visit" as const), asks: fc.boolean() },
      blind: fc.integer({ min: 0, max: 5 }).map((n) => n === 0),
    }),
  },
  {
    weight: 10,
    arbitrary: fc.record({ does: fc.constant("tap" as const), nth: fc.nat(9) }),
  },
  {
    weight: 6,
    arbitrary: fc
      .constantFrom(
        "splat" as const,
        "end",
        "end",
        "file",
        "back",
        "disk",
        "spoil",
      )
      .map((does) => ({ does })),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      does: fc.constantFrom("die" as const, "fail" as const),
      after: steps,
    }),
  },
);

const scan = { does: "scan", long: false, dieAt: Infinity } as const;
const visit = { does: "visit", asks: true, blind: false } as const;
/** What came before: nothing, a run that stopped or is over with another scan
 *  waiting, and a long walk with a part of it finished. */
const before = fc.constantFrom<readonly Event[]>(
  [],
  [scan, visit, { does: "splat" }, scan, visit],
  [scan, visit, { does: "end" }, scan, visit],
  [scan, visit, { does: "splat" }, { ...visit, blind: true }],
  // A splat that cannot be shown, and the copy of the next scan is damaged.
  [
    ...[scan, visit, { does: "splat" } as const, scan],
    ...[{ does: "spoil" } as const, { ...visit, blind: true }],
    ...[{ does: "tap", nth: 0 } as const, { does: "end" } as const],
  ],
  // The first splat of a long walk alone, saved.
  [
    ...[{ ...scan, long: true }, visit, { does: "tap", nth: 1 } as const],
    ...[{ does: "splat" } as const, { does: "end" } as const],
    { does: "tap", nth: 0 },
  ],
  // Saved into a file that could not be written; then the next scan's way is
  // taken, whichever the page has.
  [
    ...[scan, visit, { does: "splat" } as const, { does: "end" } as const],
    { does: "disk" },
    ...[scan, { does: "back" } as const, { does: "tap", nth: 0 } as const],
    ...[{ does: "tap", nth: 0 } as const, { does: "splat" } as const],
  ],
  [
    ...[{ ...scan, long: true }, visit, { does: "tap", nth: 0 } as const],
    { does: "end" },
  ],
);

/** What the recorder has and never saved. */
const UNSAVED = '{"version":1,"entries":[{"sessionName":"only here"}]}';

async function play(events: readonly Event[]): Promise<void> {
  const bed = keptBed(LIVE_DIR);
  const recorder = (await bed.root.getDirectoryHandle("gps-plus-slam", {
    create: true,
  })) as unknown as MockOPFSDirectoryHandle;
  recorder.setStoredContent("pending-exports.json", UNSAVED);

  /** The person's own files of the scans, which the browser remembers. */
  const files = fileShelf();
  let page: ScanPage | null = null;
  let scans = 0;
  let step = 0;
  /** Scans whose copy the person let go, or whose splat is whole in a file. */
  const mayGo = new Set<string>();
  /** The runs that a tap let go, or a whole save. */
  const runMayGo = new Set<string>();
  /** The scans that started by themselves. */
  const started = new Set<string>();

  const folder = async (): Promise<MockOPFSDirectoryHandle> => {
    const drafts = await bed.root.getDirectoryHandle("drafts", {
      create: true,
    });
    return (await drafts.getDirectoryHandle(SCANS, {
      create: true,
    })) as unknown as MockOPFSDirectoryHandle;
  };
  /** The ids of the copies. An empty record was never written, so it is none. */
  const copies = async (): Promise<string[]> => {
    const dir = await folder();
    return (await bed.keys(SCANS))
      .filter((k) => k.endsWith(".json"))
      .filter((k) => Boolean(dir.getStoredContentAsString(`${k}.blob`)))
      .map((k) => k.replace(".json", ""));
  };
  const runNow = async (): Promise<string | null> => {
    const text = await bed.text("record");
    if (text === undefined || text === "") return null;
    return (JSON.parse(text) as { run: string }).run;
  };
  const leave = async (): Promise<void> => {
    await page?.dies();
    page = null;
  };

  /** A run is let go by its whole save, by a tap that says so, or by a file
   *  that is chosen where the page says what it does. */
  async function tapped(p: ScanPage, on: Button): Promise<void> {
    const label = p.ref(on).textContent;
    const { phase, scan, goal, finished, leftOut, ...of } = p.live();
    const run = await runNow();
    // One whose file could not be written may be in none.
    const saves = on === "main" && /^Save/.test(label) && !p.disk.full;
    const whole =
      saves &&
      (phase === "ended" ||
        (phase === "failed" &&
          (goal === 1 || finished.length + leftOut.length === goal)));
    if (run !== null && (whole || /old one|this splat go/.test(label)))
      runMayGo.add(run);
    // The scan goes only with a splat of each piece the walk has.
    const last = of.kept !== null && !finished.includes(of.piece) ? 1 : 0;
    if (whole && scan !== null && finished.length + last >= of.pieces)
      mayGo.add(scan);
    const { id } = p.waiting();
    if (on === "drop" && id !== null) mayGo.add(id);
    await p.tap(on);
  }

  for (const e of events) {
    const before = { copies: await copies(), run: await runNow() };
    switch (e.does) {
      case "scan": {
        const id = `s${String(++scans)}`;
        const tab = bed.tab();
        if (e.dieAt !== Infinity) tab.dieAt = e.dieAt;
        await handOver(bed, id, {
          ...{ tab, at: 1000 * scans, frames: e.long ? 48 : 6 },
        });
        tab.die();
        files.put(id, await recordingOf(e.long ? 48 : 6));
        // A newer copy that is complete lets the older ones go.
        if ((await copies()).includes(id))
          for (let n = 1; n < scans; n++) mayGo.add(`s${String(n)}`);
        break;
      }
      case "visit": {
        await leave();
        const newest = `s${String(scans)}`;
        const text = await bed.text("record");
        const had = text !== undefined && text !== "";
        const p = scanVisit(bed, {
          ...{ files, blind: e.blind },
          search: e.asks ? `?scan=${newest}` : "",
        });
        page = p;
        await p.settle();
        // Nothing was tapped: it started by itself.
        if (vi.mocked(p.v.read).mock.calls.length > 0) {
          expect(e.asks).toBe(true);
          expect(had).toBe(false);
          expect(p.live().scan ?? newest).toBe(newest);
          expect([...started]).not.toContain(newest);
          started.add(newest);
        }
        break;
      }
      case "tap":
        if (page !== null) {
          const there = BUTTONS.filter(page.shows);
          const on = there[e.nth % there.length];
          if (on !== undefined) await tapped(page, on);
        }
        break;
      case "splat":
        if (page?.v.opens().length && page.v.workers.now > 0) {
          const { phase, step: at } = page.live();
          if (["preparing", "training"].includes(phase))
            await page.v.splat(at + 500);
        }
        break;
      case "end":
        if (
          page !== null &&
          page.v.workers.now > 0 &&
          ["preparing", "training"].includes(page.live().phase)
        )
          await page.v.end(8000, `splat ${String(++step)}`);
        break;
      case "file":
        if (page !== null) {
          // The page offers another file beside the splat, or says that one
          // takes its place.
          const offers =
            page.shows("other") || page.text().includes("takes its place");
          if (before.run !== null && offers) runMayGo.add(before.run);
          await page.opening.choose(await recordingOf());
          await page.settle();
        }
        break;
      case "back":
        await page?.scan.lookAgain();
        break;
      // The browser's copy of the newest scan is damaged.
      case "spoil": {
        const newest = `s${String(scans)}`;
        if (before.copies.includes(newest))
          (await folder()).setStoredContent(`${newest}.zip.blob`, "half of it");
        break;
      }
      // The place the person saves to fills up, or has room again.
      case "disk":
        if (page !== null) page.disk.full = !page.disk.full;
        break;
      case "die":
        if (page !== null) page.v.tab.dieAt = page.v.tab.steps.length + e.after;
        break;
      case "fail":
        if (page !== null)
          page.v.tab.failAt = page.v.tab.steps.length + e.after;
    }
    await idle();
    const now = { copies: await copies(), run: await runNow() };
    for (const key of before.copies)
      if (!now.copies.includes(key)) expect([...mayGo]).toContain(key);
    if (before.run !== null && now.run !== before.run)
      expect([...runMayGo]).toContain(before.run);
    expect(recorder.getStoredContentAsString("pending-exports.json")).toBe(
      UNSAVED,
    );
  }
  await leave();
}

it("lets nothing go that nobody let go, in any order", async () => {
  await fc.assert(
    fc.asyncProperty(
      before,
      fc.array(event, { minLength: 3, maxLength: 14 }),
      async (first, then) => {
        await expect(play([...first, ...then])).resolves.toBeUndefined();
      },
    ),
    { numRuns: 60 },
  );
}, 60_000);
