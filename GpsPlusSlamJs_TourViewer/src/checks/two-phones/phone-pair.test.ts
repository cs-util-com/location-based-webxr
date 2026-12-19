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

async function linked() {
  const air = phoneAir();
  const a = phoneOf("offer", air);
  const b = phoneOf("answer", air);
  await a.phone.begin();
  await b.phone.begin();
  expect(await b.phone.use(a.state().pairing.code!)).toBe(true);
  a.phone.scanAnswer();
  expect(await a.phone.use(b.state().pairing.code!)).toBe(true);
  await vi.advanceTimersByTimeAsync(1000);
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

  it("ends the try when the link fails, and can start over", async () => {
    const a = phoneOf("offer");
    await a.phone.begin();
    a.air.all("failed");
    expect(a.state().pairing.phase).toBe("over");
    await a.phone.begin();
    expect(a.state().pairing.phase).toBe("show");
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

  it("ends at once when the link fails, and keeps the numbers", async () => {
    const { a, air } = await linked();
    const counting = a.phone.count(600_000);
    await vi.advanceTimersByTimeAsync(2000);
    air.all("failed");
    await vi.advanceTimersByTimeAsync(5000);
    await counting;
    expect(a.round().counts).toMatchObject([{ endedEarly: true }]);
    expect(a.state().status.text).toContain("Ended early");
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

  it("says so when the phone was never locked", async () => {
    const { a } = await linked();
    const locking = a.phone.lock(10_000);
    a.phone.stop();
    await locking;
    expect(a.state().status.text).toContain("The screen was not locked.");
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
