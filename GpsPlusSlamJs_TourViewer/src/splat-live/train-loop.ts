/**
 * The training loop of a run: batches of steps that keep the graphics card
 * busy, none at all while the person moves the view (one card does both) or
 * has paused it, and a renewal of the shown splat about every 500 steps, less
 * often where a renewal takes long. What touches the card and the clock comes
 * in.
 *
 * @see train-loop.ts.md
 */

import { SETTLE_STEPS } from "./run-plan.js";

/** The parts of the trainer the loop drives. */
export interface Steps {
  readonly iter: number;
  stepOnce(): void;
  /** Resolves once the card has done everything asked of it so far. */
  done(): Promise<unknown>;
}

/** Why the training rests: a finger on the view, "Pause", or a share of 0.
 *  Each holds alone, and ending one never ends another. */
export class Stillness {
  private finger = false;
  private paused = false;
  private fraction = 1;
  private waiting: (() => void)[] = [];
  /** Hears each change, before those who wait go on. */
  onChange: (resting: boolean) => void = () => {};

  get share(): number {
    return this.fraction;
  }
  get resting(): boolean {
    return this.finger || this.stopped;
  }
  /** Rests for longer than a look round. */
  get stopped(): boolean {
    return this.paused || this.fraction === 0;
  }
  move(moving: boolean): void {
    this.change(() => (this.finger = moving));
  }
  pause(paused: boolean): void {
    this.change(() => (this.paused = paused));
  }
  pace(share: number): void {
    if (!Number.isFinite(share) || share < 0 || share > 1) return;
    this.change(() => (this.fraction = share));
  }
  private change(make: () => void): void {
    const was = this.resting;
    make();
    const { resting } = this;
    if (was === resting) return;
    this.onChange(resting);
    if (resting) return;
    const go = this.waiting;
    this.waiting = [];
    for (const f of go) f();
  }
  /** Resolves when nothing holds the training, at once where nothing does. */
  still(): Promise<void> {
    return this.resting
      ? new Promise((resolve) => this.waiting.push(resolve))
      : Promise.resolve();
  }
}

/** Steps of a run, the seconds they took, and those it rested. Renewals count
 *  as neither: theirs are told apart. */
export interface RunSpeed {
  readonly steps: number;
  readonly s: number;
  readonly restedS: number;
  /** Absent in a run stored by an older page. */
  readonly renewedS?: number;
}

export interface LoopDeps {
  readonly now: () => number;
  /** The step the run ends at. It may come closer while the run rests. */
  readonly until: () => number;
  readonly stillness: Stillness;
  /** After each batch. */
  readonly onStep: (iter: number, stepsPerS: number | null) => void;
  /** Shows the splat as it is now; ends when it is in the picture. */
  readonly renew: (iter: number) => Promise<void>;
  /** The one place where splats are added, moved or removed between steps;
   *  true when that was done, which makes the picture worse for a while. */
  readonly tend: (iter: number) => Promise<boolean>;
  /** Clock for the idle interval. Defaults to a worker timer. */
  readonly wait?: (ms: number) => Promise<void>;
  /** Lets messages in, the one that says the view moves among them. */
  readonly breathe: () => Promise<void>;
}

/** Work asked of the card at once, ms: what a finger waits for at most is
 *  about twice this, because two batches are under way. */
const BATCH_MS = 60;
const MOST_IN_BATCH = 32;
/** Steps between two renewals of the shown splat, at least. */
const RENEW_STEPS = 500;
/** Renewals may take this share of the time. */
const RENEW_SHARE = 0.25;

/** Steps until the next renewal, after one that took `tookS`. */
export function renewSpacing(tookS: number, stepsPerS: number | null): number {
  const slow = (tookS * (stepsPerS ?? 0)) / RENEW_SHARE;
  return Math.max(RENEW_STEPS, Math.ceil(slow));
}

/** Trains until `deps.until()`. Rejects with what a step or a renewal threw. */
export async function train(t: Steps, deps: LoopDeps): Promise<RunSpeed> {
  const { now, stillness, until } = deps;
  const speed = { steps: 0, s: 0, restedS: 0, renewedS: 0 };
  let mark = now();
  const charge = (rested: boolean): void => {
    const at = now();
    speed[rested ? "restedS" : "s"] += Math.max(0, at - mark) / 1000;
    mark = at;
  };
  /** Time of the renewal under way in which the view was still, ms; null
   *  between renewals. One that waits for the view to rest takes no longer. */
  let renewing: number | null = null;
  const chargeRenewal = (rested: boolean): void => {
    const at = now();
    if (renewing !== null && !rested) renewing += at - mark;
    mark = at;
  };
  // The time up to a change belongs to how it was before.
  stillness.onChange = (rests) => {
    if (renewing === null) charge(!rests);
    else chargeRenewal(!rests);
  };
  const perS = (): number | null =>
    speed.s > 0 && speed.steps > 0 ? speed.steps / speed.s : null;

  let batch = 1;
  let spacing = RENEW_STEPS;
  let renewAt = t.iter + spacing;
  let before: Promise<unknown> = Promise.resolve();
  let batchFrom = now();
  try {
    while (t.iter < until()) {
      await deps.breathe();
      if (stillness.resting) {
        await stillness.still();
        batchFrom = now();
        continue;
      }
      const share = stillness.share;
      if (share < 1) {
        // Drain the full-speed pipeline before timing a single batch.
        await before;
        if (stillness.resting || share !== stillness.share) continue;
        batchFrom = now();
      }
      const steps = Math.min(batch, until() - t.iter);
      for (let i = 0; i < steps; i++) t.stepOnce();
      speed.steps += steps;
      const mine = t.done();
      // Two batches under way: the card has work while this one is counted.
      if (share < 1) await mine;
      else await before;
      before = mine;
      const took = now() - batchFrom;
      batchFrom = now();
      const ideal = (steps * BATCH_MS) / Math.max(1, took);
      batch = Math.round(
        Math.min(MOST_IN_BATCH, Math.max(1, batch * 0.6 + ideal * 0.4)),
      );
      deps.onStep(t.iter, perS());
      if (await deps.tend(t.iter)) {
        renewAt = Math.max(renewAt, t.iter + SETTLE_STEPS);
      }
      if (share < 1 && share === stillness.share) {
        const delay = (took * (1 - share)) / share;
        if (deps.wait) await deps.wait(delay);
        else await new Promise<void>((resolve) => setTimeout(resolve, delay));
        batchFrom = now();
      }
      // One just before the end would show nothing the end does not.
      if (t.iter < renewAt || until() - t.iter < spacing / 2) continue;
      await before;
      charge(stillness.resting);
      renewing = 0;
      await deps.renew(t.iter);
      chargeRenewal(stillness.resting);
      speed.renewedS += renewing / 1000;
      spacing = renewSpacing(renewing / 1000, perS());
      renewing = null;
      renewAt = t.iter + spacing;
      batchFrom = now();
    }
    await before;
    charge(stillness.resting);
  } finally {
    stillness.onChange = () => {};
  }
  return speed;
}
