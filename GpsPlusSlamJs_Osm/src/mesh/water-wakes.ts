/**
 * The wakes of a bridge's pillars in the current: where the water is slower,
 * whirls to the left and right in turn, and carries foam.
 *
 * @see water-wakes.ts.md
 */

import type { EnuPoint } from "./enu.js";
import type { Current } from "./water-current.js";

/** Where a pillar stands in the water, and its sides, metres. */
export interface WaterPillar {
  readonly x: number;
  readonly y: number;
  /** The unit vector along the bridge. */
  readonly along: EnuPoint;
  /** The pillar's size along the bridge and across it. */
  readonly alongM: number;
  readonly acrossM: number;
}

/** How far behind a pillar its wake is seen, metres. */
export const WAKE_M = 70;
/** A thin pillar has the wake of one this wide, or no triangle could show it. */
const LEAST_HALF_M = 1.5;
/** Slower water has no wake, metres a second. */
const LEAST_SPEED = 0.05;
/**
 * The fastest the water runs in a wake, in river speeds: a little over what one
 * pillar's whirls make of it (1.4 to 1.55), so that only rows meet it.
 */
const MOST_SPEED = 1.7;
/** The squares pillars are looked up in, metres: more than a wake is long. */
const SQUARE_M = 100;

interface Source {
  readonly x: number;
  readonly y: number;
  /** The unit vector of the current. */
  readonly dx: number;
  readonly dy: number;
  readonly speed: number;
  /** Half the pillar's size across the current and along it. */
  readonly half: number;
  readonly long: number;
}

export interface Wakes {
  /** Whether a place lies in a wake or right beside one. */
  readonly isNear: (x: number, y: number) => boolean;
  /** The wake at a place, 0 to 1, and what it adds to the current. */
  readonly at: (
    x: number,
    y: number,
  ) => { readonly wake: number; readonly flow: readonly [number, number] };
}

const smooth = (from: number, to: number, value: number): number => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

const keyOf = (col: number, row: number): number => row * 65_536 + col;
const NONE = Object.freeze({ wake: 0, flow: [0, 0] as const });

/** The place seen from a pillar: metres down the current and to its side. */
const seenFrom = ({ x, y, dx, dy }: Source, px: number, py: number) =>
  [(px - x) * dx + (py - y) * dy, (px - x) * -dy + (py - y) * dx] as const;

/** How wide a wake is `down` metres behind its pillar. */
const widthOf = (half: number, down: number): number =>
  half + 0.8 + Math.max(0, down) * 0.04;

/** What one pillar does `down` metres behind it and `beside` metres aside. */
function wakeOf(
  { half, long, speed }: Source,
  downFromMiddle: number,
  beside: number,
): readonly [wake: number, down: number, side: number] {
  const down = downFromMiddle - long;
  if (down < -2 * long - 6 || down > WAKE_M) return [0, 0, 0];
  const width = widthOf(half, down);
  const across = Math.exp(-((beside / width) ** 2) * 0.8);
  const wake =
    across *
    (down < 0
      ? smooth(-2 * long - 6, 0, down) * 0.45
      : 1 - smooth(8, WAKE_M, down));
  let [slower, aside] = [-0.85 * speed * wake, 0];
  if (down <= 0) return [wake, slower, aside];
  for (let i = 0; i < 5; i += 1) {
    const hand = i % 2 === 0 ? 1 : -1;
    const r = half * 1.6 + i * 0.5;
    const ahead = down - half * (1.5 + 4.5 * i);
    const off = beside - hand * (half * 0.6 + i * 0.4);
    const turn =
      hand *
      speed *
      1.5 *
      Math.exp(-(ahead ** 2 + off ** 2) / r ** 2) *
      (1 - i / 6);
    slower += (turn * off) / r;
    aside -= (turn * ahead) / r;
  }
  return [wake, slower, aside];
}

/**
 * What is added to a river of (`dx`, `dy`) times `speed`, shortened until river
 * and addition together keep to {@link MOST_SPEED}: whirls of pillars one behind
 * the other lie on each other and would add up.
 */
function limited(
  { dx, dy, speed }: Source,
  east: number,
  north: number,
): readonly [number, number] {
  const [x, y] = [dx * speed + east, dy * speed + north];
  const kept = Math.min(1, (MOST_SPEED * speed) / Math.hypot(x, y));
  return kept < 1
    ? [x * kept - dx * speed, y * kept - dy * speed]
    : [east, north];
}

/** The wakes of the pillars that stand in water that flows. */
export function wakesOf(
  pillars: readonly WaterPillar[],
  current: Current,
): Wakes {
  const squares = new Map<number, Source[]>();
  for (const { x, y, along, alongM, acrossM } of pillars) {
    const [east, north] = current(x, y);
    const speed = Math.hypot(east, north);
    if (speed < LEAST_SPEED) continue;
    const [dx, dy] = [east / speed, north / speed];
    // THE BRIDGE MAY CROSS AT AN ANGLE: the box's reach along both ways.
    const down = Math.abs(dx * along.x + dy * along.y);
    const over = Math.abs(dy * along.x - dx * along.y);
    const source: Source = {
      x,
      y,
      dx,
      dy,
      speed,
      half: Math.max(LEAST_HALF_M, (over * alongM + down * acrossM) / 2),
      long: (down * alongM + over * acrossM) / 2,
    };
    const [col, row] = [Math.floor(x / SQUARE_M), Math.floor(y / SQUARE_M)];
    for (let r = row - 1; r <= row + 1; r += 1) {
      for (let c = col - 1; c <= col + 1; c += 1) {
        const all = squares.get(keyOf(c, r));
        if (all === undefined) squares.set(keyOf(c, r), [source]);
        else all.push(source);
      }
    }
  }
  const around = (x: number, y: number) =>
    squares.get(keyOf(Math.floor(x / SQUARE_M), Math.floor(y / SQUARE_M)));
  return {
    isNear: (x, y) =>
      around(x, y)?.some((source) => {
        const [down, beside] = seenFrom(source, x, y);
        const { half, long } = source;
        return (
          down > -long - 8 &&
          down < WAKE_M + long &&
          Math.abs(beside) < 1.5 * widthOf(half, down - long) + 3
        );
      }) === true,
    at(x, y) {
      const sources = around(x, y);
      if (sources === undefined) return NONE;
      let [wake, east, north] = [0, 0, 0];
      let strongest = sources[0]!;
      for (const source of sources) {
        const [down, beside] = seenFrom(source, x, y);
        const [one, slower, aside] = wakeOf(source, down, beside);
        if (one > wake) [wake, strongest] = [one, source];
        east += source.dx * slower - source.dy * aside;
        north += source.dy * slower + source.dx * aside;
      }
      return { wake, flow: limited(strongest, east, north) };
    },
  };
}
