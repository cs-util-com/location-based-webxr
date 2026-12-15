/**
 * The page side of the neighbour ring (`ring=off` leaves it out): when to
 * redraw for a ring cell that arrived, and what the scene pane says
 * about the ring.
 *
 * A RING CELL NEVER INTERRUPTS A REFRESH. The worker posts `ringChanged` when
 * a neighbour cell's data arrives or fails; a cell that arrived then needs one
 * more refresh to be drawn. The refresh is latest-wins (`latest-only.ts`), so
 * calling it while one runs would abort the run in flight, which may be the
 * centre's own first draw. A cell that lands while a refresh runs is
 * therefore held and answered once that refresh ends; several in one run cost
 * one follow-up refresh, and none when a later pass of that run drew them.
 *
 * A NOTICE THAT CHANGES NOTHING DRAWN COSTS NO REFRESH. A failed cell only
 * moves the ring's status. The status carries the `version` of the ring's
 * data, and every pass says which version it drew, so the two are told apart
 * by comparing them.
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
  /** A pass was drawn: the ring's state its city was built from. */
  drawn(status: RingStatus): void;
  /** The refresh started (true) or ended (false). */
  busyChanged(busy: boolean): void;
}

export function createRingFollowUp(options: {
  /** Whether a refresh runs now. */
  readonly busy: () => boolean;
  /** Starts a refresh. */
  readonly refresh: () => void;
  /** Shows a state whose every held cell is drawn. */
  readonly show: (status: RingStatus) => void;
}): RingFollowUp {
  /** The ring's version the page draws; none before the first pass. */
  let drawnVersion: number | undefined;
  /** The version a refresh is owed for, held while another one runs. */
  let held: number | undefined;
  const isDrawn = (version: number): boolean =>
    drawnVersion !== undefined && version <= drawnVersion;
  return {
    changed(status): void {
      if (isDrawn(status.version)) {
        options.show(status);
        return;
      }
      if (options.busy()) {
        held = status.version;
        return;
      }
      options.refresh();
    },
    drawn(status): void {
      drawnVersion = status.version;
      if (held !== undefined && isDrawn(held)) held = undefined;
      options.show(status);
    },
    busyChanged(busy: boolean): void {
      if (busy || held === undefined) return;
      held = undefined;
      options.refresh();
    },
  };
}

/**
 * The page's refresh-busy setter with the ring's follow-up told LAST.
 *
 * WHY LAST. When a refresh ends with a ring notice held, `busyChanged(false)`
 * starts the follow-up refresh at once, and that refresh sets the page busy
 * again before the call returns. Told first, the outer call would then show
 * the page idle (the status dot, the info button's `data-busy` and the
 * loading announcer) while the follow-up runs.
 */
export function busyWithRingFollowUp(
  /** Shows the page busy or idle. */
  show: (busy: boolean) => void,
  /** The follow-up, once it exists (none with `ring=off`). */
  followUp: () => RingFollowUp | undefined,
): (busy: boolean) => void {
  return (busy) => {
    show(busy);
    followUp()?.busyChanged(busy);
  };
}

/** What the scene pane carries for the ring: `data-ring` and `data-ring-cells`. */
export interface RingPaneState {
  /** `ready` once every wanted cell is drawn or failed, else `loading`. */
  readonly ring: "loading" | "ready";
  /** Held of wanted cells, as `held/wanted`. */
  readonly cells: string;
}

export function ringPaneState(status: RingStatus): RingPaneState {
  return {
    ring: status.settled ? "ready" : "loading",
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
