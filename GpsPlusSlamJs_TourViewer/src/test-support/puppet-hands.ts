/**
 * Made-up ways to move the hand that leads the puppet, for its tests and for
 * the sweep of its start values.
 */
import type { Hand, PuppetState } from "../checks/theater-puppet/puppet-walk";
import { createPuppetWalk } from "../checks/theater-puppet/puppet-walk";
import type { PuppetSettings } from "../checks/theater-puppet/puppet-settings";
import type { Point, Room } from "../checks/theater-puppet/room-mesh";

/** Where the hand is at a second. */
export type HandWay = (timeS: number) => Hand;

/** Goes from point to point, each at its second, softly at both ends. */
export function wayThrough(
  stops: readonly (readonly [timeS: number, at: Point])[],
  yaw = 0,
): HandWay {
  return (timeS) => {
    const next = stops.findIndex(([at]) => at > timeS);
    if (next === 0) return { at: stops[0]![1], yaw };
    if (next === -1) return { at: stops.at(-1)![1], yaw };
    const [[fromS, from], [toS, to]] = [stops[next - 1]!, stops[next]!];
    const k = (timeS - fromS) / (toS - fromS);
    const soft = k * k * (3 - 2 * k);
    const at = from.map((v, i) => v + (to[i]! - v) * soft);
    return { at: at as unknown as Point, yaw };
  };
}

/** Leads a figure for `lastsS` at `fps` frames a second. */
export function leadThrough(
  way: HandWay,
  lastsS: number,
  settings: PuppetSettings,
  roomAt: (timeS: number) => Room,
  fps = 60,
): { readonly timeS: number; readonly state: PuppetState }[] {
  const walk = createPuppetWalk();
  const all = [];
  for (let i = 0; i <= lastsS * fps; i++) {
    const timeS = i / fps;
    const state = walk.step(way(timeS), timeS, roomAt(timeS), settings)!;
    all.push({ timeS, state });
  }
  return all;
}
