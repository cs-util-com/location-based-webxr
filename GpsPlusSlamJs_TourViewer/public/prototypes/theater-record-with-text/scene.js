// The scene as the strip shows it and as it is played: when each voice sounds.
// The time an own turn took is kept as it was, the voice in it and the waits
// around it, so whoever comes later is moved and never cut. Pure; seconds.
import { SPAN } from "./voice-span.js";
import { breathBefore, lengthOf, roleOf } from "./turns.js";

/** Nobody waits before the very first word: only so much is kept of that. */
export const LEAD_S = 0.5;
/** A shorter block cannot be taken hold of. */
export const SHORTEST_S = 0.2;
/** A wait that differs by less is not shown. */
const SAME_S = 0.05;

/** Each line that sounds or passes, and how long all of it is. `entryOf` gives
 *  what was said of an own line. */
function layOut(run, entryOf) {
  const blocks = [];
  /** When each line's turn begins. */
  const turnsS = [];
  let atS = 0;
  /** The last recorded voice: an own line may lie over it. */
  let voice = { atS: 0, endS: 0 };
  for (const line of run.lines) {
    const role = roleOf(run, line);
    const { index, who } = line;
    const entry = role === "own" ? entryOf(index) : null;
    const cutS = entry ? (entry.cutS ?? null) : index === run.at ? run.cutS : null;
    if (cutS !== null) atS = voice.atS + cutS;
    else if (role !== "own") atS = Math.max(atS, voice.endS);
    atS += breathBefore(run, index);
    turnsS.push(atS);
    if (entry) {
      // From where the voice was found, so that a crop moves nobody.
      const skipS = index === 0 ? Math.max(0, entry.foundS - entry.beganS - LEAD_S) : 0;
      const { fromS, toS, beganS, endS } = entry;
      blocks.push({ index, who, role, atS: atS + fromS - beganS - skipS, lengthS: toS - fromS, fromS });
      atS += endS - beganS - skipS;
      continue;
    }
    const lengthS = lengthOf(run, line);
    if (role !== "own") blocks.push({ index, who, role, atS, lengthS });
    if (role === "voiced") voice = { atS, endS: atS + lengthS };
    atS += lengthS;
  }
  return { blocks, turnsS, lengthS: Math.max(atS, voice.endS) };
}

/** The scene before anybody acted here: the others as they were recorded, with
 *  room for the own lines by estimate. */
export const planOf = (run) => layOut({ ...run, cutS: null }, () => null);

/** The quiet in the recorded figure's lane before each of its lines. */
function gapsOf(blocks) {
  let endS = 0;
  return new Map(
    blocks
      .filter((b) => b.role === "voiced")
      .map(({ index, atS, lengthS }) => {
        const gapS = atS - endS;
        endS = atS + lengthS;
        return [index, { gapS, atS }];
      }),
  );
}

/**
 * The scene with what was said. A `said` entry may have been cropped.
 * @returns {{ blocks: object[], turnsS: number[], lengthS: number,
 *   waits: { index, atS, lengthS }[] }} `turnsS`: by line, when its turn begins;
 *   `waits`: how much longer the recorded figure pauses before a line of its
 *   own than it did when it was recorded
 */
export function sceneOf(run) {
  // The line that was found first tells where the scene begins.
  const entryOf = (index) => {
    const entry = run.said.find((e) => e.index === index);
    return entry && { ...entry, foundS: entry.foundS ?? entry.fromS };
  };
  const scene = layOut(run, entryOf);
  const planned = gapsOf(planOf(run).blocks);
  const waits = [...gapsOf(scene.blocks)].flatMap(([index, { gapS, atS }]) => {
    const lengthS = gapS - planned.get(index).gapS;
    return lengthS > SAME_S ? [{ index, atS: atS - lengthS, lengthS }] : [];
  });
  return { ...scene, waits };
}

/** Between which times an end of this line can be pulled: its own turn, without
 *  the sound of the tap. */
export const boundsOf = ({ beganS, endS, toS }) => ({ least: beganS, most: Math.max(toS, endS - SPAN.tapLeadS) });

/** `run` with one end (`edge`: "fromS" or "toS") of own line `index` at `atS`,
 *  or as near to it as may be. */
export function crop(run, index, edge, atS) {
  const said = run.said.map((e) => {
    if (e.index !== index) return e;
    const bounds = e.bounds ?? boundsOf(e);
    const [lo, hi] = edge === "fromS" ? [bounds.least, e.toS - SHORTEST_S] : [e.fromS + SHORTEST_S, bounds.most];
    return { ...e, bounds, foundS: e.foundS ?? e.fromS, [edge]: Math.max(lo, Math.min(hi, atS)) };
  });
  return { ...run, said };
}
