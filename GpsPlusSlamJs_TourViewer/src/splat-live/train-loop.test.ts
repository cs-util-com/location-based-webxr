import { describe, expect, it } from "vitest";

import { renewSpacing, Stillness, train } from "./train-loop.js";

/** A trainer whose steps take `stepMs` each on a clock of its own. */
function bed(stepMs: number) {
  let clock = 0;
  let iter = 0;
  const stillness = new Stillness();
  const renewals: number[] = [];
  let atBreath: () => void = () => {};
  let inRenewal: () => void = () => {};
  const run = (
    until: number | (() => number),
    renewMs = 0,
    adds: (step: number) => boolean = () => false,
  ) =>
    train(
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
      {
        ...{ now: () => clock, stillness, onStep: () => {} },
        until: typeof until === "number" ? () => until : until,
        renew: (step) => {
          renewals.push(step);
          clock += renewMs;
          inRenewal();
          return Promise.resolve();
        },
        tend: (step) => Promise.resolve(adds(step)),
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

describe("train", () => {
  // Why this test matters: training and the view share one graphics card; a
  // step made while a finger is down is a picture that comes late.
  it("makes no step while the view moves, and goes on when it rests", async () => {
    const b = bed(10);
    let paused = false;
    b.onBreath(() => {
      if (paused || b.iter() < 50) return;
      paused = true;
      b.stillness.move(true);
    });
    const run = b.run(200);
    for (let i = 0; i < 500; i++) await Promise.resolve();
    const held = b.iter();
    expect(held).toBeGreaterThanOrEqual(50);
    expect(held).toBeLessThan(200);
    b.pass(3000);
    b.stillness.move(false);
    const speed = await run;
    expect(b.iter()).toBe(200);
    expect(speed.restedS).toBe(3);
    // The rest must not make training look slow.
    expect(speed.steps / speed.s).toBeCloseTo(100, 5);
  });

  // Why this test matters: this is how the person sees it get sharper; and
  // the end is shown by the run itself.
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
  // its cost, one long look round ended the renewals of the whole run.
  it("does not hold a look round against the renewals or the speed", async () => {
    const b = bed(10);
    b.onRenewal(() => {
      b.stillness.move(true);
      b.pass(60_000);
      b.stillness.move(false);
    });
    const { s, restedS, renewedS } = await b.run(1900, 100);
    expect(b.renewals).toHaveLength(3);
    expect(s).toBeCloseTo(19, 5);
    expect(restedS).toBe(0);
    // What the renewals themselves took is told apart: a longer run pays it too.
    expect(renewedS).toBeCloseTo(0.3, 5);
  });

  // Why this test matters: just after splats were added the picture is clearly
  // worse. Shown then, the splat would seem to break after minutes of waiting.
  it("shows no renewal within 300 steps after splats were added", async () => {
    for (const every of [400, 1000, 1250]) {
      const b = bed(1);
      const added: number[] = [];
      await b.run(6000, 0, (step) => {
        if (step - (added.at(-1) ?? 0) < every) return false;
        added.push(step);
        return true;
      });
      expect(added.length).toBeGreaterThan(3);
      expect(b.renewals.length).toBeGreaterThan(3);
      for (const shown of b.renewals) {
        const last = added.filter((step) => step <= shown).at(-1) ?? -Infinity;
        expect(shown - last).toBeGreaterThanOrEqual(300);
      }
    }
  });

  // Why this test matters: "Good enough" moves the end closer while the run is
  // held; the loop must not go on to the end it began with.
  it("ends at an end that came closer while it was paused", async () => {
    const b = bed(1);
    let end = 5000;
    b.onBreath(() => {
      if (b.iter() > 1000 && end === 5000) b.stillness.pause(true);
    });
    const run = b.run(() => end);
    for (let i = 0; i < 5000; i++) await Promise.resolve();
    const held = b.iter();
    expect(held).toBeLessThan(1100);
    end = held + 300;
    b.stillness.pause(false);
    await run;
    expect(b.iter()).toBe(held + 300);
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
  const run = train(t, {
    until: () => 4,
    now: () => ms,
    stillness,
    onStep: () => order.push("report"),
    wait: (delay: number) => {
      ms += delay;
      return Promise.resolve();
    },
    breathe: () => Promise.resolve(),
    renew: () => Promise.resolve(),
    tend: () => Promise.resolve(false),
  });
  return { run, order, stillness, t, time: () => ms };
}

// Why this test matters: another queued batch would fill the idle interval.
it("waits for one batch at a time at fractional shares", async () => {
  for (const share of [0.25, 0.5, 0.75]) {
    const b = paced(share);
    await b.run;
    expect(240 / b.time()).toBeCloseTo(share);
    expect(b.order).toEqual(
      Array<string[]>(4).fill(["submit", "done", "report"]).flat(),
    );
  }
});

// Why this test matters: the control parts must have no training load.
it("holds zero through a view change and releases at full pace", async () => {
  const b = paced(0);
  b.stillness.move(true);
  b.stillness.move(false);
  await Promise.resolve();
  await Promise.resolve();
  expect(b.t.iter).toBe(0);
  b.stillness.pace(1);
  await b.run;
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
  await b.run;
  expect(b.stillness.share).toBe(1);
  expect(b.order).toEqual(
    Array<string[]>(4).fill(["submit", "report", "done"]).flat(),
  );
});
