import { describe, expect, it } from "vitest";

import { renewSpacing, runRound, Stillness } from "./round-loop.js";

/** A trainer whose steps take `stepMs` each on a clock of its own. */
function bed(stepMs: number) {
  let clock = 0;
  let iter = 0;
  const stillness = new Stillness();
  const renewals: number[] = [];
  let atBreath: () => void = () => {};
  let inRenewal: () => void = () => {};
  const run = (until: number, renewMs = 0) =>
    runRound(
      {
        get iter() {
          return iter;
        },
        stepOnce: () => {
          iter++;
          clock += stepMs;
        },
        done: () => Promise.resolve(),
      },
      until,
      {
        ...{ now: () => clock, stillness, onStep: () => {} },
        renew: (step) => {
          renewals.push(step);
          clock += renewMs;
          inRenewal();
          return Promise.resolve();
        },
        tend: () => Promise.resolve(),
        breathe: () => {
          atBreath();
          return Promise.resolve();
        },
      },
    );
  return {
    ...{ stillness, renewals, run },
    iter: () => iter,
    pass: (ms: number) => (clock += ms),
    onBreath: (f: () => void) => (atBreath = f),
    onRenewal: (f: () => void) => (inRenewal = f),
  };
}

describe("runRound", () => {
  // Why this test matters: training and the view share one graphics card; a
  // step made while a finger is down is a picture that comes late.
  it("makes no step while the view moves, and goes on when it rests", async () => {
    const b = bed(10);
    let paused = false;
    b.onBreath(() => {
      if (paused || b.iter() < 50) return;
      paused = true;
      b.stillness.set(true);
    });
    const round = b.run(200);
    for (let i = 0; i < 500; i++) await Promise.resolve();
    const held = b.iter();
    expect(held).toBeGreaterThanOrEqual(50);
    expect(held).toBeLessThan(200);
    b.pass(3000);
    b.stillness.set(false);
    const speed = await round;
    expect(b.iter()).toBe(200);
    expect(speed.moving).toEqual({ steps: 0, s: 3 });
    // The pause must not make training look slow.
    expect(speed.rest.steps / speed.rest.s).toBeCloseTo(100, 5);
  });

  // Why this test matters: this is how the person sees it get sharper; and
  // what ends a round is shown by the round itself.
  it("renews the splat about every 500 steps, not right before the end", async () => {
    const b = bed(1);
    await b.run(1900);
    expect(b.renewals).toHaveLength(3);
    b.renewals.forEach((step, i) => {
      expect(step).toBeGreaterThanOrEqual((i + 1) * 500);
      expect(step).toBeLessThan((i + 1) * 500 + 100);
    });
  });

  // Why this test matters: on a slow phone a renewal every 500 steps could
  // take as long as the training.
  it("renews less often where a renewal takes long", async () => {
    expect(renewSpacing(0.2, 25)).toBe(500);
    expect(renewSpacing(20, 25)).toBe(2000);
    const b = bed(10);
    await b.run(3000, 50_000);
    expect(b.renewals).toHaveLength(1);
  });

  // Why this test matters: a renewal waits until the view rests. Counted as
  // its cost, one long look round ended the renewals of the whole round.
  it("does not hold a look round against the renewals or the speed", async () => {
    const b = bed(10);
    b.onRenewal(() => {
      b.stillness.set(true);
      b.pass(60_000);
      b.stillness.set(false);
    });
    const { rest, moving } = await b.run(1900, 100);
    expect(b.renewals).toHaveLength(3);
    expect(rest.s).toBeCloseTo(19, 5);
    expect(moving.s).toBe(0);
  });
});

function paced(share?: number) {
  const stillness = new Stillness();
  if (share !== undefined) stillness.pace(share);
  let ms = 0;
  const order: string[] = [];
  const t = {
    iter: 0,
    stepOnce() {
      this.iter++;
      ms += 60;
      order.push("submit");
    },
    done: () =>
      Promise.resolve()
        .then(() => {})
        .then(() => {
          order.push("done");
        }),
  };
  const round = runRound(t, 4, {
    now: () => ms,
    stillness,
    onStep: () => order.push("report"),
    wait: (delay: number) => {
      ms += delay;
      return Promise.resolve();
    },
    breathe: () => Promise.resolve(),
    renew: () => Promise.resolve(),
    tend: () => Promise.resolve(),
  });
  return { round, order, stillness, t, time: () => ms };
}

// Why this test matters: another queued batch would fill the idle interval.
it("waits for one batch at a time at fractional shares", async () => {
  for (const share of [0.25, 0.5, 0.75]) {
    const b = paced(share);
    await b.round;
    expect(240 / b.time()).toBeCloseTo(share);
    expect(b.order).toEqual(
      Array<string[]>(4).fill(["submit", "done", "report"]).flat(),
    );
  }
});

// Why this test matters: the control parts must have no training load.
it("holds zero through a view change and releases at full pace", async () => {
  const b = paced(0);
  b.stillness.set(true);
  b.stillness.set(false);
  await Promise.resolve();
  await Promise.resolve();
  expect(b.t.iter).toBe(0);
  b.stillness.pace(1);
  await b.round;
  expect(b.time()).toBe(240);
});

// Why this test matters: a share that is no share would stop the training or
// make its rests endless.
it("ignores a pace that is not a share", () => {
  const stillness = new Stillness();
  stillness.pace(0.5);
  for (const wrong of [Number.NaN, Infinity, -0.1, 1.1]) stillness.pace(wrong);
  expect(stillness.share).toBe(0.5);
});

// Why this test matters: normal training must retain its two-batch pipeline.
it("keeps the original call order without a pace message", async () => {
  const b = paced();
  await b.round;
  expect(b.stillness.share).toBe(1);
  expect(b.order).toEqual(
    Array<string[]>(4).fill(["submit", "report", "done"]).flat(),
  );
});
