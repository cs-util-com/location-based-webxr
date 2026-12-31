/**
 * Why these tests matter: a phone works for a quarter of an hour once a scan
 * has started, and a start at the wrong moment would push an earlier splat
 * aside. So it starts by itself in one case only, and every other one is here.
 */
import { describe, expect, it } from "vitest";

import { liveReducer, type LiveState } from "./live-slice.js";
import {
  automatic,
  scanActions as S,
  scanReducer,
  type ScanState,
  waitsBeside,
} from "./scan-slice.js";

const run = (...actions: Parameters<typeof scanReducer>[1][]): ScanState =>
  actions.reduce<ScanState>(
    scanReducer,
    scanReducer(undefined, { type: "none" }),
  );
const live = (over: Partial<LiveState> = {}): LiveState => ({
  ...liveReducer(undefined, { type: "none" }),
  ...{ gpu: "ready", ...over },
});
const FOUND = { look: "found", id: "one", fileName: "a.zip" } as const;
const asked = run(S.visited("one"), S.looked(FOUND));

describe("the start by itself", () => {
  it("comes for the scan the address asks for, where nothing else is", () => {
    expect(automatic(live(), asked)).toBe("start");
    expect(automatic(live({ gpu: "integrated" }), asked)).toBe("start");
  });

  it("waits for each answer it rests on", () => {
    expect(automatic(live(), run(S.visited("one")))).toBe("wait");
    for (const over of [
      { earlier: "looking" },
      { earlier: "opening" },
      { gpu: "probing" },
    ] as const)
      expect(automatic(live(over), asked)).toBe("wait");
  });

  it.each([
    "left",
    "held",
    "not-shown",
    "newer",
    "unreadable",
    "damaged",
  ] as const)("never comes where the earlier run is %s", (earlier) => {
    expect(automatic(live({ earlier }), asked)).toBe("never");
  });

  it("never comes beside a run, a file, or without a graphics card", () => {
    for (const over of [
      ...[{ phase: "returned" }, { phase: "reading" }, { phase: "ended" }],
      ...[{ sorting: true }, { open: "saved" }],
      ...[{ gpu: "no-webgpu" }, { gpu: "no-adapter" }],
    ] as const)
      expect(automatic(live(over), asked)).toBe("never");
  });

  it("never comes for a scan nobody asked for, or that was tried", () => {
    const states = [
      run(S.visited(null), S.looked(FOUND)),
      run(S.visited("two"), S.looked(FOUND)),
      run(S.visited("one"), S.looked({ ...FOUND, tries: 1 })),
      run(S.visited("one"), S.looked({ look: "gone", id: "one" })),
      run(S.visited("one"), S.looked({ ...FOUND, look: "damaged" })),
      run(S.visited("one"), S.looked({ look: "unreadable" })),
    ];
    for (const state of states) expect(automatic(live(), state)).toBe("never");
  });

  it("comes once: a later look does not bring it back", () => {
    const spent = run(
      ...[S.visited("one"), S.looked(FOUND), S.startSpent()],
      S.looked(FOUND),
    );
    expect(automatic(live(), spent)).toBe("never");
  });
});

describe("a scan beside a run", () => {
  // Why this test matters: the scan of the very splat in the picture is not a
  // new one; offering it would ask the person to do the same work twice.
  it("is spoken of only when it is another one", () => {
    const there = live({ phase: "returned", scan: "one" });
    expect(waitsBeside(there, asked)).toBe(false);
    expect(waitsBeside({ ...there, scan: "two" }, asked)).toBe(true);
    expect(waitsBeside({ ...there, scan: null }, asked)).toBe(true);
    expect(waitsBeside(live(), asked)).toBe(false);
    const gone = run(S.visited("one"), S.looked({ look: "gone", id: "one" }));
    expect(waitsBeside(there, gone)).toBe(false);
    expect(waitsBeside({ ...there, scan: null }, gone)).toBe(true);
  });
});

describe("what became of a tap", () => {
  // Why this test matters: a look that repeats when the person comes back must
  // not wipe the reason why the last tap did nothing.
  it("stays told until the next one, or another scan", () => {
    const failed = run(
      ...[S.visited(null), S.looked(FOUND), S.began("removing")],
      S.done("not-removed"),
    );
    expect(failed).toMatchObject({ busy: null, trouble: "not-removed" });
    expect(scanReducer(failed, S.looked(FOUND)).trouble).toBe("not-removed");
    expect(
      scanReducer(failed, S.looked({ ...FOUND, id: "two" })).trouble,
    ).toBeNull();
    expect(scanReducer(failed, S.began("opening")).trouble).toBeNull();
  });

  // Why this test matters: a file that cannot be opened by itself must lead to
  // the file dialog, not to the same failure again.
  it("leads to the file dialog once the file did not open", () => {
    const damaged = run(
      S.visited(null),
      S.looked({ ...FOUND, look: "damaged", reopens: true }),
    );
    expect(scanReducer(damaged, S.done("no-file")).reopens).toBe(false);
  });
});
