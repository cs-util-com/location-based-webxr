/**
 * Writes that wait until nobody is waiting for a picture.
 *
 * @see deferred-writes.ts.md
 */

/** The next task: everything already queued in this one runs first. */
function nextTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export interface DeferredWritesOptions<T> {
  /** Writes one value. A rejection counts as ended: report it in here. */
  readonly write: (key: string, value: T) => Promise<void>;
  /** Asked before every write; the write runs when it resolves. */
  readonly turn?: () => Promise<void>;
}

/** Values on their way to a store, one write at a time. */
export class DeferredWrites<T> {
  private readonly waiting = new Map<string, T>();
  private readonly write: DeferredWritesOptions<T>["write"];
  private readonly turn: () => Promise<void>;
  private draining: Promise<void> | undefined;
  private current: Promise<void> | undefined;

  constructor(options: DeferredWritesOptions<T>) {
    this.write = options.write;
    this.turn = options.turn ?? nextTask;
  }

  /** The value on its way under `key`, until its write has ended. */
  get(key: string): T | undefined {
    return this.waiting.get(key);
  }

  /** Queues `value`; it replaces one still waiting under the same key. */
  add(key: string, value: T): void {
    this.waiting.set(key, value);
    this.draining ??= this.drain();
  }

  /**
   * Forgets the value under `key` and resolves when no write is in progress,
   * so a delete made after it is not undone by a late write.
   */
  async drop(key: string): Promise<void> {
    this.waiting.delete(key);
    await this.current;
  }

  /** Resolves when nothing is waiting or being written. Never rejects. */
  settled(): Promise<void> {
    return this.draining ?? Promise.resolve();
  }

  /** One write. A failure, also one before the first await, ends here. */
  private async attempt(key: string, value: T): Promise<void> {
    try {
      await this.write(key, value);
    } catch {
      // The one who writes reports it; the later values still get their turn.
    }
  }

  private async drain(): Promise<void> {
    while (this.waiting.size > 0) {
      try {
        await this.turn();
      } catch {
        // A broken turn must not keep every later value out of the store.
      }
      const next = this.waiting.entries().next();
      if (next.done === true) break;
      const [key, value] = next.value;
      this.current = this.attempt(key, value);
      await this.current;
      this.current = undefined;
      // A newer value that came during the write keeps its place.
      if (this.waiting.get(key) === value) this.waiting.delete(key);
    }
    // In the same step as the last look at `waiting`: a value added after it
    // starts a new drain.
    this.draining = undefined;
  }
}

/**
 * The longest a hold keeps one write back. The next picture can be asked for
 * before the last one's hold is released, again and again; without a limit
 * nothing would be stored in such a session. Longer than a usual build.
 */
export const WRITE_HOLD_MAX_MS = 30_000;

/**
 * Keeps writes back while work that someone waits for is running. `turn` is
 * what a `CachingSource` takes as its `writeTurn`.
 */
export class WriteHold {
  private holds = 0;
  private readonly waiters = new Set<() => void>();

  /** Holds writes back until the returned release is called. */
  hold(): () => void {
    this.holds += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.holds -= 1;
      if (this.holds > 0) return;
      for (const wake of this.waiters) wake();
      this.waiters.clear();
    };
  }

  /**
   * Resolves in a task of its own in which nobody holds, or after
   * {@link WRITE_HOLD_MAX_MS}.
   */
  readonly turn = async (): Promise<void> => {
    let late = false;
    let wake = (): void => {};
    const limit = setTimeout(() => {
      late = true;
      this.waiters.delete(wake);
      wake();
    }, WRITE_HOLD_MAX_MS);
    try {
      for (;;) {
        await nextTask();
        if (late || this.holds === 0) return;
        await new Promise<void>((resolve) => {
          wake = resolve;
          this.waiters.add(resolve);
        });
      }
    } finally {
      clearTimeout(limit);
    }
  };
}
