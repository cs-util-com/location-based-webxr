// @vitest-environment jsdom
/**
 * Why these tests matter: the page may delete a copy of a recording and start
 * a quarter of an hour's work without being asked. Each case goes through the
 * real page, run, keeper and storage.
 */
import { Blob as NodeBlob, File as NodeFile } from "node:buffer";

import { SPLAT_SCAN_SCENARIO } from "gps-plus-slam-app-framework/storage/unfinished-scans";
import { takeScan } from "gps-plus-slam-app-framework/storage/scan-handover";
import type { MockOPFSDirectoryHandle } from "gps-plus-slam-app-framework/test-utils/browser-mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { keptBed } from "../test-support/kept-run-bed.js";
import { idle, LIVE_DIR } from "../test-support/live-run-bed.js";
import {
  fileShelf,
  handOver,
  recordingOf,
  SCANS,
  type ScanPage,
  scanVisit,
  type ScanVisit,
} from "../test-support/scan-visit-bed.js";

const pages: ScanPage[] = [];
beforeEach(() => {
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.stubGlobal("Blob", NodeBlob);
  vi.stubGlobal("File", NodeFile);
  vi.stubGlobal("matchMedia", () =>
    Object.assign(new EventTarget(), { matches: false }),
  );
});
afterEach(() => {
  for (const p of pages.splice(0)) p.leaves();
  vi.unstubAllGlobals();
});

type Bed = ReturnType<typeof keptBed>;
async function open(bed: Bed, over: ScanVisit = {}): Promise<ScanPage> {
  const p = scanVisit(bed, over);
  pages.push(p);
  await p.settle();
  return p;
}
const ASKS = { search: "?scan=one&positions=recorded" };
const copies = (bed: Bed) => bed.keys(SCANS);
const BOTH = ["one.json", "one.zip"];

/** A browser in which a run of `scan`, or of a chosen file, was left. */
async function withRun(scan?: string): Promise<Bed> {
  const bed = keptBed(LIVE_DIR);
  const p = await open(bed);
  await p.v.open("walk.zip", 6, scan);
  await p.v.splat(500);
  await p.v.splat(3000);
  p.v.run.hidden();
  await p.dies();
  return bed;
}

describe("a scan the address asks for", () => {
  it("starts by itself, once, and leaves the address as the training begins", async () => {
    const bed = keptBed(LIVE_DIR);
    await handOver(bed, "one");
    const p = await open(bed, ASKS);
    expect(p.live()).toMatchObject({ phase: "preparing", scan: "one" });
    expect(p.v.read).toHaveBeenCalledOnce();
    expect(p.address.search).toBe(ASKS.search);
    await p.v.splat(500);
    expect(p.address.search).toBe("?positions=recorded");
    expect(p.v.log.text()).toMatch(/scan of .* MB: its copy was written in/);
    expect(await copies(bed)).toEqual(BOTH);
  });

  // Why: a phone that dies of this scan would die of it at every visit.
  it("waits for a tap after a try that did not end", async () => {
    const bed = keptBed(LIVE_DIR);
    await handOver(bed, "one");
    const first = await open(bed, ASKS);
    expect(first.live().phase).toBe("preparing");
    await first.dies();
    const p = await open(bed, ASKS);
    expect(p.live().phase).toBe("start");
    expect(p.text()).toMatch(
      /from today is here.*earlier try did not make all/,
    );
    await p.tap("use");
    expect(p.live()).toMatchObject({ phase: "preparing", scan: "one" });
  });

  it("does not start by itself when the try cannot be noted", async () => {
    const bed = keptBed(LIVE_DIR);
    await handOver(bed, "one");
    const p = await open(bed, {
      ...ASKS,
      before: (tab) => (tab.failOf = /one\.json/),
    });
    expect(p.live().phase).toBe("start");
    expect(p.v.read).not.toHaveBeenCalled();
    await p.tap("use");
    expect(p.live().phase).toBe("preparing");
    expect(await copies(bed)).toEqual(BOTH);
  });

  it("is not started beside a file the person has chosen", async () => {
    const bed = keptBed(LIVE_DIR);
    await handOver(bed, "one");
    const p = scanVisit(bed, ASKS);
    pages.push(p);
    const { live } = p;
    await vi.waitFor(() => expect(live().earlier).toBe("none"), {
      ...{ timeout: 5000, interval: 1 },
    });
    // The page may have been quicker; either way there is one run.
    void p.opening.choose(await recordingOf());
    await p.settle();
    expect(p.v.read).toHaveBeenCalledOnce();
  });
});

describe("a scan nobody asks for", () => {
  it("is offered and waits", async () => {
    const bed = keptBed(LIVE_DIR);
    await handOver(bed, "one");
    const p = await open(bed);
    expect(p.live().phase).toBe("start");
    expect(p.text()).toMatch(/Your scan from today is here/);
    expect(p.ref("use").textContent).toBe("Make the splat");
    // One main way: the new scan and a file are quiet.
    expect(p.ref("scan").className).toBe("way");
    expect(p.ref("choose").className).toBe("way");
    await p.tap("use");
    expect(p.live()).toMatchObject({ phase: "preparing", scan: "one" });
  });

  it("goes at the person's word, with its record, and nothing else does", async () => {
    const bed = keptBed(LIVE_DIR);
    await handOver(bed, "one");
    const files = fileShelf();
    files.put("one", await recordingOf());
    const p = await open(bed, { files });
    await p.tap("drop");
    expect(await copies(bed)).toEqual([]);
    expect(files.kept.size).toBe(0);
    expect(p.text()).toMatch(/Start scanning/);
    expect(p.shows("use")).toBe(false);
  });

  it("says so when it could not be removed", async () => {
    const bed = keptBed(LIVE_DIR);
    await handOver(bed, "one");
    const p = await open(bed);
    p.v.tab.failOf = /remove/;
    await p.tap("drop");
    expect(p.text()).toMatch(/could not be removed/);
    expect(p.shows("use")).toBe(true);
    p.v.tab.failOf = null;
    await p.tap("drop");
    expect(await copies(bed)).toEqual([]);
  });
});

describe("a scan and an earlier splat", () => {
  it.each([
    ["the same scan", "one", false],
    ["another one", "old", true],
    ["a chosen file", undefined, true],
  ] as const)("shows the splat of %s first", async (_of, of, speaks) => {
    const bed = await withRun(of);
    await handOver(bed, "one");
    const p = await open(bed, ASKS);
    expect(p.live()).toMatchObject({ phase: "returned", scan: of ?? null });
    expect(p.v.read).not.toHaveBeenCalled();
    expect(/Save this splat first/.test(p.text())).toBe(speaks);
    expect(p.shows("instead")).toBe(speaks);
  });

  it("comes after the save, as the main way", async () => {
    const bed = await withRun("old");
    await handOver(bed, "one");
    const p = await open(bed, ASKS);
    p.v.run.goodEnough();
    await idle();
    expect(p.ref("main").textContent).toMatch(/Save/);
    await p.tap("main");
    expect(p.live().save).toBe("saved");
    expect(await bed.keys()).toEqual([]);
    expect(await copies(bed)).toEqual(BOTH);
    expect(p.ref("main").textContent).toBe("Start the new scan");
    expect(p.ref("second").textContent).toMatch(/Export/);
    await p.tap("main");
    expect(p.live()).toMatchObject({ phase: "preparing", scan: "one" });
    expect(p.v.workers).toMatchObject({ now: 1 });
    await p.v.end();
    await p.tap("main");
    expect(await copies(bed)).toEqual([]);
    expect(await bed.keys()).toEqual([]);
  });

  // Why: the zip may have gone nowhere at all, so what lies in the browser can
  // be the only one there is.
  it("does not take the place of a splat whose file could not be written", async () => {
    const bed = keptBed(LIVE_DIR);
    await handOver(bed, "one");
    const p = await open(bed, ASKS);
    await p.v.splat(500);
    await p.v.end();
    const was = await bed.keys();
    await handOver(bed, "two", { at: 2000 });
    await p.scan.lookAgain();
    p.disk.full = true;
    await p.tap("main");
    expect(p.live().save).toBe("unproven");
    expect(p.text()).toMatch(/file could not be written/);
    expect(p.ref("main").textContent).toBe("Save again");
    expect(await bed.keys()).toEqual(was);
    expect(await copies(bed)).toEqual(expect.arrayContaining(BOTH));
    expect(p.ref("instead").textContent).toMatch(/let this splat go/);
    p.disk.full = false;
    await p.tap("main");
    expect(await bed.keys()).toEqual([]);
    expect(p.ref("main").textContent).toBe("Start the new scan");
    expect(p.shows("instead")).toBe(false);
  });

  it("takes its place then only at the tap that lets it go", async () => {
    const bed = keptBed(LIVE_DIR);
    const p = await open(bed);
    await p.v.open("walk.zip");
    await p.v.end();
    const was = await bed.keys();
    await handOver(bed, "one");
    await p.scan.lookAgain();
    p.disk.full = true;
    await p.tap("main");
    await p.tap("instead");
    expect(p.live()).toMatchObject({ phase: "preparing", scan: "one" });
    expect(await bed.keys()).toEqual(expect.arrayContaining(was));
  });

  it("takes the splat's place at a tap that says so, once it has one itself", async () => {
    const bed = await withRun("old");
    const was = await bed.keys();
    await handOver(bed, "one");
    const p = await open(bed);
    expect(p.ref("instead").textContent).toMatch(/let this splat go/);
    await p.tap("instead");
    expect(p.live()).toMatchObject({ phase: "preparing", scan: "one" });
    // Until the new one has something to show, a crash brings back the old one.
    expect(await bed.keys()).toEqual(expect.arrayContaining(was));
  });

  // Why: the copy takes seconds to read on a phone. A tap on "Go on" or "Save"
  // meanwhile would keep the splat, and the scan would be dropped unsaid.
  it.each([
    ["came back", false],
    ["could not be written to its file", true],
  ])(
    "offers nothing of a splat that %s while the scan opens",
    async (_, over) => {
      const bed = await withRun("old");
      await handOver(bed, "one");
      const p = await open(bed);
      if (over) {
        p.v.run.goodEnough();
        await idle();
        p.disk.full = true;
        await p.tap("main");
      }
      expect(p.ref("main").textContent).toBe(over ? "Save again" : "Go on");
      p.v.tab.holdOf = /write one\.json/;
      const tapped = p.tap("instead");
      await idle();
      expect(p.waiting().busy).toBe("opening");
      expect(p.live().phase).toBe(over ? "ended" : "returned");
      expect(p.ref("main").textContent).toBe("One moment");
      expect(p.ref("main").hasAttribute("disabled")).toBe(true);
      expect(p.shows("second")).toBe(false);
      p.v.tab.release();
      await tapped;
      expect(p.live()).toMatchObject({ phase: "preparing", scan: "one" });
    },
  );

  it("names the splat that goes where it cannot be shown", async () => {
    const bed = await withRun("old");
    await handOver(bed, "one");
    const p = await open(bed, { ...ASKS, blind: true });
    expect(p.live()).toMatchObject({ phase: "start", earlier: "not-shown" });
    expect(p.v.read).not.toHaveBeenCalled();
    expect(p.ref("use").textContent).toMatch(/instead of the old one/);
    await p.tap("use");
    expect(p.live().scan).toBe("one");
  });

  it.each(["damaged", "unreadable"])(
    "does not start by itself where it is %s",
    async (how) => {
      const bed = await withRun("old");
      await handOver(bed, "one");
      if (how === "damaged") await bed.write("record", "{");
      const p = await open(bed, {
        ...ASKS,
        before: (tab) => {
          if (how === "unreadable") tab.unreadable = /^record$/;
        },
      });
      expect(p.live()).toMatchObject({ phase: "start", earlier: how });
      expect(p.v.read).not.toHaveBeenCalled();
      expect(p.shows("use")).toBe(true);
    },
  );

  it("waits while another tab makes a splat, and hears when that is over", async () => {
    const bed = keptBed(LIVE_DIR);
    const other = await open(bed);
    await other.v.open("walk.zip", 6, "old");
    await other.v.splat(500);
    await handOver(bed, "one");
    const p = scanVisit(bed, ASKS);
    pages.push(p);
    await vi.waitFor(() => expect(p.live().earlier).toBe("held"), 5000);
    await idle();
    expect(p.text()).toMatch(/Another tab is making a splat/);
    expect(p.text()).toMatch(/Your scan waits here/);
    expect(p.shows("use")).toBe(false);
    await other.v.end();
    await other.tap("main");
    await other.dies();
    await p.scan.lookAgain();
    await idle();
    expect(p.live()).toMatchObject({ phase: "start", earlier: "none" });
    // Its one start by itself is over: it waits for a tap.
    expect(p.v.read).not.toHaveBeenCalled();
    expect(p.shows("use")).toBe(true);
  });

  // Why: the browser brings back the page as it was left, and a tap there would
  // replace a splat that was made since.
  it("shows a run that was left while the page was away", async () => {
    const bed = keptBed(LIVE_DIR);
    const p = await open(bed);
    expect(p.live()).toMatchObject({ phase: "start", earlier: "none" });
    const other = await open(bed);
    await other.v.open("walk.zip", 6);
    await other.v.splat(500);
    await p.scan.lookAgain();
    expect(p.live().earlier).toBe("held");
    await other.dies();
    await p.scan.lookAgain();
    await p.settle();
    expect(p.live().phase).toBe("returned");
  });

  // Why: the tap was on a page that knew of no splat, so it does not mean one
  // that turns up while the code is loaded.
  it("is not opened over a splat that turns up after the tap", async () => {
    const bed = keptBed(LIVE_DIR);
    await handOver(bed, "one");
    const p = await open(bed);
    p.v.tab.holdOf = /write one\.json/;
    const tapped = p.tap("use");
    await idle();
    p.v.whole.dispatch({ type: "splatLive/earlierRun", payload: "not-shown" });
    p.v.tab.release();
    await tapped;
    await idle();
    expect(p.live()).toMatchObject({ phase: "start", scan: null });
    expect(p.v.read).not.toHaveBeenCalled();
    expect(p.ref("use").textContent).toMatch(/instead of the old one/);
  });
});

describe("a browser that cannot make splats", () => {
  it("keeps the scan and shares the recording", async () => {
    const bed = keptBed(LIVE_DIR);
    await handOver(bed, "one");
    const share = vi.fn((_: File) => Promise.resolve());
    const gpu = { kind: "no-webgpu" } as const;
    const p = await open(bed, { ...ASKS, gpu, share });
    expect(p.v.read).not.toHaveBeenCalled();
    expect(p.text()).toMatch(/Your scan is safe, but this browser cannot/);
    await p.tap("use");
    expect(share).toHaveBeenCalledOnce();
    expect(share.mock.calls[0]?.[0].name).toBe("one.zip");
    expect(await copies(bed)).toEqual(BOTH);
    share.mockRejectedValueOnce(new Error("no"));
    await p.tap("use");
    expect(p.text()).toMatch(/could not be shared/);
  });
});

describe("a copy that cannot be used", () => {
  const cases = ["gone", "damaged"] as const;
  async function without(how: (typeof cases)[number]): Promise<Bed> {
    const bed = keptBed(LIVE_DIR);
    if (how === "gone") return bed;
    await handOver(bed, "one");
    const drafts = await bed.root.getDirectoryHandle("drafts");
    const dir = (await drafts.getDirectoryHandle(
      SCANS,
    )) as unknown as MockOPFSDirectoryHandle;
    dir.setStoredContent("one.zip.blob", "half of it");
    return bed;
  }

  it.each(cases)("opens the person's file at a tap (%s)", async (how) => {
    const bed = await without(how);
    const files = fileShelf();
    files.put("one", await recordingOf());
    const p = await open(bed, { ...ASKS, files });
    expect(p.v.read).not.toHaveBeenCalled();
    expect(p.ref("use").textContent).toBe("Open one.zip again");
    await p.tap("use");
    expect(p.live()).toMatchObject({ phase: "preparing", scan: "one" });
  });

  it.each(cases)("asks for the file when that fails (%s)", async (how) => {
    const bed = await without(how);
    const files = fileShelf();
    files.put("one", await recordingOf(), "denied");
    const p = await open(bed, { ...ASKS, files });
    await p.tap("use");
    expect(p.live().phase).toBe("start");
    expect(p.text()).toMatch(/could not be opened by itself/);
    const dialog = vi.spyOn(p.ref("file"), "click");
    await p.tap("use");
    expect(dialog).toHaveBeenCalledOnce();
  });

  // Why: the page would go on to say that a scan waits which is just made, or
  // drop the word of one that still does.
  it.each([
    ["one.zip", "", false],
    ["another.zip", ASKS.search, true],
  ] as const)(
    "is asked for no more once %s trains",
    async (name, to, waits) => {
      const files = fileShelf();
      files.put("one", await recordingOf(), "denied");
      const p = await open(keptBed(LIVE_DIR), { ...ASKS, files });
      await p.tap("use");
      await p.opening.choose(new File([await recordingOf()], name));
      await p.settle();
      expect(p.address.search).toBe(ASKS.search);
      await p.v.splat(500);
      expect(p.live()).toMatchObject({ phase: "training", scan: null });
      expect(p.address.search).toBe(to || "?positions=recorded");
      await p.v.end();
      expect(/scan is waiting/.test(p.text())).toBe(waits);
    },
  );

  // Why: "Go on" with an earlier splat makes nothing of the asked scan.
  it("stays asked for while an earlier run goes on", async () => {
    const bed = await withRun();
    const p = await open(bed, ASKS);
    await p.tap("main");
    await p.v.splat(3500);
    expect(p.live().phase).toBe("training");
    expect(p.address.search).toBe(ASKS.search);
  });

  // Why: an older scan under the words of the new one would be made in its
  // place, and the person would find out a quarter of an hour later.
  it("is not mixed up with an older one that is there", async () => {
    const bed = keptBed(LIVE_DIR);
    await handOver(bed, "old");
    const files = fileShelf();
    files.put("one", await recordingOf());
    const p = await open(bed, { ...ASKS, files });
    expect(p.ref("use").textContent).toBe("Open one.zip again");
    const without = await open(bed, ASKS);
    expect(without.ref("use").textContent).toBe("Make the splat");
    expect(without.live().phase).toBe("start");
  });
});

describe("the copy of a scan", () => {
  it("goes with the whole save, also after a reload", async () => {
    const bed = keptBed(LIVE_DIR);
    await handOver(bed, "one");
    const first = await open(bed, ASKS);
    await first.v.splat(500);
    await first.v.splat(3000);
    first.v.run.hidden();
    await first.dies();
    expect(await copies(bed)).toEqual(BOTH);
    const files = fileShelf();
    files.put("one", await recordingOf());
    const p = await open(bed, { search: "?positions=recorded", files });
    expect(p.live()).toMatchObject({ phase: "returned", scan: "one" });
    p.v.run.goodEnough();
    await idle();
    await p.tap("main");
    expect(await copies(bed)).toEqual([]);
    expect(await bed.keys()).toEqual([]);
    expect(files.kept.size).toBe(0);
  });

  it("stays when a splat of a chosen file is saved", async () => {
    const bed = keptBed(LIVE_DIR);
    await handOver(bed, "one");
    const p = await open(bed);
    await p.opening.choose(await recordingOf());
    await p.v.end();
    await p.tap("main");
    expect(p.live().save).toBe("saved");
    expect(await copies(bed)).toEqual(BOTH);
  });

  // Why: two tabs that make the same scan would each let the copy go under the
  // other one.
  it("is held while a splat of it is made, and free after a refusal", async () => {
    const bed = keptBed(LIVE_DIR);
    await handOver(bed, "one");
    const p = await open(bed, ASKS);
    const other = () => takeScan(bed.tab().nav, "one");
    expect((await other()).kind).toBe("held");
    await p.dies();
    const refused = await open(bed);
    vi.mocked(refused.v.read).mockResolvedValueOnce({
      ...{ kind: "refused", reason: "Too few photos." },
    } as never);
    await refused.tap("use");
    expect(refused.live()).toMatchObject({ phase: "start", scan: null });
    expect(refused.live().refusal).not.toBeNull();
    expect(refused.text()).toMatch(/Your scan from today is here/);
    expect(await copies(bed)).toEqual(BOTH);
    const got = await other();
    expect(got.kind).toBe("taken");
    if (got.kind === "taken") await got.letGo();
  });
});

describe("a scan the recorder never finished", () => {
  it("is pointed to, and nothing is changed", async () => {
    const bed = keptBed(LIVE_DIR);
    const folder = (await bed.root.getDirectoryHandle("gps-plus-slam", {
      create: true,
    })) as unknown as MockOPFSDirectoryHandle;
    const entry = {
      ...{ sessionName: "recording-1", recordedAt: 1 },
      scenarioName: SPLAT_SCAN_SCENARIO,
    };
    const list = JSON.stringify({ version: 1, entries: [entry] });
    folder.setStoredContent("pending-exports.json", list);
    const p = await open(bed);
    expect(p.text()).toMatch(/A scan was not finished\. Open the recorder/);
    expect(p.shows("scan")).toBe(true);
    expect(folder.getStoredContentAsString("pending-exports.json")).toBe(list);
    await handOver(bed, "one");
    await p.scan.lookAgain();
    await idle();
    expect(p.text()).not.toMatch(/not finished/);
    expect(p.shows("use")).toBe(true);
  });
});
