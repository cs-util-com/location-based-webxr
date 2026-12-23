/**
 * Asks again for the map cells the user's place needs while they are missing:
 * the cell the user stands in, and near a border the next one, which the
 * scoring reaches into.
 *
 * WHY. The map servers refuse requests under load. An update asks for these
 * cells once, and a user who stays in place starts no further update, so a
 * refused cell would leave the city empty for good.
 *
 * SLOWLY, ON PURPOSE. The fallback servers are run by volunteers and a cell is
 * tens of megabytes: 30 s after the last refusal, then twice as long each time
 * up to 5 minutes, one request at a time, beside at most one neighbour's
 * download (`ring-prefetch.ts`, not when the neighbours are skipped). It
 * does not give up as the neighbours' tries do, because without these cells
 * the city itself is missing or ends at the user's feet.
 *
 * IN THE WORKER, so a try is one background request and not a refresh of the
 * page, which would score and draw an empty place again each time. The page
 * hears only of the arrival; its refresh then reads the cell from the cache.
 * The waits end with the worker, which the browser ends with the page.
 *
 * @see own-cell-retry.ts.md
 */

import { backoffDelayMs, sleep } from "osm-h3";

const FIRST_WAIT_MS = 30_000;
const LONGEST_WAIT_MS = 5 * 60_000;
/** The random part on top of a wait, as a share of it. */
const SPREAD = 0.2;

/** The wait before the next turn, after `tried` turns. */
function waitMs(tried: number, random: () => number): number {
  const wait = backoffDelayMs(tried, {
    baseDelayMs: FIRST_WAIT_MS,
    maxDelayMs: LONGEST_WAIT_MS,
    // THE WHOLE WAIT, not a random part of it: the jitter could ask again
    // after a second, and 30 s is the least these servers are given.
    random: () => 1,
  });
  // ON TOP, so that phones refused at one moment do not return at one moment.
  return wait * (1 + SPREAD * random());
}

export interface OwnCellRetry {
  /**
   * An update starts at a place whose scoring can need `cells`, the user's
   * own first. It asks for them itself.
   */
  follow(cells: readonly string[]): void;
  /** That update could not load these cells. */
  missed(cells: readonly string[]): void;
  /** The last running update ended: waits for the next turn if one is due. */
  updatesDone(): void;
}

export function createOwnCellRetry(options: {
  /** Fetches a cell into the cache. */
  readonly fetchTile: (cell: string, signal: AbortSignal) => Promise<unknown>;
  /** Whether the index holds a cell. */
  readonly hasTile: (cell: string) => boolean;
  /** Whether an update of the user's runs now. */
  readonly updating: () => boolean;
  /** A missing cell can be had now: the page should refresh. */
  readonly arrived: () => void;
  /** `random()` in [0, 1), for the random part of a wait. */
  readonly random?: () => number;
}): OwnCellRetry {
  const { fetchTile, hasTile, updating, arrived } = options;
  const random = options.random ?? Math.random;
  /** What the place can need, the user's own cell first. */
  let needed: readonly string[] = [];
  /** Those of them to ask for again. */
  let missing: readonly string[] = [];
  /** Turns taken since the servers last sent a missing cell. */
  let tried = 0;
  /** The turn that runs now: its wait, then its requests one by one. */
  let turn:
    | { readonly stop: AbortController; fetching?: string; last: boolean }
    | undefined;
  /** The cell that came, while no update has ended since. */
  let came: string | undefined;

  function stop(): void {
    turn?.stop.abort();
    turn = undefined;
  }

  async function takeTurn(): Promise<void> {
    const own: NonNullable<typeof turn> = {
      stop: new AbortController(),
      last: false,
    };
    const { signal } = own.stop;
    turn = own;
    let here: string | undefined;
    try {
      await sleep(waitMs(tried, random), signal);
      tried += 1;
      for (const cell of missing) {
        if (await comes(cell, own)) here = cell;
        if (here !== undefined || own.last || signal.aborted) break;
      }
    } catch {
      // The wait was stopped.
    }
    if (signal.aborted) return;
    turn = undefined;
    came = here;
    if (!updating()) next();
  }

  /** Whether the cell can be had now, asking the servers when it must. */
  async function comes(
    cell: string,
    own: NonNullable<typeof turn>,
  ): Promise<boolean> {
    // A quest search loads cells too, and then only the page lacks it.
    if (hasTile(cell)) return true;
    own.fetching = cell;
    try {
      await fetchTile(cell, own.stop.signal);
      return true;
    } catch {
      return false;
    }
  }

  function next(): void {
    if (came !== undefined) {
      came = undefined;
      arrived();
    } else if (missing.length > 0 && turn === undefined) {
      void takeTurn();
    }
  }

  return {
    follow(cells) {
      if (cells[0] !== needed[0]) tried = 0;
      needed = cells;
      // THE OWN CELL WITHOUT A REPORT, for an update that fails before it can
      // give one. The others stay from an earlier report: an update that
      // scores a smaller circle says nothing about them.
      missing = cells.filter(
        (cell, i) => missing.includes(cell) || (i === 0 && !hasTile(cell)),
      );
      if (came !== undefined && !missing.includes(came)) came = undefined;
      if (turn === undefined) return;
      if (turn.fetching !== undefined && missing.includes(turn.fetching)) {
        // The update asks for the turn's other cells itself.
        turn.last = true;
      } else stop();
    },
    missed(cells) {
      missing = needed.filter(
        (cell) => missing.includes(cell) || cells.includes(cell),
      );
    },
    updatesDone() {
      const still = missing.filter((cell) => !hasTile(cell));
      // The servers answer again, so the next missing cell starts afresh.
      if (still.length < missing.length) tried = 0;
      missing = still;
      if (came !== undefined && !missing.includes(came)) came = undefined;
      if (turn?.fetching !== undefined && !missing.includes(turn.fetching)) {
        stop();
      }
      next();
    },
  };
}
