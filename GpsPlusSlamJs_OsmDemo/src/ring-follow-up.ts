/**
 * The page side of the neighbour ring (`ring=off` leaves it out): when to ask
 * for a ring cell that arrived, and what the scene pane says about the ring.
 *
 * A RING CELL NEVER INTERRUPTS A REFRESH. The worker posts `ringChanged` when
 * a neighbour cell's data arrives or fails. A cell that lands while a refresh
 * runs is held and answered once that refresh ends; several in one run cost
 * one answer, and none when a later pass of that run knew them.
 *
 * A NOTICE WITHOUT NEW DATA ASKS FOR NOTHING, unless it ends the wait: what is
 * built from all cells at once comes when none is on its way any more, also when
 * the last one failed. Any other failed cell only moves the ring's status. The status carries the `version` of the ring's data, and
 * every reply says which version it was planned from, so the two are told
 * apart by comparing them.
 *
 * THE FORESTS OVER THE RING. A forest tile waits (`not-ready`) while a
 * fetch cell it covers has no data. Inside the seven cells the ring draws,
 * that wait must end once the ring holds its cells; outside them it is
 * expected. {@link createRingForestWatch} counts the tiles still waiting on
 * a cell inside the seven, which the pane carries for the browser suite.
 *
 * @see ring-follow-up.ts.md
 */

import type { ForestTileReply } from "osm-h3";

import type { RingStatus } from "./worker/ring-cells.js";

export interface RingFollowUp {
  /** The worker said a ring cell arrived or failed: the ring's state now. */
  changed(status: RingStatus): void;
  /**
   * A reply was drawn: the ring's state it was planned from, and how many
   * held cells the page still has to ask for.
   */
  drawn(status: RingStatus, owed: number): void;
  /** The refresh started (true) or ended (false). */
  busyChanged(busy: boolean): void;
}

export function createRingFollowUp(options: {
  /** Whether a refresh runs now. */
  readonly busy: () => boolean;
  /** Asks the worker for what the city lacks; called with no refresh on. */
  readonly ask: () => void;
  /** Shows a state the page has asked about, with the cells still owed. */
  readonly show: (status: RingStatus, owed: number) => void;
}): RingFollowUp {
  /** The ring the last reply was planned from; none before the first pass. */
  let last: RingStatus | undefined;
  /** The cells the last reply left to ask for. */
  let stillOwed = 0;
  /** The state to ask about, held while a refresh runs. */
  let held: RingStatus | undefined;
  /**
   * Whether the last reply knew all that this state brings. WITH CELLS OWED the
   * page asks on by itself, and the reply to the last of them knows the rest.
   */
  const isDrawn = ({ version, settled }: RingStatus): boolean =>
    last !== undefined &&
    version <= last.version &&
    (last.settled || !settled || stillOwed > 0);
  return {
    changed(status): void {
      if (isDrawn(status)) {
        options.show(status, stillOwed);
        return;
      }
      if (options.busy()) {
        held = status;
        return;
      }
      options.ask();
    },
    drawn(status, owed): void {
      last = status;
      stillOwed = owed;
      if (held !== undefined && isDrawn(held)) held = undefined;
      options.show(status, owed);
    },
    busyChanged(busy: boolean): void {
      if (busy || held === undefined) return;
      held = undefined;
      options.ask();
    },
  };
}

/**
 * The page's refresh-busy setter, with what follows a refresh told LAST.
 *
 * WHY LAST. The end of a refresh can start the next one at once (a ring cell
 * was held and nothing is shown yet), and that refresh sets the page busy
 * again before the call returns. Told first, the outer call
 * would then show the page idle (the status dot, the info button's
 * `data-busy` and the loading announcer) while the next refresh runs.
 */
export function busyThen(
  /** Shows the page busy or idle. */
  show: (busy: boolean) => void,
  /** Told after `show`, in this order. */
  ...followers: readonly ((busy: boolean) => void)[]
): (busy: boolean) => void {
  return (busy) => {
    show(busy);
    for (const follow of followers) follow(busy);
  };
}

/** What the scene pane carries for the ring: `data-ring` and `data-ring-cells`. */
export interface RingPaneState {
  /** `ready` once every wanted cell failed or is drawn, else `loading`. */
  readonly ring: "loading" | "ready";
  /** Held of wanted cells, as `held/wanted`. */
  readonly cells: string;
}

export function ringPaneState(
  status: RingStatus,
  /** Held cells not drawn yet. */
  owed: number,
): RingPaneState {
  return {
    ring: status.settled && owed === 0 ? "ready" : "loading",
    cells: `${status.held}/${status.wanted}`,
  };
}

/**
 * Counts the forest tiles still waiting on a cell inside the seven.
 *
 * FORGETS EVERY TILE WHEN THE SEVEN CHANGE. The layer stops asking for a
 * tile that leaves its window and says nothing about it, so a tile's last
 * `not-ready` would otherwise stay counted for good after a move (and the
 * map would grow over a walk). The tiles the layer still wants ask again
 * when the moved city is drawn (`dataChanged()`), so they come back here
 * with their new replies.
 */
export interface RingForestWatch {
  /** A forest tile's reply, as the layer received it, and the seven now. */
  replied(
    key: string,
    reply: ForestTileReply,
    seven: ReadonlySet<string>,
  ): void;
  /** Tiles whose latest reply waits on one of the seven `cells`. */
  waitingInside(cells: ReadonlySet<string>): number;
}

export function createRingForestWatch(): RingForestWatch {
  const waiting = new Map<string, readonly string[]>();
  let centredOn = "";
  const follow = (seven: ReadonlySet<string>): void => {
    const signature = [...seven].sort().join(",");
    if (signature === centredOn) return;
    centredOn = signature;
    waiting.clear();
  };
  return {
    replied(key, reply, seven) {
      follow(seven);
      if (reply.status === "not-ready") waiting.set(key, reply.missingCells);
      else waiting.delete(key);
    },
    waitingInside(cells) {
      follow(cells);
      let count = 0;
      for (const missing of waiting.values()) {
        if (missing.some((cell) => cells.has(cell))) count += 1;
      }
      return count;
    },
  };
}
