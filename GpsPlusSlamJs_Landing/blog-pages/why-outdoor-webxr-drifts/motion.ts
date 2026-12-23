// Numbers that glide to new values, one picture at a time.

export type Ease = (t: number) => number;

/** Slow, fast, slow. */
export const soft: Ease = (t) =>
  t < 0.5 ? 4 * t * t * t : 1 - (2 - 2 * t) ** 3 / 2;
/** Fast at first, then slower and slower. */
export const out: Ease = (t) => 1 - (1 - t) ** 3;
export const linear: Ease = (t) => t;

interface Tween<K extends string> {
  start: number | undefined;
  ms: number;
  ease: Ease;
  done: () => void;
  ends: Map<K, [from: number, to: number]>;
}

export interface Mover<K extends string> {
  /**
   * Moves numbers of the state; a later move of the same number takes over.
   * Resolves when its time is up, also when it was taken over.
   */
  move: (
    to: Partial<Record<K, number>>,
    ms?: number,
    ease?: Ease,
  ) => Promise<void>;
  /** Leaves a number where it is now. */
  drop: (name: K) => void;
  /** Sets the state for this moment; false when nothing is left to move. */
  step: (now: number) => boolean;
}

/**
 * @param state is changed in place
 * @param options.wake called when there is something new to draw
 * @param options.still true for readers who want no motion: every move then
 *   ends at once
 */
export function createMover<K extends string>(
  state: Record<K, number>,
  { wake, still }: { wake: () => void; still: () => boolean },
): Mover<K> {
  const tweens = new Set<Tween<K>>();
  const drop = (name: K) => {
    for (const tween of tweens) {
      tween.ends.delete(name);
    }
  };
  return {
    drop,
    move(to, ms = 600, ease = soft) {
      const targets = Object.entries(to) as [K, number][];
      for (const [name] of targets) {
        drop(name);
      }
      wake();
      if (still()) {
        for (const [name, value] of targets) {
          state[name] = value;
        }
        return Promise.resolve();
      }
      return new Promise((done) => {
        const ends: Tween<K>["ends"] = new Map();
        for (const [name, value] of targets) {
          ends.set(name, [state[name], value]);
        }
        tweens.add({ start: undefined, ms, ease, done, ends });
      });
    },
    step(now) {
      for (const tween of tweens) {
        tween.start ??= now;
        const t = Math.min(1, Math.max(0, (now - tween.start) / tween.ms));
        for (const [name, [from, to]] of tween.ends) {
          state[name] = t === 1 ? to : from + (to - from) * tween.ease(t);
        }
        if (t === 1) {
          tweens.delete(tween);
          tween.done();
        }
      }
      return tweens.size > 0;
    },
  };
}
