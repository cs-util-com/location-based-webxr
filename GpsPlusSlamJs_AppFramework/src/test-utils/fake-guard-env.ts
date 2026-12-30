/**
 * Test-only: the page and the screen wake lock `guardRun` works on, for
 * the guard's own tests and for those of what starts it.
 */
import type { RunGuardEnv } from '../utils/run-guard.js';

/** A page whose visibility the test flips, and a wake lock that records. */
export function fakeGuardEnv(
  opts: { refuse?: boolean; noApi?: boolean; slow?: boolean } = {}
) {
  let state: DocumentVisibilityState = 'visible';
  const listeners = new Set<() => void>();
  const lines: string[] = [];
  let requests = 0;
  let held = 0;
  const pending: (() => void)[] = [];
  const lock = () => {
    const onRelease: (() => void)[] = [];
    let live = true;
    const drop = () => {
      if (live) {
        live = false;
        held--;
        onRelease.forEach((f) => f());
      }
    };
    held++;
    return {
      release: () => {
        drop();
        // A real sentinel may reject a second release; the guard must not care.
        return Promise.reject(new Error('already released'));
      },
      addEventListener: (_t: 'release', f: () => void) => {
        onRelease.push(f);
      },
      /** The browser drops the lock itself when the page is hidden. */
      drop,
    };
  };
  const locks: ReturnType<typeof lock>[] = [];
  const grantOne = () => {
    const l = lock();
    locks.push(l);
    return l;
  };
  const e: RunGuardEnv = {
    doc: {
      get visibilityState() {
        return state;
      },
      addEventListener: (_t, f) => {
        listeners.add(f);
      },
      removeEventListener: (_t, f) => {
        listeners.delete(f);
      },
    },
    wakeLock: opts.noApi
      ? undefined
      : {
          request: () => {
            requests++;
            if (opts.refuse) {
              return Promise.reject(new Error('NotAllowedError'));
            }
            if (opts.slow) {
              return new Promise((r) => pending.push(() => r(grantOne())));
            }
            return Promise.resolve(grantOne());
          },
        },
    log: (l) => lines.push(l),
  };
  const flip = (s: DocumentVisibilityState) => {
    state = s;
    if (s === 'hidden') {
      locks.splice(0).forEach((l) => l.drop());
    }
    [...listeners].forEach((f) => f());
  };
  return {
    e,
    flip,
    /** The device takes the lock away from a page that is still visible. */
    takeAway: () => locks.splice(0).forEach((l) => l.drop()),
    /** From now on the browser refuses, or grants again. */
    refuse: (on: boolean) => {
      opts.refuse = on;
    },
    lines,
    listeners,
    grant: () => pending.splice(0).forEach((f) => f()),
    requests: () => requests,
    held: () => held,
  };
}
