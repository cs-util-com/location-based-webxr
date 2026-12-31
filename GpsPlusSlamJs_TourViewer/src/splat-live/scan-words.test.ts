/**
 * Why these tests matter: these words are all a person has to decide whether a
 * splat may go, and to know that a scan is safe. Each must be true in its case.
 */
import { describe, expect, it } from "vitest";

import { liveReducer, type LiveState } from "./live-slice.js";
import { wordsOf } from "./live-words.js";
import {
  scanActions as S,
  type ScanFound,
  scanReducer,
  type ScanState,
} from "./scan-slice.js";
import {
  besideScan,
  insteadText,
  scanCard,
  startsScan,
  unfinishedLine,
  whenOf,
} from "./scan-words.js";

const NOW = new Date(2026, 2, 14, 9).getTime();
const FOUND: ScanFound = {
  ...{ look: "found", id: "one", fileName: "my scan.zip", handedAt: NOW },
};
const scan = (found: Partial<ScanFound> = {}, asked: string | null = null) =>
  [S.visited(asked), S.looked({ ...FOUND, ...found }), S.startSpent()].reduce(
    scanReducer,
    scanReducer(undefined, { type: "none" }),
  );
const live = (over: Partial<LiveState> = {}): LiveState => ({
  ...liveReducer(undefined, { type: "none" }),
  ...{ gpu: "ready", ...over },
});
const card = (l: Partial<LiveState> = {}, s: ScanState = scan()) =>
  scanCard(live(l), s, NOW);
const text = (c: ReturnType<typeof scanCard>) =>
  [c?.head, ...(c?.body ?? [])].join(" ");

describe("the day of a scan", () => {
  it("is said as a person says it", () => {
    const at = (day: number, hour: number) =>
      new Date(2026, 2, day, hour).getTime();
    expect(whenOf(at(14, 0), NOW)).toBe("today");
    expect(whenOf(at(13, 23), NOW)).toBe("yesterday");
    expect(whenOf(at(12, 23), NOW)).toBe("12 March");
    // A clock that was set back.
    expect(whenOf(at(15, 1), NOW)).toBe("today");
  });
});

describe("the start page with a scan", () => {
  it("offers it, and says that removing it leaves the file", () => {
    expect(card()).toMatchObject({
      head: "Your scan from today is here",
      main: { does: "make", text: "Make the splat" },
      second: { does: "remove", text: "Remove this scan" },
      busy: false,
    });
    expect(text(card())).toMatch(/my scan\.zip stays/);
  });

  it("says that an earlier try did not make all of it", () => {
    expect(text(card())).not.toMatch(/earlier try/);
    expect(text(card({}, scan({ tries: 1 })))).toMatch(/earlier try/);
  });

  it.each(["left", "not-shown", "damaged"] as const)(
    "names the splat that goes where the earlier one is %s",
    (earlier) => {
      expect(card({ earlier })?.main?.text).toMatch(/instead of the old one/);
    },
  );
  it.each(["newer", "unreadable", "none"] as const)(
    "names none where nothing goes (%s)",
    (earlier) => {
      expect(card({ earlier })?.main?.text).toBe("Make the splat");
    },
  );

  it("lets it wait while another tab makes a splat", () => {
    const c = card({ earlier: "held" });
    expect(text(c)).toBe("Another tab is making a splat Your scan waits here.");
    expect(c).toMatchObject({ main: null, second: null });
  });

  it("offers to share it where no splat can be made", () => {
    const c = card({ gpu: "no-webgpu" });
    expect(c?.head).toBe(
      "Your scan is safe, but this browser cannot make splats.",
    );
    expect(c?.main).toEqual({ does: "share", text: "Share the recording" });
  });

  it("leads to the file where the copy cannot be used", () => {
    for (const look of ["damaged", "gone", "unreadable"] as const) {
      const c = card({}, scan({ look, reopens: true }));
      expect(c?.main).toEqual({
        ...{ does: "reopen", text: "Open my scan.zip again" },
      });
      expect(c?.second).toBeNull();
      expect(card({}, scan({ look }))?.main?.does).toBe("choose");
      // It takes the place of a splat like the copy does.
      for (const reopens of [true, false])
        expect(
          card({ earlier: "left" }, scan({ look, reopens }))?.main?.text,
        ).toBe("Open my scan.zip again instead of the old one");
      expect(card({}, scan({ look, fileName: null }))?.main).toEqual({
        ...{ does: "choose", text: "Open a zip file" },
      });
    }
  });

  it("offers nothing while it starts by itself or is worked on", () => {
    const starts = scanReducer(
      scanReducer(undefined, S.visited("one")),
      S.looked(FOUND),
    );
    const busy = scanReducer(scan(), S.began("removing"));
    for (const s of [starts, busy, scanReducer(undefined, S.visited("one"))])
      expect(card({}, s)).toMatchObject({ busy: true, main: null });
    // Without the wish for one the page is the usual one until it knows.
    expect(card({}, scanReducer(undefined, S.visited(null)))).toBeNull();
    expect(card({ earlier: "opening" })).toBeNull();
  });

  it("keeps the reason of a refusal, and that the scan is still here", () => {
    const refusal = { head: "Too few photos", body: ["Scan longer."] };
    const c = card({ refusal });
    expect(c?.head).toBe("Too few photos");
    expect(text(c)).toMatch(/Scan longer\..*Your scan from today is here\./);
    expect(c?.second?.does).toBe("remove");
  });

  it("tells of an unused scan that was replaced, and where it is", () => {
    const s = scan({ replaced: "old.zip" });
    expect(text(card({}, s))).toMatch(/still in your file old\.zip/);
    const training = live({ phase: "training", scan: "one" });
    const line = (l: LiveState) => besideScan(wordsOf(l), l, s).line;
    expect(line(training)).toMatch(/old\.zip/);
    expect(line({ ...training, phase: "paused" })).not.toMatch(/old\.zip/);
  });

  it("says what did not work", () => {
    const s = scanReducer(scan(), S.done("not-removed"));
    expect(text(card({}, s))).toMatch(/could not be removed/);
  });
});

describe("a scan beside a splat that is not saved", () => {
  const kept = { step: 500, result: null };
  const over = { phase: "ended", kept, back: "over", scan: "old" } as const;
  const words = (l: LiveState, s = scan()) => besideScan(wordsOf(l), l, s);

  it("lets the splat come first", () => {
    for (const l of [live(over), live({ ...over, phase: "returned" })]) {
      expect(words(l).head).toBe("Save this splat first");
      expect(words(l).line).toMatch(/^Your new scan is waiting\./);
      expect(insteadText(l, scan())).toMatch(/let this splat go/);
      expect(startsScan(l, scan())).toBe(false);
    }
  });

  it("is the main way once the splat is saved, and no longer replaces", () => {
    const l = live({ ...over, save: "saved" });
    expect(words(l).head).toBe("Saved");
    expect(words(l).line).toMatch(/Your new scan is waiting\.$/);
    expect(startsScan(l, scan())).toBe(true);
    expect(insteadText(l, scan())).toBeNull();
  });

  // Why: the splat may be in no file, whatever the browser started instead.
  it("lets the splat stay after a save whose file could not be written", () => {
    for (const back of ["over", null] as const) {
      const l = live({ ...over, back, save: "unproven" });
      expect(words(l).line).toMatch(/download was started.*scan is waiting/);
      expect(startsScan(l, scan())).toBe(false);
      expect(insteadText(l, scan())).toMatch(/let this splat go/);
    }
  });

  // Why this test matters: this button lets go of all that is here, so it has to
  // name all that is in no file, and "saved" may only be true of both.
  it("names each of two splats that would go", () => {
    const at = (
      save: LiveState["save"],
      other: LiveState["save"],
      shows: "first" | "sharper" = "first",
    ) =>
      live({
        ...{ ...over, back: null, save },
        sharper: {
          from: 500,
          shows,
          other: { kept, save: other, enough: false },
        },
      });
    const text = (l: LiveState) => insteadText(l, scan());
    expect(text(at("idle", "idle"))).toBeNull();
    expect(text({ ...at("idle", "idle"), back: "over" })).toBe(
      "Use the new scan, and let both splats go",
    );
    for (const l of [at("unproven", "idle"), at("idle", "unproven")])
      expect(text(l)).toBe("Use the new scan, and let both splats go");
    expect(text(at("saved", "idle"))).toBe(
      "Use the new scan, and let the sharper splat go",
    );
    expect(text(at("saved", "unproven", "sharper"))).toBe(
      "Use the new scan, and let the first splat go",
    );
    // All of it is in files, and still stored: the main button starts the scan.
    const both = { ...at("saved", "saved"), stored: true };
    expect(text({ ...both, back: "over" })).toBeNull();
    expect(startsScan({ ...both, back: "over" }, scan())).toBe(true);
    // Of a longer run that can go on nothing starts the scan but this one.
    expect(text({ ...both, phase: "returned", back: "stopped" })).toBe(
      "Use the new scan, and let both splats go",
    );
    for (const l of [at("idle", "saved"), at("unproven", "saved")])
      expect(text(l)).toBe("Use the new scan, and let this splat go");
    expect(text(at("saved", "saved"))).toBeNull();
    expect(startsScan(at("saved", "idle"), scan())).toBe(false);
    expect(startsScan(at("saved", "saved"), scan())).toBe(true);
  });

  it("is not spoken of where it is the splat's own", () => {
    const l = live({ ...over, scan: "one" });
    expect(words(l)).toEqual(wordsOf(l));
    expect(insteadText(l, scan())).toBeNull();
    expect(startsScan(live({ ...l, save: "saved" }), scan())).toBe(false);
  });

  it("does not push away why a run stopped, a save or a refusal", () => {
    const failed = live({ ...over, phase: "failed", failure: "The card." });
    expect(words(failed).head).toBe("It had to stop early");
    expect(words(failed).line).toMatch(/^The card\..*new scan is waiting/);
    for (const l of [
      live({ ...over, save: "failed" }),
      live({ ...over, refusal: { head: "No", body: [] } }),
      live({ ...over, export: { status: "preparing" } }),
      live({ phase: "training" }),
    ])
      expect(words(l)).toEqual(wordsOf(l));
  });

  it("is not started where its copy is missing", () => {
    const gone = scan({ look: "gone" }, "one");
    const l = live({ ...over, save: "saved" });
    expect(startsScan(l, gone)).toBe(false);
    expect(insteadText(live(over), gone)).toBeNull();
    expect(words(l, gone).line).toMatch(/Reload the page/);
  });
});

it("points to the recorder only where there is nothing else to do", () => {
  // Why this test matters: it is the least urgent thing on the page, and must
  // not stand beside a splat or a scan that waits.
  const none = scan({ look: "none", id: null, unfinished: true });
  expect(unfinishedLine(live(), none)).toMatch(/Open the recorder/);
  expect(unfinishedLine(live({ earlier: "damaged" }), none)).toBe("");
  expect(unfinishedLine(live(), scan({ unfinished: true }))).toBe("");
  expect(unfinishedLine(live(), scan({ look: "none" }))).toBe("");
});
