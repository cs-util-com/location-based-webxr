/**
 * Serialise an async action, coalescing to the most recent request.
 *
 * WHY THE DEMO NEEDS THIS. `refresh()` is fired by every map click and every
 * category change, and it awaits `pipeline.update()` — a real Overpass fetch,
 * a res-7 tile takes ~15–90 s. The map stays clickable for that whole
 * window, so without a guard two clicks give two `pipeline.update()` calls
 * racing into the same `AffordanceIndex`, two `mapView.render()` calls, and a
 * status line written by whichever settles last, which may be the EARLIER
 * position.
 *
 * The symptom is not "a race" — it is "the map is showing the wrong place",
 * described confidently by a status line that agrees with itself. Nothing about
 * it points at concurrency.
 *
 * WHY LATEST-WINS RATHER THAN A SIMPLE LOCK. Rejecting clicks while busy would
 * also serialise the work, and would break the demo's only interaction: an 18 s
 * dead zone after every click reads as a broken page. So no request is refused
 * — the newest one always runs, and the ones it superseded never do. The
 * intermediate work is what gets dropped, never the user's final intent.
 *
 * @see latest-only.ts.md
 */

/** A coalescing wrapper. `busy` is true while the wrapped action is running. */
export interface LatestOnly<T> {
  (input: T): Promise<void>;
  readonly busy: boolean;
}

export interface LatestOnlyOptions {
  /**
   * Called on each TRANSITION of {@link LatestOnly.busy}, never in between.
   *
   * Supersession is deliberately silent: a queued input continues the same busy
   * stretch, so a subscriber acting on the rising edge — showing something, say
   * — is not told twice about one wait. The callback always agrees with the
   * getter at the moment it runs.
   *
   * Exceptions from it are swallowed, for the same reason the runner's are: this
   * wrapper is documented never to reject and its callers `void` it, so a
   * subscriber touching a detached node must not be able to produce an
   * unhandled rejection.
   */
  readonly onBusyChange?: (busy: boolean) => void;
}

/**
 * Wraps `run` so at most one call is in flight and only the newest waiting
 * input survives.
 *
 * The returned promise settles once the runner has gone idle, so a caller that
 * awaits it knows the view reflects the last input accepted — not merely that
 * its own input was handled, which for a superseded input would be a lie.
 *
 * Never rejects: a runner that throws leaves the wrapper ready for the next
 * call, because turning a transient Overpass 429 into a permanently dead demo
 * would be a worse failure than the race it replaced.
 *
 * `onFailed` is told of every error of a run that was NOT superseded, with the
 * input it ran for. It is required, so no caller can lose an error unknowingly.
 * A runner that reports its own errors is asked too: something can still escape
 * it. What `onFailed` throws is swallowed.
 */
export function latestOnly<T>(
  run: (input: T, signal: AbortSignal) => Promise<void>,
  onFailed: (error: unknown, input: T) => void,
  options: LatestOnlyOptions = {},
): LatestOnly<T> {
  let active: Promise<void> | undefined;
  /** The one input waiting behind the active run. Newer inputs replace it. */
  let queued: { input: T } | undefined;
  /** Aborts the run currently in flight, when a newer input supersedes it. */
  let current: AbortController | undefined;

  async function drain(input: T): Promise<void> {
    let next = input;
    for (;;) {
      const { signal } = (current = new AbortController());
      try {
        await run(next, signal);
      } catch (error) {
        // The SIGNAL decides, not the error's type: an abort can surface as any
        // error on its way out. A superseded run has nothing to report, and its
        // replacement is already queued.
        if (!signal.aborted) report(error, next);
      }
      current = undefined;
      if (queued === undefined) return;
      next = queued.input;
      queued = undefined;
    }
  }

  const wrapper = (input: T): Promise<void> => {
    if (active !== undefined) {
      // Replace rather than append: everything between the current run and the
      // newest input is work whose result would be overwritten anyway.
      queued = { input };
      // AND CANCEL THE RUN IN FLIGHT. This is new, and it is the difference
      // between abort being real and abort being decorative.
      //
      // Originally the in-flight run was left to finish, because on the main
      // thread there was nothing to cancel — the work was synchronous once it
      // started. Since the pipeline moved into a worker there is: a superseded
      // position's fetch is ~21 MB per tile, pulled for ground the user has
      // already left. `DemoPipeline` checks the signal between tiles, which is
      // the granularity where the saving actually is.
      //
      // The user-visible behaviour is unchanged and slightly better: the newest
      // input still wins, and it now starts sooner because it is no longer
      // waiting behind a fetch whose result was going to be discarded.
      current?.abort();
      return active;
    }
    active = drain(input).finally(() => {
      active = undefined;
      current = undefined;
      // AFTER the state is cleared, so the getter and the callback agree.
      announce(false);
    });
    // Likewise after the assignment: during `drain`'s synchronous prefix the
    // wrapper is not yet busy by its own definition, and a callback that
    // contradicted the getter would be a detail nobody re-checks.
    announce(true);
    return active;
  };

  /** Hands a failure on, and never lets the report break the wrapper. */
  function report(error: unknown, input: T): void {
    try {
      onFailed(error, input);
    } catch {
      // Nothing left to tell: the report itself failed.
    }
  }

  /** Reports a transition, and never lets a subscriber break the wrapper. */
  function announce(busy: boolean): void {
    try {
      options.onBusyChange?.(busy);
    } catch {
      // Swallowed deliberately — see {@link LatestOnlyOptions.onBusyChange}.
    }
  }

  Object.defineProperty(wrapper, "busy", {
    get: () => active !== undefined,
  });

  return wrapper as LatestOnly<T>;
}
