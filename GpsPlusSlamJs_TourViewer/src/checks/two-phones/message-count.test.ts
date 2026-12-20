import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { createMessageCount } from "./message-count";

const INTERVAL = 200;

describe("createMessageCount", () => {
  // Why this test matters: these numbers decide whether two phones can play
  // together. A message without an echo is a lost one, also the last ones.
  it("counts what came back, what did not, and how long it took", () => {
    const count = createMessageCount(INTERVAL, 0);
    for (let n = 0; n < 10; n += 1) expect(count.sending(n * 200)).toBe(n);
    for (const n of [0, 1, 2, 4, 5, 6, 7]) count.echoed(n, n * 200 + 20 + n);
    expect(count.result(2000)).toMatchObject({
      sent: 10,
      answered: 7,
      lost: 3,
      lostPercent: 30,
      roundTripMs: { min: 20, median: 24, p95: 27, max: 27 },
    });
  });

  // Why this test matters: no echo at all must not read as a quick link.
  it("gives no round trip when nothing came back", () => {
    const count = createMessageCount(INTERVAL, 0);
    count.sending(0);
    expect(count.result(5000)).toMatchObject({
      answered: 0,
      lostPercent: 100,
      roundTripMs: null,
      longestSilenceMs: 5000,
    });
    expect(createMessageCount(INTERVAL, 0).result(0).lostPercent).toBe(0);
  });

  // Why this test matters: a doubled echo would hide a lost message.
  it("counts a repeated echo once and an unknown one not at all", () => {
    const count = createMessageCount(INTERVAL, 0);
    count.sending(0);
    count.echoed(0, 10);
    count.echoed(0, 90);
    count.echoed(7, 90);
    expect(count.result(100)).toMatchObject({
      answered: 1,
      lost: 0,
      roundTripMs: { max: 10 },
    });
  });

  // Why this test matters: a link that breaks in the middle loses the rest
  // of the other phone's messages, and no later message tells of them.
  it("misses the other phone's messages after a break, not those it cannot have sent yet", () => {
    const heard = (until: number, at: number) => {
      const count = createMessageCount(INTERVAL, 0);
      for (let n = 0; n < until; n += 1) {
        if (n !== 3) count.received("a", n, 50, n * 200);
      }
      return count.result(at);
    };
    expect(heard(50, 13_000)).toMatchObject({ received: 49, missed: 1 });
    expect(heard(20, 13_000)).toMatchObject({ received: 19, missed: 31 });
    // The other phone started late: the rest is still to come.
    expect(heard(20, 4000)).toMatchObject({ received: 19, missed: 1 });
  });

  // Why this test matters: a pause of seconds stops a game although few
  // messages are lost in it.
  it("finds the longest silence, also at the start", () => {
    const count = createMessageCount(INTERVAL, 1000);
    count.received("a", 0, 3, 1800);
    count.received("a", 1, 3, 2000);
    expect(count.result(2100).longestSilenceMs).toBe(800);
  });

  // Why this test matters: the two halves must add up in any order of echoes.
  it("always adds up", () => {
    fc.assert(
      fc.property(
        fc.array(fc.option(fc.integer({ min: 1, max: 5000 })), {
          maxLength: 60,
        }),
        (echoes) => {
          const count = createMessageCount(INTERVAL, 0);
          echoes.forEach((_, n) => count.sending(n * INTERVAL));
          echoes.forEach((ms, n) => {
            if (ms !== null) count.echoed(n, n * INTERVAL + ms);
          });
          const r = count.result(60_000);
          expect(r.answered + r.lost).toBe(r.sent);
          expect(r.answered).toBe(echoes.filter((e) => e !== null).length);
        },
      ),
    );
  });
});
