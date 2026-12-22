/**
 * Why these tests matter: one person has both phones in hand and nobody to
 * ask. What went wrong must be said and kept, and no step may hang.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { phoneAir } from "../../test-support/phone-air";
import { pageMemory, roundOf } from "../../test-support/two-phones-results";
import type { PairingRole } from "./pairing-code";
import {
  createPhonePair,
  probeAddress,
  type PhonePairDeps,
} from "./phone-pair";
import {
  createTwoPhonesStore,
  liveRound,
  setupChanged,
  statusChanged,
} from "./two-phones-store";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** A page's visibility that the test sets. */
function screenOf() {
  const shown: { visibilityState: DocumentVisibilityState } = {
    visibilityState: "visible",
  };
  const doc = Object.assign(new EventTarget(), shown);
  return {
    doc,
    become(state: DocumentVisibilityState) {
      doc.visibilityState = state;
      doc.dispatchEvent(new Event("visibilitychange"));
    },
  };
}

function phoneOf(
  role: PairingRole,
  air = phoneAir(),
  deps: Partial<PhonePairDeps> = {},
) {
  const store = createTwoPhonesStore(pageMemory());
  store.dispatch(setupChanged({ role, network: "hotspot-here" }));
  const screen = screenOf();
  const camera = {
    start: vi.fn(() => Promise.resolve(true)),
    stop: vi.fn(),
  };
  const phone = createPhonePair({
    store,
    camera,
    scan: () => Promise.resolve(),
    keepOffline: () => Promise.resolve(),
    guard: { doc: screen.doc, wakeLock: undefined },
    createLink: air.createLink,
    ...deps,
  });
  return {
    store,
    camera,
    phone,
    screen,
    air,
    state: () => store.getState(),
    round: () => liveRound(store.getState())!,
  };
}

async function linked(ms = 1000) {
  const air = phoneAir();
  const a = phoneOf("offer", air);
  const b = phoneOf("answer", air);
  await a.phone.begin();
  await b.phone.begin();
  expect(await b.phone.use(a.state().pairing.code!)).toBe(true);
  a.phone.scanAnswer();
  expect(await a.phone.use(b.state().pairing.code!)).toBe(true);
  await vi.advanceTimersByTimeAsync(ms);
  return { a, b, air };
}

describe("connecting", () => {
  it("links two phones by the codes they show", async () => {
    const { a, b } = await linked();
    for (const { round, state, camera } of [a, b]) {
      expect(round()).toMatchObject({
        camera: "allowed",
        link: { state: "open" },
        firstBackMs: expect.any(Number),
      });
      expect(state().pairing.phase).toBe("over");
      // AR needs the camera afterwards.
      expect(camera.stop).toHaveBeenCalled();
    }
  });

  // Why this test matters: the order decides which addresses the browser
  // gives away; without the camera the hotspot's own may be missing.
  it("asks for the camera first, unless the check is without it", async () => {
    const a = phoneOf("offer");
    a.camera.start.mockImplementation(() => {
      expect(a.state().pairing.phase).toBe("making");
      return Promise.resolve(false);
    });
    await a.phone.begin();
    expect(a.round().camera).toBe("refused");
    expect(a.state().pairing).toEqual({ phase: "show", code: "OFFER" });
    a.store.dispatch(setupChanged({ change: "no-camera" }));
    await a.phone.begin();
    expect(a.round().camera).toBe("not asked");
    expect(a.camera.start).toHaveBeenCalledOnce();
    expect(a.state().rounds.map((r) => r.link.state)).toEqual([
      "closed",
      "new",
    ]);
  });

  it("says that a code is wrong once and goes on scanning", async () => {
    const taken: boolean[] = [];
    const b = phoneOf("answer", phoneAir(), {
      async scan(onText) {
        for (const text of ["MENU", "MENU", "OFFER"]) {
          taken.push(await onText(text));
        }
      },
    });
    const errors = new Set<object>();
    b.store.subscribe(() => {
      const { status } = b.state();
      if (status.state === "error") errors.add(status);
    });
    await b.phone.begin();
    await vi.advanceTimersByTimeAsync(10);
    expect(taken).toEqual([false, false, true]);
    expect([...errors]).toEqual([
      { state: "error", text: "This is not a code of this page." },
    ]);
    expect(b.state().pairing).toEqual({ phase: "show", code: "ANSWER" });
    expect(b.state().status.state).toBe("idle");
  });

  // Why this test matters: whether the link is open is the answer the
  // person came for. A link that is gone may not be called open.
  it("does not call a link open that was lost before a message came back", async () => {
    const { a, air } = await linked(0);
    air.all("failed");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(a.round()).toMatchObject({
      link: { state: "failed" },
      firstBackMs: null,
    });
    expect(a.state().status).toEqual({
      text: "The link was lost.",
      state: "error",
    });
  });

  it("ends the try when the link fails, and can start over", async () => {
    const a = phoneOf("offer");
    await a.phone.begin();
    a.air.all("failed");
    expect(a.state().pairing.phase).toBe("over");
    await a.phone.begin();
    expect(a.state().pairing.phase).toBe("show");
  });

  // Why this test matters: a screen held on after the try is over empties the
  // battery the next tries need.
  it("lets the screen sleep again when the link fails", async () => {
    const release = vi.fn(() => Promise.resolve());
    const a = phoneOf("offer", phoneAir(), {
      guard: {
        doc: screenOf().doc,
        wakeLock: {
          request: () =>
            Promise.resolve({ release, addEventListener: vi.fn() }),
        },
      },
    });
    await a.phone.begin();
    expect(release).not.toHaveBeenCalled();
    a.air.all("failed");
    expect(release).toHaveBeenCalledOnce();
  });

  // Why this test matters: a browser without such links throws at once; the
  // button would do nothing and say nothing.
  it("says so when the browser cannot make a link at all", async () => {
    const a = phoneOf("offer", phoneAir(), {
      createLink: () => {
        throw new Error("No links in this browser.");
      },
    });
    await a.phone.begin();
    expect(a.state()).toMatchObject({
      pairing: { phase: "idle" },
      status: { state: "error" },
      failures: [{ message: "No links in this browser." }],
    });
  });

  // Why this test matters: the browser's question for the camera may stand
  // for long, and step 2 can be changed behind it. The round is written down
  // with the choice it began with.
  it("keeps the role it began with", async () => {
    const a = phoneOf("offer");
    a.camera.start.mockImplementation(() => {
      a.store.dispatch(setupChanged({ role: "answer" }));
      return Promise.resolve(true);
    });
    await a.phone.begin();
    expect(a.state().pairing).toEqual({ phase: "show", code: "OFFER" });
  });

  // Why this test matters: the scanning phone needs its camera no more once
  // it shows its own code, and AR needs it afterwards.
  it("lets go of the camera while the second code is shown", async () => {
    const b = phoneOf("answer");
    await b.phone.begin();
    expect(b.camera.stop).not.toHaveBeenCalled();
    await b.phone.use("OFFER");
    expect(b.state().pairing.phase).toBe("show");
    expect(b.camera.stop).toHaveBeenCalledOnce();
  });

  it("says and keeps what went wrong while the code was made", async () => {
    const { createLink } = phoneAir();
    const a = phoneOf("offer", phoneAir(), {
      createLink: (deps) => ({
        ...createLink(deps),
        invite: () => Promise.reject(new Error("No link here.")),
      }),
    });
    await a.phone.begin();
    expect(a.state()).toMatchObject({
      pairing: { phase: "idle" },
      status: { state: "error", text: "It did not work: No link here." },
      failures: [{ message: "No link here." }],
    });
  });
});

describe("counting", () => {
  it("counts on both phones after a press on one", async () => {
    const { a, b } = await linked();
    const counting = a.phone.count(10_000);
    await vi.advanceTimersByTimeAsync(5000);
    expect(b.state()).toMatchObject({
      step: "count",
      status: { state: "busy" },
    });
    await vi.advanceTimersByTimeAsync(15_000);
    await counting;
    const numbers = { sent: 50, lost: 0, received: 50 };
    expect(a.round().counts).toMatchObject([{ startedHere: true, numbers }]);
    expect(b.round().counts).toMatchObject([{ startedHere: false, numbers }]);
    expect(a.state().status.state).toBe("done");
  });

  // Why this test matters: both phones may be pressed, or one still looks
  // after its lock. It would count nothing and report "0 received, 0 missed".
  it("joins later when it was busy at the first message", async () => {
    const { a, b } = await linked();
    const looking = b.phone.lock(10_000);
    const counting = a.phone.count(10_000);
    await vi.advanceTimersByTimeAsync(4000);
    b.phone.stop();
    await looking;
    await vi.advanceTimersByTimeAsync(20_000);
    await counting;
    const [joined] = b.round().counts;
    expect(joined).toMatchObject({ startedHere: false, endedEarly: false });
    expect(joined!.numbers.received).toBeGreaterThan(25);
    expect(joined!.numbers.missed).toBe(0);
    // It ends with the run it joined, not a whole time later.
    expect(joined!.plannedMs).toBeLessThanOrEqual(6000);
  });

  // Why this test matters: how long this phone counts comes from the other
  // one. A damaged message must not keep it busy for days.
  it("counts no longer than the page offers, whatever it is asked for", async () => {
    const { a, b } = await linked();
    void a.phone.count(1e12);
    await vi.advanceTimersByTimeAsync(1000);
    expect(b.state().status.state).toBe("busy");
    a.phone.stop();
    await vi.advanceTimersByTimeAsync(610_000);
    expect(b.round().counts).toMatchObject([
      { plannedMs: 600_000, endedEarly: false },
    ]);
  });

  // Why this test matters: both actions abort the count and keep its numbers,
  // but only losing the link is an error.
  it("distinguishes Stop from a link failure during a count", async () => {
    const { a, air } = await linked();
    const stopped = a.phone.count(10_000);
    await vi.advanceTimersByTimeAsync(1000);
    a.phone.stop();
    await vi.advanceTimersByTimeAsync(5000);
    await stopped;
    expect(a.state().status).toEqual({ text: "Ended early.", state: "done" });
    await vi.advanceTimersByTimeAsync(15_000);
    const counting = a.phone.count(600_000);
    await vi.advanceTimersByTimeAsync(2000);
    air.all("failed");
    await vi.advanceTimersByTimeAsync(5000);
    await counting;
    expect(a.round().counts).toMatchObject([
      { endedEarly: true },
      { endedEarly: true },
    ]);
    expect(a.state().status).toEqual({
      text: "The link was lost.",
      state: "error",
    });
  });

  // Why this test matters: a later failure can make a completed count
  // look as though it failed too.
  it("keeps the finished count readable when the link fails later", async () => {
    const { a, air } = await linked();
    const counting = a.phone.count(10_000);
    await vi.advanceTimersByTimeAsync(15_000);
    await counting;
    expect(a.round().counts).toMatchObject([{ endedEarly: false }]);
    air.all("failed");
    expect(a.round().link.state).toBe("failed");
    expect(a.state().status).toEqual({
      text: "Done.",
      state: "done",
      countDone: true,
    });
  });

  // Why this test matters: the words on the page may be reworded at any time.
  // What a later loss of the link does rests on the flag, not on them.
  it.each([
    [{ text: "All counted.", countDone: true as const }, "All counted."],
    [{ text: "Done." }, "The link was lost."],
  ])("decides by the flag, not the words: %j", async (words, shown) => {
    const { a, air } = await linked();
    a.store.dispatch(statusChanged({ state: "done", ...words }));
    air.all("failed");
    expect(a.state().status.text).toBe(shown);
  });
});

describe("locking", () => {
  it("measures how long the link needs after the unlock", async () => {
    const { a } = await linked();
    const locking = a.phone.lock(10_000);
    a.screen.become("hidden");
    await vi.advanceTimersByTimeAsync(11_000);
    a.screen.become("visible");
    await vi.advanceTimersByTimeAsync(1000);
    await locking;
    expect(a.round().locks).toMatchObject([
      { plannedMs: 10_000, hiddenMs: 11_000, stateAfter: "open" },
    ]);
    expect(a.round().locks[0]!.backAfterMs).toBeLessThan(500);
  });

  it("does not wait for a link that failed meanwhile", async () => {
    const { a, air } = await linked();
    const locking = a.phone.lock(10_000);
    a.screen.become("hidden");
    await vi.advanceTimersByTimeAsync(30_000);
    air.all("failed");
    a.screen.become("visible");
    await vi.advanceTimersByTimeAsync(10);
    await locking;
    expect(a.round().locks).toMatchObject([
      { hiddenMs: 30_000, backAfterMs: null, stateAfter: "failed" },
    ]);
  });

  // Why this test matters: Stop would be written down as a link that did not
  // come back, which is the one answer this step is for.
  it("keeps nothing of a look that the person stopped", async () => {
    const { a, air } = await linked();
    air.all("broken");
    const locking = a.phone.lock(10_000);
    a.screen.become("hidden");
    await vi.advanceTimersByTimeAsync(11_000);
    a.screen.become("visible");
    await vi.advanceTimersByTimeAsync(1000);
    a.phone.stop();
    await vi.advanceTimersByTimeAsync(1000);
    await locking;
    expect(a.round().locks).toEqual([]);
    expect(a.state().status.text).toContain("Stopped");
  });

  // Why this test matters: unlike Stop, a lost link is what this step
  // looks for.
  it("keeps the look that a lost link ended", async () => {
    const { a, air } = await linked();
    air.all("broken");
    const locking = a.phone.lock(10_000);
    a.screen.become("hidden");
    await vi.advanceTimersByTimeAsync(11_000);
    a.screen.become("visible");
    await vi.advanceTimersByTimeAsync(1000);
    air.all("failed");
    await vi.advanceTimersByTimeAsync(1000);
    await locking;
    expect(a.round().locks).toMatchObject([
      { backAfterMs: null, stateAfter: "failed" },
    ]);
    expect(a.state().status.text).toContain("Hidden for 11 s");
  });

  // Why this test matters: a lost link is an answer about the network,
  // and the person must not think the lock was missed.
  it("says so when the link was lost before the lock", async () => {
    const { a, air } = await linked();
    const locking = a.phone.lock(10_000);
    air.all("failed");
    await locking;
    expect(a.state().status.text).toContain("The link was lost");
    expect(a.round().locks).toEqual([]);
  });

  it("says so when the phone was never locked", async () => {
    const { a } = await linked();
    const locking = a.phone.lock(10_000);
    await vi.advanceTimersByTimeAsync(61_000);
    await locking;
    expect(a.state().status.text).toContain("The screen was not locked.");
    expect(a.round().locks).toEqual([]);
  });

  // Why this test matters: Stop is the person's choice. As a failure in
  // the file it would be read as a fault of the phone.
  it("says nothing of an error when Stop is pressed before the lock", async () => {
    const { a } = await linked();
    const locking = a.phone.lock(10_000);
    a.phone.stop();
    await locking;
    expect(a.state()).toMatchObject({
      status: { text: "Stopped. Nothing was kept.", state: "done" },
      failures: [],
    });
    expect(a.round().locks).toEqual([]);
  });
});

describe("preparing", () => {
  it("keeps the reason when the page could not be kept", async () => {
    const a = phoneOf("offer", phoneAir(), {
      keepOffline: () => Promise.reject(new Error("No internet.")),
    });
    await a.phone.prepare();
    expect(a.state()).toMatchObject({
      preparations: [{ camera: "allowed", notKept: "No internet." }],
      status: { state: "error" },
    });
  });
});

describe("asking the local network", () => {
  it.each([
    [["192.168.43.1"], ["10.1.2.3"], "10.1.2.3"],
    [["192.168.43.77"], [], "192.168.43.1"],
    [["abc.local"], [], null],
  ])("own %j and theirs %j give %j", (own, theirs, address) => {
    expect(probeAddress(roundOf({ own, theirs }))).toBe(address);
  });

  it("keeps what came of it", async () => {
    const probe = vi.fn((address: string) =>
      Promise.resolve({ address, outcome: "refused", ms: 5, permissions: {} }),
    );
    const a = phoneOf("offer", phoneAir(), { probe });
    await a.phone.begin();
    a.air.all("failed");
    await a.phone.probe();
    expect(a.round().probe).toMatchObject({ address: "192.168.43.7" });
  });
});
