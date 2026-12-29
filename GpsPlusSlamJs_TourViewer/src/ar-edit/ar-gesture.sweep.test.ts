/**
 * Why this sweep matters: the four thresholds were guessed. A threshold too
 * small lets the noise of a finger pick the meaning, one too large swallows
 * the start of every gesture. No phone was at hand, so simulated fingers say
 * how often the wrong meaning wins at each value, and which value would be
 * better than the default.
 *
 * - **Fingers:** 60 events a second for 0.3-0.9 s. Two styles: both fingers
 *   move, or the thumb stays and the other finger does it all. One finger may
 *   lag up to 60 ms behind. Each carries a slow tremor (sd as given) and 0.5 px
 *   of sensor noise.
 * - **What is meant:** a pinch (the span times 1.3-2.2, or that much smaller;
 *   drifting up to 25 px, turning up to 6 degrees), a twist (25-90 degrees;
 *   the span up to 10 % off, drifting up to 25 px), a shift (80-250 px; up to
 *   5 % and 5 degrees off). Spans 100-280 px.
 * - **Grace:** the second finger lands 0-120 ms after the first in most
 *   gestures, up to 350 ms in one of ten, while the first already moves.
 *
 * The table goes to AR_GESTURE_SWEEP_OUT (a file path) when set. Reported in
 * `two-finger-lock.ts.md`.
 */
import { writeFileSync } from "node:fs";

import { mulberry32 } from "gps-plus-slam-app-framework/utils/mulberry32";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_GESTURE_PARAMS,
  type GestureParams,
  type TouchTarget,
} from "./ar-gesture.js";
import { gesturePlayer } from "./ar-gesture-player.js";
import { phoneView } from "./ar-test-view.js";

const OUT = process.env["AR_GESTURE_SWEEP_OUT"];
const RUNS = OUT === undefined ? 300 : 3000;
const VIEW = phoneView();
const POSE = { x: 0, z: -4, liftM: 0.5, headingDeg: 0, sizeM: 1 };
const SCENE: TouchTarget = { part: null, itemId: null };
const MEANT = ["pinch", "twist", "shift"] as const;
type Meant = (typeof MEANT)[number];
const KIND = { pinch: "size", twist: "turn", shift: "lift" } as const;

interface Outcome {
  /** The first meaning settled was another one than meant. */
  readonly wrong: boolean;
  /** Nothing was settled at all. */
  readonly nothing: boolean;
  /** The share of the way that was over when the meaning was settled. */
  readonly lost: number;
  /** An edit nobody meant: the first finger's own. */
  readonly strayMove: boolean;
}

/** One gesture of a simulated hand. */
function simulate(
  meant: Meant,
  params: GestureParams,
  random: () => number,
  tremorPx: number,
): Outcome {
  const between = (a: number, b: number) => a + (b - a) * random();
  const gauss = () =>
    Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const sign = () => (random() < 0.5 ? -1 : 1);
  const span = between(100, 280);
  const deg = between(0, 180);
  const ratio = between(1.3, 2.2);
  const goal = {
    pinch: {
      scale: random() < 0.5 ? ratio : 1 / ratio,
      turn: between(-6, 6),
      shift: between(0, 25),
    },
    twist: {
      scale: between(0.9, 1.1),
      turn: sign() * between(25, 90),
      shift: between(0, 25),
    },
    shift: {
      scale: between(0.95, 1.05),
      turn: between(-5, 5),
      shift: between(80, 250),
    },
  }[meant];
  const thumbStays = meant !== "shift" && random() < 0.5;
  const way = between(0, 2 * Math.PI);
  const corner = (side: 1 | -1, t: number) => {
    const a = ((deg + goal.turn * t) * Math.PI) / 180;
    const half = (side * span * (1 + (goal.scale - 1) * t)) / 2;
    const own = { x: Math.cos(a) * half, y: Math.sin(a) * half };
    return {
      x: 206 + own.x + Math.cos(way) * goal.shift * t,
      y: 500 + own.y + Math.sin(way) * goal.shift * t,
    };
  };
  const at = (side: 1 | -1, t: number) => {
    if (!thumbStays) return corner(side, t);
    // The thumb rests; the other finger makes the whole change.
    const thumb = corner(-1, t);
    const rest = corner(-1, 0);
    const p = corner(side, t);
    return { x: p.x - thumb.x + rest.x, y: p.y - thumb.y + rest.y };
  };
  const ms = between(300, 900);
  const lag = [between(0, 60), between(0, 60)] as const;
  const landsMs = random() < 0.1 ? between(120, 350) : between(0, 120);
  const ease = (tMs: number) => {
    const t = Math.min(1, Math.max(0, tMs / ms));
    return t * t * (3 - 2 * t);
  };
  const tremor = [
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ];
  const finger = (i: 0 | 1, tMs: number) => {
    const slow = tremor[i]!;
    // A slow wander that stays within its spread.
    slow.x = slow.x * 0.9 + gauss() * tremorPx * 0.436;
    slow.y = slow.y * 0.9 + gauss() * tremorPx * 0.436;
    const p = at(i === 0 ? -1 : 1, ease(tMs - lag[i]));
    return [
      i + 1,
      p.x + slow.x + gauss() * 0.5,
      p.y + slow.y + gauss() * 0.5,
    ] as const;
  };
  const player = gesturePlayer({ view: VIEW, pose: POSE, params });
  const [, x1, y1] = finger(0, 0);
  player.down(1, x1, y1, SCENE, 0);
  let settled: { kind: string | null; t: number } | null = null;
  let both = false;
  for (let tMs = 16; tMs < ms + 100; tMs += 16) {
    if (!both && tMs >= landsMs) {
      const [, x2, y2] = finger(1, tMs);
      player.down(2, x2, y2, SCENE, tMs);
      both = true;
      continue;
    }
    player.move(finger(0, tMs), ...(both ? [finger(1, tMs)] : []));
    const { now } = player.last.state;
    if (settled === null && now.phase === "two" && now.lockedAt !== null) {
      settled = { kind: now.kind, t: ease(tMs) };
    }
  }
  return {
    wrong: settled !== null && settled.kind !== KIND[meant],
    nothing: settled === null,
    lost: settled?.t ?? 1,
    strayMove: player.edits.length > 0,
  };
}

interface Row {
  readonly wrong: Record<Meant, number>;
  readonly nothing: number;
  readonly lost: number;
  readonly strayMove: number;
}

function measure(params: GestureParams, tremorPx: number): Row {
  const random = mulberry32(7);
  const wrong = { pinch: 0, twist: 0, shift: 0 };
  let nothing = 0;
  let lost = 0;
  let strayMove = 0;
  for (const meant of MEANT) {
    for (let i = 0; i < RUNS; i++) {
      const o = simulate(meant, params, random, tremorPx);
      if (o.wrong) wrong[meant] += 1 / RUNS;
      if (o.nothing) nothing += 1 / (3 * RUNS);
      lost += o.lost / (3 * RUNS);
      if (o.strayMove) strayMove += 1 / (3 * RUNS);
    }
  }
  return { wrong, nothing, lost, strayMove };
}

const D = DEFAULT_GESTURE_PARAMS;
const withLock = (lock: Partial<GestureParams["lock"]>): GestureParams => ({
  ...D,
  lock: { ...D.lock, ...lock },
});
const SWEEPS: readonly (readonly [
  string,
  readonly number[],
  (v: number) => GestureParams,
])[] = [
  ["pinch %", [4, 6, 8, 10, 12, 15], (v) => withLock({ pinchShare: v / 100 })],
  ["twist deg", [5, 7, 10, 12, 15, 20], (v) => withLock({ twistDeg: v })],
  ["shift px", [10, 16, 20, 24, 30, 40], (v) => withLock({ shiftPx: v })],
  ["grace ms", [100, 150, 200, 250, 300, 350], (v) => ({ ...D, graceMs: v })],
];

const mean = (r: Row) => (r.wrong.pinch + r.wrong.twist + r.wrong.shift) / 3;
const pc = (v: number) => `${(v * 100).toFixed(1)} %`;

function sweepTable(): string {
  const lines: string[] = [];
  for (const tremorPx of [1, 2, 3]) {
    for (const [name, values, paramsOf] of SWEEPS) {
      for (const value of values) {
        const row = measure(paramsOf(value), tremorPx);
        lines.push(
          `tremor ${tremorPx} px, ${name} ${value}: wrong ${pc(mean(row))}` +
            ` (pinch ${pc(row.wrong.pinch)}, twist ${pc(row.wrong.twist)},` +
            ` shift ${pc(row.wrong.shift)}), nothing ${pc(row.nothing)},` +
            ` way before the lock ${pc(row.lost)}, stray move ${pc(row.strayMove)}`,
        );
      }
    }
  }
  return `${lines.join("\n")}\n`;
}

/**
 * How far past the ground a finger goes that only wants to let the item down
 * onto it: the item stops, the person sees it and stops as well. The finger
 * comes at 40-350 px/s, slower ones more often, is told of the stop after
 * 150-350 ms and needs 80 ms more to rest.
 */
function overshootsPx(): number[] {
  const random = mulberry32(11);
  const between = (a: number, b: number) => a + (b - a) * random();
  return Array.from({ length: 20_000 }, () => {
    const speed = 40 * (350 / 40) ** random();
    return (speed * (between(150, 350) + 40)) / 1000;
  });
}

// Why: the catch is what tells "onto the ground" from "into it". Too short, an
// item let down is buried by chance; too long, the finger runs out of screen.
it("catches four of five fingers that meant the ground, and leaves room below", () => {
  const overshoots = overshootsPx();
  const buried = (catchPx: number) =>
    overshoots.filter((px) => px > catchPx).length / overshoots.length;
  const table = [16, 24, 32, 48, 64, 96].map((v) => [v, buried(v)] as const);
  if (OUT !== undefined) {
    writeFileSync(
      `${OUT}.catch`,
      table
        .map(([v, share]) => `catch ${v} px: buried ${pc(share)}`)
        .join("\n"),
    );
  }
  expect(buried(D.catchPx)).toBeLessThan(0.21);
  expect(buried(32)).toBeGreaterThan(0.4);
  // From a handle in the middle of a 915 px screen, 2.5 m away: 40 cm deep.
  expect(D.catchPx + 40 / 0.33).toBeLessThan(915 / 3);
});

describe("the thresholds, over simulated fingers with 2 px of tremor", () => {
  const wrongAt = (lock: Partial<GestureParams["lock"]>) =>
    measure(withLock(lock), 2).wrong;

  it("reads what is meant at the defaults in at least 19 gestures of 20", () => {
    expect(mean(measure(D, 2))).toBeLessThan(0.05);
  });

  it("would read worse with a pinch at 4 %, a twist at 15 degrees or a shift at 16 px", () => {
    expect(wrongAt({ pinchShare: 0.04 }).shift).toBeGreaterThan(0.12);
    expect(wrongAt({ twistDeg: 15 }).twist).toBeGreaterThan(0.12);
    expect(wrongAt({ shiftPx: 16 }).twist).toBeGreaterThan(0.12);
  });

  it.runIf(OUT !== undefined)("writes the whole table", () => {
    const table = sweepTable();
    writeFileSync(OUT!, table);
    expect(table).toContain("grace ms 350");
  });
});
