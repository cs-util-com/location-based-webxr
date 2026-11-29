/**
 * The tour switch forgets the closing tour's QR state (PR #434 review, and
 * PR #508 review for the fused-pose fields of QR near-frontal pose plan §66).
 *
 * Why these tests matter: the viewer's QR pipeline runs per AR SESSION, not
 * per tour, so opening another tour mid-session does not restart it. Every
 * field that describes the closing tour's codes must be cleared by the open
 * itself - or the visitor reads "Code measured - waiting for the first GPS
 * fix." about a code the new tour does not contain, and the `?debug=1`
 * readout keeps listing the old tour's codes. This drives the real submit
 * handler; the open fails after the teardown, which is all it needs.
 */
import { finishFailed } from "./finish-status.js";
import { setLevelsUnreadable } from "./test-support/open-tour.js";
import { describe, expect, it, vi } from "vitest";
import { createFusedPoseTally } from "gps-plus-slam-app-framework/ar/qr";
import { createQrVoteBudget } from "gps-plus-slam-app-framework/ar/qr/qr-vote-budget";
import { wireArchiveOpen, type ArchiveOpenDom } from "./archive-open.js";
import { createTourViewerSession } from "./tour-viewer-session.js";
import { selectIsOpening } from "./viewer-session-slice.js";
import { quietArchiveOpenCalls } from "./test-support/fake-tour-session.js";

vi.mock("./tour-session.js", () => ({
  openTourSession: () => Promise.reject(new Error("offline")),
}));

/** A stand-in element: the fields the open path writes, and listeners. */
function el() {
  const handlers = new Map<
    string,
    (event: { preventDefault(): void }) => void
  >();
  return {
    textContent: "",
    hidden: false,
    disabled: false,
    value: "",
    open: false,
    replaceChildren: () => undefined,
    addEventListener: (
      type: string,
      handler: (event: { preventDefault(): void }) => void,
    ) => handlers.set(type, handler),
    fire: (type: string) =>
      handlers.get(type)?.({ preventDefault: () => undefined }),
  };
}

/** An open tour that closes cleanly - all a teardown asks of it. */
function openTour(): NonNullable<
  ReturnType<typeof createTourViewerSession>["session"]
> {
  return { close: () => Promise.resolve() } as never;
}

/** Work a creator can have in hand: a placed pin, a note, and a
 *  print-size check whose reset is observable. The code in hand lives in
 *  the creator's code module, which the close empties through
 *  `resetFinishStep` (code book plan M5d). */
function creatorWork(ctx: ReturnType<typeof createTourViewerSession>) {
  const reset = vi.fn();
  ctx.tourDocument.place(
    {
      id: "pin-1",
      kind: "shortText",
      view: "pin",
      caption: "Gate",
      createdAtIso: "2026-09-27T00:00:00.000Z",
      geo: { lat: 47.5, lon: 8.7, alt: 400, headingDeg: 0 },
    },
    {},
    "a pin",
  );
  ctx.placementNote = "1 object placed";
  ctx.printSizeCheck = { reset } as never;
  return { reset };
}

/** Wire the open path over `ctx` and submit another tour's link; the open
 *  fails after the teardown (the mocked `openTourSession`). */
function openAnotherTour(
  ctx: ReturnType<typeof createTourViewerSession>,
  calls = quietArchiveOpenCalls(),
) {
  const dom = {
    form: el(),
    linkInput: el(),
    openButton: el(),
    openFileButton: el(),
    fileInput: el(),
    fileAdvice: el(),
    openFileAdviceButton: el(),
    fileStatus: el(),
    tourTrust: el(),
    statsPanel: el(),
    statsHeadline: el(),
    statsDetail: el(),
    errorBox: el(),
    linkStatus: el(),
    gallery: el(),
    storagePanel: el(),
    clearCacheButton: el(),
  };
  wireArchiveOpen({
    ctx,
    dom: dom as unknown as ArchiveOpenDom,
    cacheStore: undefined,
    corsProxyBaseUrl: "https://proxy.test",
    mode: "creator",
    calls,
  });
  dom.linkInput.value = "https://example.com/other-tour.zip";
  dom.form.fire("submit");
  return dom;
}

describe("a tour switch forgets the closing tour's fused-pose state", () => {
  it("clears the visitor hint's evaluation and empties the counts in place", async () => {
    const ctx = createTourViewerSession();
    ctx.session = openTour();
    // The running pipeline holds this map in its closure: it must be
    // emptied, not replaced, or the readout loses the new tour's counts.
    const tallies = new Map([["old-code", createFusedPoseTally()]]);
    ctx.fusedTallies = tallies;
    ctx.viewerLastEvaluation = {
      text: "old-code",
      result: { status: "stable", notStableReason: null } as never,
      atMs: 0,
    };
    const dom = openAnotherTour(ctx);
    await vi.waitFor(() => expect(dom.openButton.disabled).toBe(false));
    expect(ctx.viewerLastEvaluation).toBeNull();
    expect(ctx.fusedTallies).toBe(tallies);
    expect(tallies.size).toBe(0);
  });

  // Authoring plan M2b: the keep-alive re-votes a kept code for up to four
  // minutes. That code belongs to the closing tour - voting it into the next
  // tour's alignment would pull it toward a place the new tour never
  // measured. The pipeline (and its keep-alive) outlive the switch, so the
  // hold is stopped, not the keep-alive replaced. The vote budget outlives
  // it too, and a reopened tour found its code already "voted" (M2b review
  // #6: a gate passed without a vote, a spent code never voted again), so
  // the switch resets it; `viewer-votes.test.ts` drives the reopen.
  it("stops the closing tour's code keep-alive and starts every code's vote budget again", async () => {
    const ctx = createTourViewerSession();
    ctx.session = openTour();
    const keepAlive = {
      stop: vi.fn(),
      phase: () => ({ kind: "none" as const }),
    };
    ctx.viewerKeepAlive = keepAlive as never;
    const voteBudget = createQrVoteBudget(1);
    voteBudget.tryConsume("old-code");
    ctx.viewerVoteBudget = voteBudget;
    const dom = openAnotherTour(ctx);
    await vi.waitFor(() => expect(dom.openButton.disabled).toBe(false));
    expect(keepAlive.stop).toHaveBeenCalled();
    expect(ctx.viewerKeepAlive).toBe(keepAlive);
    expect(ctx.viewerVoteBudget).toBe(voteBudget);
    expect(voteBudget.spentFor("old-code")).toBe(0);
  });
});

// Why (r857 review #9, PR #624 review): the closing tour's scan state is its
// own - its failed levels read, and its voted-lock count, which the status
// line reads - so a tour opened in the same AR session starts afresh.
describe("a tour switch ends the closing tour's scan state", () => {
  it("clears the failed levels read and the voted-lock count", async () => {
    const ctx = createTourViewerSession();
    ctx.session = openTour();
    setLevelsUnreadable(ctx, true);
    ctx.viewerVotedLocks = 8;
    const dom = openAnotherTour(ctx);
    await vi.waitFor(() => expect(dom.openButton.disabled).toBe(false));
    expect(ctx.levelsUnreadable).toBe(false);
    expect(ctx.viewerVotedLocks).toBe(0);
  });
});

describe("a tour switch forgets the closing tour's failed finish", () => {
  it("clears the failed finish, which otherwise locks Save in the next tour", async () => {
    // Why this test matters (TourViewer scan-to-open plan §9 #8, a
    // pre-existing bug): while a finish's failure stands the panel keeps Save
    // off, and only a finish clears it - which returns early without a
    // measured level. A failed finish in tour A therefore locked Save in
    // tour B until a reload; scan-to-open makes switching tours routine.
    const ctx = createTourViewerSession();
    ctx.session = openTour();
    ctx.tourDocument.finishClaimed();
    ctx.tourDocument.finishReleased("Rebuilding the zip failed: quota");
    expect(finishFailed(ctx.tourDocument.state())).toBe(true);
    const dom = openAnotherTour(ctx);
    await vi.waitFor(() => expect(dom.openButton.disabled).toBe(false));
    expect(finishFailed(ctx.tourDocument.state())).toBe(false);
  });
});

describe("a tour switch stops the closing tour's stations", () => {
  // Why this test matters: the visitor's stations (`visitor-stations.ts`
  // `stop`) end at the AR session's end AND at a tour's close - the walk's
  // views (the radar's range and bursts, the direction words) start anew
  // with the next tour. The radar's `reset()` names both triggers; this
  // holds the second, which nothing else pins.
  it("stops them once when an open tour closes, never with no tour open", async () => {
    for (const open of [true, false]) {
      const ctx = createTourViewerSession();
      if (open) ctx.session = openTour();
      const calls = quietArchiveOpenCalls();
      const stopStations = vi.spyOn(calls, "stopStations");
      const dom = openAnotherTour(ctx, calls);
      await vi.waitFor(() => expect(dom.openButton.disabled).toBe(false));
      expect(stopStations).toHaveBeenCalledTimes(open ? 1 : 0);
    }
  });

  // Why this test matters: a narrated text's voice holds an audio element
  // and a blob URL of the closing tour's file. Pausing them (the AR
  // session's end) keeps them; only a tour's close lets them go, so the
  // close must ask for it - the narration visitor alone noticed the new
  // tour only at its next use, which may never come.
  it("lets the closing tour's media go once, never with no tour open", async () => {
    for (const open of [true, false]) {
      const ctx = createTourViewerSession();
      if (open) ctx.session = openTour();
      const calls = quietArchiveOpenCalls();
      const release = vi.spyOn(calls, "releaseTourMedia");
      const dom = openAnotherTour(ctx, calls);
      await vi.waitFor(() => expect(dom.openButton.disabled).toBe(false));
      expect(release).toHaveBeenCalledTimes(open ? 1 : 0);
    }
  });
});

// (A test that a tour switch forgot the closing tour's bake stood here: the
// open bakes no walk any more, so there is no bake to carry across.)

describe("the teardown clears tour-scoped state only when a tour closes", () => {
  // Why these tests matter (TourViewer scan-to-open plan §5 #1, §9 #1): a
  // creator can measure and place with NO tour open - scan-to-open makes
  // that the normal order - and the open that follows ran the whole tour
  // teardown, wiping the measurement, the pins and the print-size check.
  // With retries of a failed open every few seconds, the size check could
  // never finish. Nothing tour-scoped exists without an open tour, so there
  // is nothing to clear.
  it("keeps work made with no tour open", async () => {
    const ctx = createTourViewerSession();
    const { reset } = creatorWork(ctx);
    const calls = quietArchiveOpenCalls();
    const resetFinishStep = vi.spyOn(calls, "resetFinishStep");
    const dom = openAnotherTour(ctx, calls);
    await vi.waitFor(() => expect(dom.openButton.disabled).toBe(false));
    // The creator's step (the code in hand, the book) is not reset.
    expect(resetFinishStep).not.toHaveBeenCalled();
    expect(ctx.tourDocument.entries()).toHaveLength(1);
    expect(ctx.placementNote).toBe("1 object placed");
    expect(reset).not.toHaveBeenCalled();
  });

  // The other half, which no test held before: a CLOSING tour's work must
  // not reach the next tour's zip (M4 review #1, M5 review #9).
  it("clears a closing tour's work", async () => {
    const ctx = createTourViewerSession();
    ctx.session = openTour();
    const { reset } = creatorWork(ctx);
    const generation = ctx.mintGeneration;
    const calls = quietArchiveOpenCalls();
    const resetFinishStep = vi.spyOn(calls, "resetFinishStep");
    const dom = openAnotherTour(ctx, calls);
    await vi.waitFor(() => expect(dom.openButton.disabled).toBe(false));
    // The creator's step is reset: the code in hand and the book go
    // (`creator-setup.ts`, whose own test holds that).
    expect(resetFinishStep).toHaveBeenCalledOnce();
    expect(ctx.mintGeneration).toBe(generation + 1);
    expect(ctx.tourDocument.entries()).toEqual([]);
    expect(ctx.placementNote).toBeNull();
    expect(reset).toHaveBeenCalledOnce();
  });

  // Why: the teardown's calls dispose three.js objects, voices and sheets,
  // and any of them can throw. The closing session was let go only at the
  // end, so a throw left it current: every later reader of the session
  // (the leave guard, the next open's teardown) saw a tour half torn down.
  it("lets the closing session go before its close steps run, so a throwing one cannot keep it", async () => {
    const ctx = createTourViewerSession();
    const close = vi.fn(() => Promise.resolve());
    ctx.session = { close } as never;
    const calls = quietArchiveOpenCalls();
    let sessionInHook: unknown = "not called";
    vi.spyOn(calls, "stopStations").mockImplementation(() => {
      sessionInHook = ctx.session;
      throw new Error("a disposal failed");
    });
    const resetFinishStep = vi.spyOn(calls, "resetFinishStep");
    ctx.saves = {} as never;
    ctx.placement = { kind: "placing" } as never;
    const dom = openAnotherTour(ctx, calls);
    await vi.waitFor(() => expect(dom.openButton.disabled).toBe(false));
    expect(sessionInHook).toBeNull();
    // The rest of the teardown still ran: with the session gone, no later
    // open re-runs it, so a skipped step would leak this tour into the next.
    expect(ctx.saves).toBeNull();
    expect(ctx.placement).toEqual({ kind: "idle" });
    expect(resetFinishStep).toHaveBeenCalled();
    expect(ctx.session).toBeNull();
    // Its archive is closed all the same.
    expect(close).toHaveBeenCalledOnce();
    expect(dom.errorBox.textContent).not.toBe("");
  });
});

describe("opening another tour asks first while the creator's file is unsaved (UI round 1, U2)", () => {
  // Why: replacing the open tour drops its rebuilt file; a creator who says
  // "stay" must keep the tour, its file and an untouched page - no stuck
  // "Opening…" button, no teardown.
  it("a declined question leaves everything as it was", async () => {
    const ctx = createTourViewerSession();
    const close = vi.fn(() => Promise.resolve());
    ctx.session = { close } as never;
    const generation = ctx.openGeneration;
    const calls = quietArchiveOpenCalls();
    calls.confirmLeaveTour = () => false;
    const dom = {
      form: el(),
      linkInput: el(),
      openButton: el(),
      openFileButton: el(),
      fileInput: el(),
      fileAdvice: el(),
      openFileAdviceButton: el(),
      fileStatus: el(),
      tourTrust: el(),
      statsPanel: el(),
      statsHeadline: el(),
      statsDetail: el(),
      errorBox: el(),
      linkStatus: el(),
      gallery: el(),
      storagePanel: el(),
      clearCacheButton: el(),
    };
    dom.openButton.textContent = "Open tour";
    wireArchiveOpen({
      ctx,
      dom: dom as unknown as ArchiveOpenDom,
      cacheStore: undefined,
      corsProxyBaseUrl: "https://proxy.test",
      calls,
      mode: "creator",
    });
    dom.linkInput.value = "https://example.com/other-tour.zip";
    dom.form.fire("submit");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(close).not.toHaveBeenCalled();
    expect(ctx.openGeneration).toBe(generation);
    expect(dom.openButton.textContent).toBe("Open tour");
    expect(dom.openButton.disabled).toBe(false);
  });
});

describe("the store's opening reports an open still in flight", () => {
  // Why: `ctx.session` stays null across an open's teardown and session
  // awaits, so "is a tour open?" read from the session alone misses an
  // open in flight. "Start on this phone now" tapped then would save the
  // empty starter and open it over the tour being opened, which returns
  // superseded: the creator lands on the empty tour. The store's
  // `opening` is what the start question reads besides the session.
  it("is true from the open's start until it settles, while no session is set", async () => {
    const ctx = createTourViewerSession();
    const dom = {
      form: el(),
      linkInput: el(),
      openButton: el(),
      openFileButton: el(),
      fileInput: el(),
      fileAdvice: el(),
      openFileAdviceButton: el(),
      fileStatus: el(),
      tourTrust: el(),
      statsPanel: el(),
      statsHeadline: el(),
      statsDetail: el(),
      errorBox: el(),
      linkStatus: el(),
      gallery: el(),
      storagePanel: el(),
      clearCacheButton: el(),
    };
    const archive = wireArchiveOpen({
      ctx,
      dom: dom as unknown as ArchiveOpenDom,
      cacheStore: undefined,
      corsProxyBaseUrl: "https://proxy.test",
      calls: quietArchiveOpenCalls(),
      mode: "creator",
    });
    expect(selectIsOpening(ctx.store.getState())).toBe(false);
    const open = archive.openLink("https://example.com/a-tour.zip");
    expect(ctx.session).toBeNull();
    expect(selectIsOpening(ctx.store.getState())).toBe(true);
    // The mocked `openTourSession` rejects: the open settles as failed.
    expect((await open).kind).toBe("failed");
    expect(selectIsOpening(ctx.store.getState())).toBe(false);
  });
});
