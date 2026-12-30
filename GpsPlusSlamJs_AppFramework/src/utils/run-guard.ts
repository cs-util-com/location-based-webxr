/**
 * Guards a long run of a page (a speed test, the splat trainer): holds the
 * screen wake lock while it runs (taken again when it is lost) and
 * records whether the page was hidden at any moment, since a hidden page is
 * throttled and its numbers are not the device's.
 *
 * @see run-guard.ts.md
 */

/** The report's error line for a run during which the page was hidden. */
export const HIDDEN_DURING_RUNS = 'page was hidden during runs';

/** How long after a lost or refused lock the next one is asked for. */
export const ASK_AGAIN_MS = 5000;

interface WakeLockLike {
  release(): Promise<void>;
  addEventListener(type: 'release', listener: () => void): void;
}

/** What happened to the lock or the page while the guard was on. */
export type RunGuardNote = 'held' | 'released' | 'hidden' | 'visible';

export interface RunGuardEnv {
  readonly doc: {
    readonly visibilityState: DocumentVisibilityState;
    addEventListener(type: 'visibilitychange', listener: () => void): void;
    removeEventListener(type: 'visibilitychange', listener: () => void): void;
  };
  /** `navigator.wakeLock`, or undefined where the browser has none. */
  readonly wakeLock:
    { request(type: 'screen'): Promise<WakeLockLike> } | undefined;
  readonly log: (line: string) => void;
  /** Told each change as it happens: the lock taken, or let go by the
   *  browser (not by `end`), the page hidden or back. */
  readonly note?: (what: RunGuardNote) => void;
}

export interface RunGuard {
  /** Whether the page was hidden at any moment since the guard started. */
  readonly wasHidden: () => boolean;
  /** Releases the lock and stops watching; safe to call twice. */
  readonly end: () => void;
}

const errorText = (e: unknown): string =>
  e instanceof Error ? e.message : String(e);

/** Starts guarding; call `end` when the run is over, also on failure. */
export function guardRun(env: RunGuardEnv): RunGuard {
  let hidden = false;
  let ended = false;
  let lock: WakeLockLike | null = null;
  /** The newest request; only its answer counts. */
  let newest = 0;
  let again: ReturnType<typeof setTimeout> | undefined;
  let refusal = '';

  const releaseQuietly = (l: WakeLockLike): void => {
    l.release().catch(() => undefined);
  };

  const askAgain = (): void => {
    clearTimeout(again);
    if (!ended) again = setTimeout(() => void hold(), ASK_AGAIN_MS);
  };

  const take = (l: WakeLockLike): void => {
    const before = lock;
    lock = l;
    if (before) releaseQuietly(before);
    env.note?.('held');
    // The browser releases it when the page is hidden, and may do so at any
    // other moment, such as on a low battery.
    l.addEventListener('release', () => {
      if (lock === l) {
        lock = null;
        env.note?.('released');
        askAgain();
      }
    });
  };

  const refused = (why: string): void => {
    if (why !== refusal) env.log(`screen wake lock refused: ${why}`);
    refusal = why;
    askAgain();
  };

  const hold = async (): Promise<void> => {
    clearTimeout(again);
    if (
      ended ||
      env.wakeLock === undefined ||
      env.doc.visibilityState !== 'visible'
    ) {
      return;
    }
    const own = ++newest;
    try {
      const l = await env.wakeLock.request('screen');
      if (ended || own !== newest) {
        releaseQuietly(l);
        return;
      }
      take(l);
    } catch (e) {
      if (!ended && own === newest) refused(errorText(e));
    }
  };

  const onVisibility = (): void => {
    if (env.doc.visibilityState === 'hidden') {
      hidden = true;
      env.note?.('hidden');
    } else {
      env.note?.('visible');
      void hold();
    }
  };

  if (env.doc.visibilityState === 'hidden') {
    hidden = true;
  }
  env.doc.addEventListener('visibilitychange', onVisibility);
  void hold();

  return {
    wasHidden: () => hidden,
    end: () => {
      if (ended) {
        return;
      }
      ended = true;
      clearTimeout(again);
      env.doc.removeEventListener('visibilitychange', onVisibility);
      const l = lock;
      lock = null;
      if (l) {
        releaseQuietly(l);
      }
    },
  };
}
