// The finished scene out of one long recording: which piece of it is heard
// when, and where a line begins and ends in it. Pure; seconds.
import { OVERLAP_S } from "./run.js";

/** Between two lines, whatever the wait was when they were recorded. */
const BREATH_S = 0.35;
/** A line shorter than this cannot be taken hold of any more. */
const SHORTEST_S = 0.3;

/**
 * @param {{ index: number, role: string, fromS: number, toS: number }[]} take
 *   one attempt for each line, in their order
 * @param {{ cutsIn?: boolean }[]} lines
 * @returns {{ blocks: { index, role, atS, lengthS, fromS }[], lengthS: number }}
 *   `atS` is a time of the scene, `fromS` one of the recording
 */
export function planOf(take, lines) {
  let end = null;
  const blocks = take.map(({ index, role, fromS, toS }) => {
    const gap = lines[index]?.cutsIn ? -OVERLAP_S : BREATH_S;
    const atS = end === null ? 0 : Math.max(0, end + gap);
    const lengthS = toS - fromS;
    end = atS + lengthS;
    return { index, role, atS, lengthS, fromS };
  });
  return { blocks, lengthS: end ?? 0 };
}

/** Between which times of the recording own line `index` may lie: from the
 *  end of the own line before it to the start of the next one. */
export function bordersOf(take, index, recordedS) {
  const own = take.filter((a) => a.role === "own");
  const i = own.findIndex((a) => a.index === index);
  return { least: own[i - 1]?.toS ?? 0, most: own[i + 1]?.fromS ?? recordedS };
}

/** `take` with one end (`edge`: "fromS" or "toS") of own line `index` at `toS`,
 *  or as near to it as may be. */
export function moveBorder(take, index, edge, toS, recordedS) {
  const { least, most } = bordersOf(take, index, recordedS);
  return take.map((a) => {
    if (a.index !== index) return a;
    const [lo, hi] = edge === "fromS" ? [least, a.toS - SHORTEST_S] : [a.fromS + SHORTEST_S, most];
    return { ...a, [edge]: Math.min(hi, Math.max(lo, toS)) };
  });
}
