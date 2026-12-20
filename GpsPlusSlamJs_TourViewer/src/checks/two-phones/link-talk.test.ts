import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createLinkTalk, type LinkTalk } from "./link-talk";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** Two ends whose messages take 20 ms, or vanish where `drop` says so. */
function pair(drop: (from: 0 | 1) => boolean = () => false) {
  const asked = [vi.fn(), vi.fn()] as const;
  const sizes: number[] = [];
  const ends: LinkTalk[] = [];
  const end = (me: 0 | 1): LinkTalk =>
    createLinkTalk({
      send(text) {
        sizes.push(text.length);
        if (drop(me)) return;
        setTimeout(() => ends[1 - me]?.hear(text), 20);
      },
      onAsked: asked[me],
      now: () => Date.now(),
    });
  const a = end(0);
  const b = end(1);
  ends.push(a, b);
  return { a, b, asked, sizes };
}

describe("createLinkTalk", () => {
  // Why this test matters: rate and size are the question that is asked,
  // five messages of about 200 bytes a second.
  it("sends five messages of 200 bytes a second and counts the echoes", async () => {
    const { a, sizes } = pair();
    const done = a.count({ ms: 10_000 });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await done).toMatchObject({
      sent: 50,
      answered: 50,
      roundTripMs: { median: 40 },
    });
    expect(sizes).toEqual(Array(100).fill(200));
  });

  // Why this test matters: one person has two phones. The other phone has
  // to count too without a second tap, and must not start over for ever.
  it("asks the other phone once to count as well, both ways counted", async () => {
    const { a, b, asked } = pair();
    const counted: Promise<unknown>[] = [];
    asked[1].mockImplementation((run: string, ms: number) => {
      counted.push(b.count({ ms, run }));
      return true;
    });
    const done = a.count({ ms: 10_000 });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await done).toMatchObject({ received: 50, missed: 0 });
    expect(await Promise.all(counted)).toMatchObject([
      { sent: 50, received: 50, missed: 0 },
    ]);
    expect(asked[0]).not.toHaveBeenCalled();
  });

  // Why this test matters: a message lost on the way there is a loss.
  it("counts what vanished on the way", async () => {
    let i = 0;
    const { a } = pair((from) => from === 0 && i++ % 5 === 0);
    const done = a.count({ ms: 10_000 });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await done).toMatchObject({ sent: 50, lost: 10, lostPercent: 20 });
  });

  // Why this test matters: ten minutes without a sign look like a hang.
  it("tells how far it is", async () => {
    const { a } = pair();
    const seen: number[] = [];
    const done = a.count({ ms: 2000, onProgress: (n) => seen.push(n.sent) });
    await vi.advanceTimersByTimeAsync(10_000);
    await done;
    expect(seen).toEqual([5, 10]);
  });

  // Why this test matters: ten minutes over a dead link are ten minutes
  // of the person's time for nothing.
  it("ends early and keeps the numbers so far", async () => {
    const { a } = pair();
    const stop = new AbortController();
    const done = a.count({ ms: 600_000, signal: stop.signal });
    await vi.advanceTimersByTimeAsync(1900);
    stop.abort();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await done).toMatchObject({ sent: 10, answered: 10 });
  });

  // Why this test matters: after a locked screen only an echo proves that
  // the link still works; its state may say "open" for many seconds.
  it("waits for a sign of life, and gives up", async () => {
    let silent = true;
    const { a, asked } = pair(() => silent);
    const back = a.signOfLife(10_000);
    await vi.advanceTimersByTimeAsync(2900);
    silent = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(await back).toBe(3040);
    expect(asked[1]).not.toHaveBeenCalled();
    silent = true;
    const none = a.signOfLife(5000);
    await vi.advanceTimersByTimeAsync(6000);
    expect(await none).toBeNull();
  });

  // Why this test matters: an echo of a running count comes every 200 ms. It
  // must not hide the one that is waited for, or a link that works is
  // reported as dead.
  it("finds its sign of life beside a running count", async () => {
    const { a } = pair();
    const counting = a.count({ ms: 5000 });
    await vi.advanceTimersByTimeAsync(100);
    const back = a.signOfLife(2000);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await back).toBe(40);
    expect(await counting).toMatchObject({ lost: 0 });
  });

  // Why this test matters: the phone's timers run late after an unlock. An
  // echo after the time is over is no answer "in time".
  it("takes no sign of life that came too late", async () => {
    const { a } = pair();
    const back = a.signOfLife(30);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await back).toBeNull();
  });

  // Why this test matters: the silence is told as a part of the time that was
  // counted; the wait for late echoes is not part of it.
  it("measures the silence only while it counts", async () => {
    let delay = 20;
    const heard: ((text: string) => void)[] = [];
    const a = createLinkTalk({
      send(text) {
        const { run, n, ms } = JSON.parse(text) as Record<string, unknown>;
        const echo = JSON.stringify({ k: "echo", run, n, ms });
        setTimeout(() => heard[0]!(echo), delay);
      },
      onAsked: vi.fn(),
      now: () => Date.now(),
    });
    heard.push((text) => a.hear(text));
    const done = a.count({ ms: 2000 });
    await vi.advanceTimersByTimeAsync(1100);
    delay = 2500;
    await vi.advanceTimersByTimeAsync(10_000);
    // The last quick echo came at 1020 ms, the late ones after 3700 ms.
    expect(await done).toMatchObject({ answered: 10, longestSilenceMs: 980 });
  });

  // Why this test matters: a foreign text must not stop a measurement.
  it("ignores what it cannot read", () => {
    const { a, asked, sizes } = pair();
    for (const text of ["", "{", "null", '{"k":"ping"}']) a.hear(text);
    expect(asked[0]).not.toHaveBeenCalled();
    expect(sizes).toEqual([]);
  });
});
