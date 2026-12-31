/**
 * Fetches the figure that is asked for. Only the one asked for last is shown,
 * and only its faults are told.
 *
 * Sidecar: `figure-asking.ts.md`.
 */

interface Choice<Found> {
  /** `tell`: what it is doing, in words. `null`: there is no figure, and the
   *  person knows it already. */
  readonly load: (tell: (words: string) => void) => Promise<Found | null>;
  /** For a fault of it that is told in another way. */
  readonly failed?: (words: string) => void;
  /** What became of it when another one was asked for meanwhile. Without them
   *  nobody has to know. */
  readonly late?: {
    readonly found: (found: Found) => void;
    readonly failed: (words: string) => void;
  };
}

export interface FigureAsking<Found> {
  /** Resolves when the figure is shown, failed or no longer wanted. */
  ask(choice: Choice<Found>): Promise<void>;
  /** The first of `all` that can be opened. */
  askFirst(all: readonly Choice<Found>[]): Promise<void>;
  /** The first of `saved`, or else `other`, unless a person chooses before. */
  begin(
    saved: Promise<readonly Choice<Found>[]>,
    other: Choice<Found>,
  ): Promise<void>;
}

export function createFigureAsking<Found>(work: {
  /** Says so on the page. What is slow begins after it. */
  readonly asked: () => Promise<void>;
  /** What takes so long. */
  readonly tell: (words: string) => void;
  /** What it throws counts as a fault of the figure. */
  readonly show: (found: Found) => void;
  /** Empty: nothing has to be said. */
  readonly failed: (words: string) => void;
}): FigureAsking<Found> {
  /** Each time a figure is asked for it is one more. */
  let count = 0;

  /** Whether another one has to be shown instead. */
  async function isLacking({
    load,
    late,
    failed = work.failed,
  }: Choice<Found>): Promise<boolean> {
    const own = ++count;
    await work.asked();
    try {
      const found = await load((words) => {
        if (own === count) work.tell(words);
      });
      if (own !== count) {
        if (found !== null) late?.found(found);
      } else if (found === null) work.failed("");
      else work.show(found);
      return false;
    } catch (e) {
      const words =
        (e instanceof Error ? e.message : "") ||
        "This figure could not be opened.";
      (own === count ? failed : late?.failed)?.(words);
      return own === count;
    }
  }
  async function askFirst(all: readonly Choice<Found>[]): Promise<void> {
    for (const one of all) if (!(await isLacking(one))) return;
  }

  return {
    async ask(choice) {
      await isLacking(choice);
    },
    askFirst,
    async begin(saved, other) {
      const newest = (await saved.catch(() => [])).slice(0, 1);
      if (count === 0) await askFirst([...newest, other]);
    },
  };
}
