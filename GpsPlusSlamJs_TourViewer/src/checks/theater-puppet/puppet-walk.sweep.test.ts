/**
 * The start values of the page against three ways to move the hand, each with
 * the unrest of a real one. `PUPPET_SWEEP=1` prints the whole table.
 *
 * Why this test matters: a value that suits a careful hand may let a hasty
 * one jump where nobody wanted it. The values are guesses; this holds what
 * they do in the made room, so that a changed value or rule shows its price.
 */
import { expect, it } from "vitest";
import { leadThrough, wayThrough } from "../../test-support/puppet-hands";
import { CHAIR, madeRoom } from "./made-room";
import { DEFAULT_SETTINGS, type PuppetSettings } from "./puppet-settings";
import type { Hand } from "./puppet-walk";
import { createRoomMesh, type Point } from "./room-mesh";

const room = createRoomMesh(madeRoom());

interface Mover {
  /** How deep it presses, how long a swing and a mere lift take. */
  readonly pressM: number;
  readonly swingS: number;
  readonly liftS: number;
  /** How far it goes up and down as it leads: the arm, and the wrist. */
  readonly armM: number;
  readonly wristRad: number;
}
const MOVERS = {
  careful: {
    pressM: 0.09,
    swingS: 0.8,
    liftS: 2.4,
    armM: 0.01,
    wristRad: 0.02,
  },
  normal: { pressM: 0.14, swingS: 0.5, liftS: 1.6, armM: 0.02, wristRad: 0.04 },
  hasty: { pressM: 0.2, swingS: 0.3, liftS: 1, armM: 0.035, wristRad: 0.08 },
} as const satisfies Record<string, Mover>;

/** The height above the floor at which it is led, metres. */
const LED_M = 0.1;
const TRIES = 12;
/** So much of a rise is the wrist's; it grows with how far ahead it is. */
const WRIST_PART = 0.4;

function outcome(mover: Mover, settings: PuppetSettings, ledM = LED_M) {
  const { pressM, swingS, liftS, armM, wristRad } = mover;
  const reach = settings.aheadM / 0.6;
  let [missed, ledJumps, liftJumps, unwantedDucks, missedDucks] = [
    0, 0, 0, 0, 0,
  ];
  for (let i = 0; i < TRIES; i++) {
    const phase = (2 * Math.PI * i) / TRIES;
    const high = 0.7 + 0.1 * Math.sin(3 * phase);
    const rise = (high + pressM) * (1 - WRIST_PART + WRIST_PART * reach);
    const run = (
      stops: readonly (readonly [number, Point])[],
      lastS: number,
    ) => {
      const way = wayThrough(stops);
      const shaken = (t: number): Hand => {
        const { at, yaw } = way(t);
        const unrest =
          armM * Math.sin(2 * Math.PI * 1.7 * t + phase) +
          wristRad *
            settings.aheadM *
            Math.sin(2 * Math.PI * 1.1 * t + 2 * phase);
        return { at: [at[0], at[1] + unrest, at[2]], yaw };
      };
      return leadThrough(shaken, lastS, settings, () => room).map(
        (m) => m.state,
      );
    };
    const does = (states: ReturnType<typeof run>, doing: string) =>
      states.some((s) => s.doing === doing);
    const before: Point = [0.47, -pressM, 0.1];
    const over = (y: number): Point => [0.47, y, -0.37];

    const led = run(
      [
        [0, [-0.2, ledM, 0.9]],
        [2.5, [0.9, ledM, 0.7]],
      ],
      3,
    );
    if (does(led, "ducked")) unwantedDucks++;
    if (does(led, "flying")) ledJumps++;

    const start = [
      [0, [0.47, ledM, 0.3]],
      [0.4, before],
      [0.8, before],
    ] as const;
    if (!does(run(start, 0.8), "ducked")) missedDucks++;
    const swung = run([...start, [0.8 + swingS, over(rise - pressM)]], 3);
    const end = swung.at(-1)!.feet;
    const isThere = Math.abs(end[1] - CHAIR.to[1]) < 0.01;
    if (!(isThere && does(swung, "flying"))) missed++;

    const lifted = run([...start, [0.8 + liftS, over(rise - pressM)]], 4);
    if (does(lifted, "flying")) liftJumps++;
  }
  return { missed, missedDucks, unwantedDucks, ledJumps, liftJumps };
}

const SWEEPS: readonly (readonly [keyof PuppetSettings, readonly number[]])[] =
  [
    ["aheadM", [0.4, 0.5, 0.6, 0.8, 1]],
    ["duckM", [0.03, 0.05, 0.07, 0.1]],
    ["fullM", [0.12, 0.15, 0.2, 0.25]],
    ["jumpMps", [0.6, 0.8, 1, 1.2, 1.4, 1.8]],
    ["softS", [0, 0.03, 0.06, 0.1, 0.15]],
  ];

// How often a mere lift of a hasty hand jumps is no promise: at 1 s for 0.9 m
// it is faster than the jump asks for.
it("does what each hand wants at the start values", () => {
  for (const [name, mover] of Object.entries(MOVERS)) {
    const { liftJumps, ...others } = outcome(mover, DEFAULT_SETTINGS);
    expect(others, name).toEqual({
      ...{ missed: 0, missedDucks: 0, unwantedDucks: 0, ledJumps: 0 },
    });
    const most = { careful: 0, normal: 2, hasty: TRIES }[name]!;
    expect(liftJumps, name).toBeLessThanOrEqual(most);
  }
});

it.runIf(process.env["PUPPET_SWEEP"] === "1")(
  "prints the sweep",
  () => {
    const row = (name: string, settings: PuppetSettings, ledM = LED_M) =>
      [
        name,
        ...Object.values(MOVERS).map((mover) => {
          const o = outcome(mover, settings, ledM);
          return Object.values(o).join(" ");
        }),
      ].join(" | ");
    const rows = SWEEPS.flatMap(([key, values]) =>
      values.map((value) =>
        row(`${key}=${value}`, { ...DEFAULT_SETTINGS, [key]: value }),
      ),
    );
    for (const ledM of [0, 0.05, 0.15]) {
      for (const duckM of [0.03, 0.05, 0.1]) {
        const settings = { ...DEFAULT_SETTINGS, duckM };
        rows.push(row(`led at ${ledM} m, duckM=${duckM}`, settings, ledM));
      }
    }
    expect(rows.length).toBeGreaterThan(20);
    process.stdout.write(
      `of ${TRIES} each: missed jumps, missed ducks, unwanted ducks, jumps while led, jumps of a mere lift\n` +
        `value | ${Object.keys(MOVERS).join(" | ")}\n${rows.join("\n")}\n`,
    );
  },
  60_000,
);
