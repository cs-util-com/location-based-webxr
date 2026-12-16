/**
 * Why these tests matter: the loop is what fills the city around the user.
 * Asked too eagerly it stands between a tap and its answer; stopped too
 * early it leaves a hole in the city until the user moves.
 *
 * @see city-loop.ts.md
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fc from "fast-check";

import { createCityLoop } from "./city-loop.js";
import type { CityPartReply } from "./worker/protocol.js";

const built = (owed: number): CityPartReply => ({
  kind: "built",
  city: { cells: [], owed },
  buildMs: 1,
});

/** A loop over a worker whose replies the test sends itself. */
function harness() {
  let refreshing = false;
  let shown = true;
  const asked: {
    signal: AbortSignal;
    reply: (reply: CityPartReply) => Promise<void>;
    fail: (error: Error) => Promise<void>;
  }[] = [];
  const drawn: number[] = [];
  const errors: unknown[] = [];
  const flush = async (): Promise<void> => {
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  };
  const loop = createCityLoop({
    ask: (signal) =>
      new Promise((resolve, reject) => {
        asked.push({
          signal,
          reply: (reply) => {
            resolve(reply);
            return flush();
          },
          fail: (error) => {
            reject(error);
            return flush();
          },
        });
      }),
    mayAsk: () => !refreshing && shown,
    onBuilt: (reply) => drawn.push(reply.city.owed),
    onFailed: (error) => errors.push(error),
  });
  return {
    loop,
    asked,
    drawn,
    errors,
    setShown: (value: boolean) => (shown = value),
    refresh(running: boolean) {
      refreshing = running;
      loop.busyChanged(running);
    },
  };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("createCityLoop", () => {
  it("asks for one cell at a time until none is owed", async () => {
    const h = harness();
    h.loop.wanted();
    h.loop.wanted();
    expect(h.asked).toHaveLength(1);
    await h.asked[0]!.reply(built(1));
    expect(h.asked).toHaveLength(2);
    await h.asked[1]!.reply(built(0));
    expect(h.asked).toHaveLength(2);
    expect(h.drawn).toEqual([1, 0]);
  });

  it("asks nothing while a refresh runs, and once when it ended", () => {
    const h = harness();
    h.refresh(true);
    h.loop.wanted();
    expect(h.asked).toEqual([]);
    h.refresh(false);
    expect(h.asked).toHaveLength(1);
  });

  // WHY: the reply was planned for the place and the colours of before. Its
  // cell is offered again, because the next request names what is drawn.
  it("drops the reply a refresh overtook and goes on after the refresh", async () => {
    const h = harness();
    h.loop.wanted();
    h.refresh(true);
    expect(h.asked[0]!.signal.aborted).toBe(true);
    await h.asked[0]!.reply(built(3));
    expect(h.drawn).toEqual([]);
    expect(h.asked).toHaveLength(1);
    h.refresh(false);
    await h.asked[1]!.reply(built(0));
    expect(h.drawn).toEqual([0]);
  });

  it("says nothing about a call that failed because a refresh cut it off", async () => {
    const h = harness();
    h.loop.wanted();
    h.refresh(true);
    await h.asked[0]!.fail(new Error("superseded"));
    expect(h.errors).toEqual([]);
  });

  // WHY: a failed load clears the scene. Cells drawn around an empty middle
  // would say that the place was loaded.
  it("asks nothing while nothing is shown", () => {
    const h = harness();
    h.setShown(false);
    h.refresh(true);
    h.refresh(false);
    expect(h.asked).toEqual([]);
  });

  // WHY: a pass the page has given up can still run in the worker when the
  // next one is through. No refresh would end any more and wake the loop.
  it("asks again a little later when the worker is busy for an idle page", async () => {
    const h = harness();
    h.loop.wanted();
    await h.asked[0]!.reply({ kind: "busy" });
    expect(h.asked).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(h.asked).toHaveLength(2);
    expect(h.drawn).toEqual([]);
  });

  it("reports a call that failed and stops until something new is wanted", async () => {
    const h = harness();
    const error = new Error("boom");
    h.loop.wanted();
    await h.asked[0]!.fail(error);
    expect(h.errors).toEqual([error]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(h.asked).toHaveLength(1);
    h.loop.wanted();
    expect(h.asked).toHaveLength(2);
  });

  it("never has two calls out, asks nothing during a refresh, and ends with none owed", async () => {
    // Why this test matters: the three together are the loop's contract, and
    // replies, notices and refreshes come in any order.
    const events = fc.array(
      fc.constantFrom("arrive", "start", "end", "reply", "busy", "drop"),
      { maxLength: 60 },
    );
    await fc.assert(
      fc.asyncProperty(events, async (sequence) => {
        const h = harness();
        let owed = 0;
        let running = false;
        let answered = 0;
        const open = () => h.asked.length > answered;
        const answer = async (kind: string): Promise<void> => {
          const call = h.asked[answered]!;
          answered += 1;
          if (kind === "busy") return call.reply({ kind: "busy" });
          const left = Math.max(0, owed - 1);
          // A reply nobody takes builds a cell the page still lacks.
          if (!call.signal.aborted) owed = left;
          return call.reply(built(left));
        };
        for (const event of sequence) {
          if (event === "arrive") {
            owed += 1;
            h.loop.wanted();
          } else if (event === "start" && !running) {
            h.refresh((running = true));
          } else if (event === "end" && running) {
            h.refresh((running = false));
          } else if (["reply", "busy"].includes(event) && open()) {
            await answer(event);
          }
          const live = h.asked
            .slice(answered)
            .filter(({ signal }) => !signal.aborted);
          expect(live.length).toBeLessThanOrEqual(running ? 0 : 1);
        }
        if (running) h.refresh(false);
        for (let i = 0; i < 200; i += 1) {
          if (open()) await answer("reply");
          else await vi.advanceTimersByTimeAsync(2000);
          if (!open() && owed === 0) break;
        }
        expect(owed).toBe(0);
      }),
    );
  });
});
