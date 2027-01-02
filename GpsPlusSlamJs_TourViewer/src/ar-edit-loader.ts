/**
 * The one way to the code that edits an item in AR (`ar-edit/`): by
 * `import()`, on the creator's first "Edit" or ahead of it at an idle
 * moment. It brings the desktop editor's inspector along, which no page
 * loads at its start.
 *
 * @see ar-edit-loader.ts.md
 */
import type { ArEditPart } from "./ar-gesture-host.js";

/** The page's host did not answer, or the code did not come in time. */
export class HostOutOfReach extends Error {}

export interface ArEditLoader {
  /** The code, fetched once for every call. Each call waits
   *  {@link LOADED_WITHIN_MS} of its own. Rejects with
   *  {@link HostOutOfReach} when asking again can help. */
  load(): Promise<ArEditPart>;
  /** Loads it once nothing else is to do. A failure is not said: the next
   *  `load` tries again. */
  ahead(): void;
}

/** Longest wait of one call for the code (ms), so a request that hangs on a
 *  weak signal is said. */
export const LOADED_WITHIN_MS = 20_000;

/** `work`, or a {@link HostOutOfReach} once {@link LOADED_WITHIN_MS} have
 *  passed, after `late`. */
export async function inTime<T>(
  work: Promise<T>,
  late?: () => void,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      late?.();
      reject(new HostOutOfReach("the code did not come in time"));
    }, LOADED_WITHIN_MS);
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/** Longest wait for an idle moment (ms): an AR session draws every frame,
 *  so one may not come by itself. */
const IDLE_WITHIN_MS = 10_000;

function whenIdle(run: () => void): void {
  if (typeof requestIdleCallback === "function") {
    requestIdleCallback(run, { timeout: IDLE_WITHIN_MS });
  } else {
    setTimeout(run, IDLE_WITHIN_MS);
  }
}

/** Whether the page's host answers, whatever it says: its own file, past
 *  the browser's copy. */
function askHost(): Promise<unknown> {
  return fetch(import.meta.url, { method: "HEAD", cache: "no-store" });
}

export function createArEditLoader({
  fetchPart = () => import("./ar-edit/index.js"),
  reachHost = askHost,
  idle = whenIdle,
}: {
  readonly fetchPart?: () => Promise<ArEditPart>;
  readonly reachHost?: () => Promise<unknown>;
  readonly idle?: (run: () => void) => void;
} = {}): ArEditLoader {
  let part: Promise<ArEditPart> | null = null;
  /** The browser keeps a failed `import()` for the page's life, so in a dead
   *  spot it must not be tried at all. */
  async function fetchWhenReached(): Promise<ArEditPart> {
    try {
      await reachHost();
    } catch (error) {
      throw new HostOutOfReach("the page's host does not answer", {
        cause: error,
      });
    }
    return fetchPart();
  }
  /** The fetch every call shares. Code that came is kept, also when it
   *  came after everybody had given up on it. */
  function shared(): Promise<ArEditPart> {
    if (part !== null) return part;
    const fetching = fetchWhenReached();
    part = fetching;
    fetching.then(
      () => {
        part = fetching;
      },
      () => {
        if (part === fetching) part = null;
      },
    );
    return fetching;
  }
  async function load(): Promise<ArEditPart> {
    const fetching = shared();
    return inTime(fetching, () => {
      // It may hang for good: the next try asks anew.
      if (part === fetching) part = null;
    });
  }
  return {
    load,
    ahead: () => {
      idle(() => {
        load().catch(() => undefined);
      });
    },
  };
}
