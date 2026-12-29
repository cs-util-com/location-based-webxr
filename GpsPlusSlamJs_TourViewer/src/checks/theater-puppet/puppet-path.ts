/**
 * The way the figure went in the last seconds, to be shown again.
 *
 * Sidecar: `puppet-path.ts.md`.
 */

import { mixStates, type PuppetState } from "../../theater/puppet-walk";

/** So much of it is kept, seconds. */
const KEPT_S = 10;
/** A longer time between two moments is a pause and is left out, seconds. */
const PAUSE_S = 0.25;
/** What stands for a pause. */
const JOIN_S = 1 / 60;

export interface PuppetPath {
  readonly lastsS: number;
  /** The figure `second` after the beginning, at the end beyond that. */
  at(second: number): PuppetState;
}

export interface PathKeeper {
  /** The next moment. */
  add(timeS: number, state: PuppetState): void;
  /** The last seconds so far; `null` before there are two moments. */
  path(): PuppetPath | null;
  clear(): void;
}

interface Moment {
  readonly atS: number;
  readonly state: PuppetState;
}

export function createPathKeeper(keptS = KEPT_S): PathKeeper {
  let moments: Moment[] = [];
  let lastTimeS = 0;

  return {
    add(timeS, state) {
      const last = moments.at(-1);
      const gapS = timeS - lastTimeS;
      lastTimeS = timeS;
      const stepS = gapS > PAUSE_S || gapS < 0 ? JOIN_S : gapS;
      const atS = last === undefined ? 0 : last.atS + stepS;
      moments.push({ atS, state });
      // Cut now and then, not in every frame.
      const isOld = ({ atS: s }: Moment): boolean => s < atS - keptS;
      if (moments.length > 2 && isOld(moments[moments.length >> 1]!)) {
        moments = moments.filter((one) => !isOld(one));
      }
    },
    path() {
      const endS = moments.at(-1)?.atS ?? 0;
      const kept = moments.filter(({ atS }) => atS >= endS - keptS);
      if (kept.length < 2) return null;
      const startS = kept[0]!.atS;
      return {
        lastsS: endS - startS,
        at(second) {
          const atS = startS + Math.max(0, second);
          let [low, high] = [0, kept.length - 1];
          if (atS >= endS) return kept[high]!.state;
          while (high - low > 1) {
            const middle = (low + high) >> 1;
            if (kept[middle]!.atS <= atS) low = middle;
            else high = middle;
          }
          const [a, b] = [kept[low]!, kept[high]!];
          return mixStates(a.state, b.state, (atS - a.atS) / (b.atS - a.atS));
        },
      };
    },
    clear() {
      moments = [];
    },
  };
}
