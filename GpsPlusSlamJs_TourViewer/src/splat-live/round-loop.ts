/**
 * The training loop of one round: batches of steps that keep the graphics card
 * busy, none at all while the person moves the view (one card does both), and
 * a renewal of the shown splat about every 500 steps, less often where a
 * renewal takes long. What touches the card and the clock comes in.
 *
 * @see round-loop.ts.md
 */

/** The parts of the trainer the loop drives. */
export interface Steps {
  readonly iter: number;
  stepOnce(): void;
  /** Resolves once the card has done everything asked of it so far. */
  done(): Promise<unknown>;
}

/** Whether the person moves the view. */
export class Stillness {
  private held = false;
  private fraction = 1;
  get share(): number {
    return this.fraction;
  }
  pace(share: number): void {
    if (!Number.isFinite(share) || share < 0 || share > 1) return;
    const was = this.moving;
    this.fraction = share;
    this.changed(was);
  }
  private waiting: (() => void)[] = [];
  /** Hears each change, before those who wait go on. */
  onChange: (moving: boolean) => void = () => {};

  get moving(): boolean {
    return this.held || this.fraction === 0;
  }
  set(moving: boolean): void {
    const was = this.moving;
    this.held = moving;
    this.changed(was);
  }
  private changed(was: boolean): void {
    const moving = this.moving;
    if (was === moving) return;
    this.onChange(moving);
    if (moving) return;
    const go = this.waiting;
    this.waiting = [];
    for (const f of go) f();
  }
  /** Resolves when nobody moves the view, at once where nobody does. */
  still(): Promise<void> {
    return this.moving
      ? new Promise((resolve) => this.waiting.push(resolve))
      : Promise.resolve();
  }
}

/** Steps and seconds of a round, at rest and while the view moved. Renewals
 *  count as neither. */
export interface RoundSpeed {
  readonly rest: { readonly steps: number; readonly s: number };
  readonly moving: { readonly steps: number; readonly s: number };
}

export interface LoopDeps {
  readonly now: () => number;
  readonly stillness: Stillness;
  /** After each batch. */
  readonly onStep: (iter: number, stepsPerS: number | null) => void;
  /** Shows the splat as it is now; ends when it is in the picture. */
  readonly renew: (iter: number) => Promise<void>;
  /** The one place where splats are added, moved or removed between steps. */
  readonly tend: (iter: number) => Promise<void>;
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

/** Trains until step `until`. Rejects with what a step or a renewal threw. */
export async function runRound(
  t: Steps,
  until: number,
  deps: LoopDeps,
): Promise<RoundSpeed> {
  const { now, stillness } = deps;
  const rest = { steps: 0, s: 0 };
  const moving = { steps: 0, s: 0 };
  let mark = now();
  const charge = (to: typeof rest): void => {
    const at = now();
    to.s += Math.max(0, at - mark) / 1000;
    mark = at;
  };
  /** Time of the renewal under way in which the view was still, ms; null
   *  between renewals. One that waits for the view to rest takes no longer. */
  let renewing: number | null = null;
  const chargeRenewal = (moved: boolean): void => {
    const at = now();
    if (renewing !== null && !moved) renewing += at - mark;
    mark = at;
  };
  // The time up to a change belongs to how it was before.
  stillness.onChange = (moves) => {
    if (renewing === null) charge(moves ? rest : moving);
    else chargeRenewal(!moves);
  };
  const perS = (): number | null =>
    rest.s > 0 && rest.steps > 0 ? rest.steps / rest.s : null;

  let batch = 1;
  let spacing = RENEW_STEPS;
  let renewAt = t.iter + spacing;
  let before: Promise<unknown> = Promise.resolve();
  let batchFrom = now();
  try {
    while (t.iter < until) {
      await deps.breathe();
      if (stillness.moving) {
        await stillness.still();
        batchFrom = now();
        continue;
      }
      const share = stillness.share;
      if (share < 1) {
        // Drain the full-speed pipeline before timing a single batch.
        await before;
        if (stillness.moving || share !== stillness.share) continue;
        batchFrom = now();
      }
      const steps = Math.min(batch, until - t.iter);
      for (let i = 0; i < steps; i++) t.stepOnce();
      rest.steps += steps;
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
      await deps.tend(t.iter);
      if (share < 1 && share === stillness.share) {
        const delay = (took * (1 - share)) / share;
        if (deps.wait) await deps.wait(delay);
        else await new Promise<void>((resolve) => setTimeout(resolve, delay));
        batchFrom = now();
      }
      // One just before the end would show nothing the end does not.
      if (t.iter < renewAt || until - t.iter < spacing / 2) continue;
      await before;
      charge(stillness.moving ? moving : rest);
      renewing = 0;
      await deps.renew(t.iter);
      chargeRenewal(stillness.moving);
      spacing = renewSpacing(renewing / 1000, perS());
      renewing = null;
      renewAt = t.iter + spacing;
      batchFrom = now();
    }
    await before;
    charge(stillness.moving ? moving : rest);
  } finally {
    stillness.onChange = () => {};
  }
  return { rest, moving };
}
