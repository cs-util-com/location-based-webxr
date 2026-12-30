/**
 * Fetches the figure that is asked for. Only the one asked for last is shown,
 * and only its faults are told.
 *
 * Sidecar: `figure-asking.ts.md`.
 */

interface Choice<Found> {
  /** `tell`: what it is doing, in words. */
  readonly load: (tell: (words: string) => void) => Promise<Found>;
}

export interface FigureAsking<Found> {
  /** Resolves when the figure is shown, failed or no longer wanted. */
  ask(choice: Choice<Found>): Promise<void>;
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
  readonly failed: (words: string) => void;
}): FigureAsking<Found> {
  /** Each time a figure is asked for it is one more. */
  let count = 0;

  /** Whether another one has to be shown instead. */
  async function isLacking({ load }: Choice<Found>): Promise<boolean> {
    const own = ++count;
    await work.asked();
    try {
      const found = await load((words) => {
        if (own === count) work.tell(words);
      });
      if (own === count) work.show(found);
      return false;
    } catch (e) {
      if (own !== count) return false;
      const words = e instanceof Error ? e.message : "";
      work.failed(words || "This figure could not be opened.");
      return true;
    }
  }

  return {
    async ask(choice) {
      await isLacking(choice);
    },
    async begin(saved, other) {
      const [newest] = await saved.catch(() => []);
      if (count > 0) return;
      if (newest === undefined || (await isLacking(newest))) {
        await isLacking(other);
      }
    },
  };
}
