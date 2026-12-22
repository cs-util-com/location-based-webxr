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
      this.current = this.write(key, value).catch(() => undefined);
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
 * Keeps writes back while work that someone waits for is running. `turn` is
 * what a `CachingSource` takes as its `writeTurn`.
 */
export class WriteHold {
  private holds = 0;
  private waiters: (() => void)[] = [];

  /** Holds writes back until the returned release is called. */
  hold(): () => void {
    this.holds += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.holds -= 1;
      if (this.holds > 0) return;
      const waiters = this.waiters;
      this.waiters = [];
      for (const wake of waiters) wake();
    };
  }

  /** Resolves in a task of its own in which nobody holds. */
  readonly turn = async (): Promise<void> => {
    for (;;) {
      await nextTask();
      if (this.holds === 0) return;
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    }
  };
}
