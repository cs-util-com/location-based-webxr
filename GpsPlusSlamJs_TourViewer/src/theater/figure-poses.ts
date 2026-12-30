/**
 * What a figure does: for each movement the skeletons it goes through, in one
 * plain table.
 *
 * Sidecar: `figure-poses.ts.md`.
 */

/** Degrees, unless something else is said. What is left out is as drawn. */
export interface PoseKey {
  /** When, from 0 to 1 of the movement. After the last comes the first. */
  readonly at: number;
  /** To where the body and the head look, from the viewer to the picture's
   *  right; the head on top of the body. */
  readonly turn?: number;
  readonly headTurn?: number;
  /** Up is more than 0. */
  readonly nod?: number;
  /** To the picture's right: the head on the neck, the body on the hips. */
  readonly tilt?: number;
  readonly lean?: number;
  /** The two arms. `free` is the one that can go farther. */
  readonly free?: ArmKey;
  readonly other?: ArmKey;
  readonly legR?: LegKey;
  readonly legL?: LegKey;
  /** From 0 to 1. */
  readonly loud?: number;
}

/** Where the upper and the lower arm point: 0 hangs down, 90 is out to its
 *  own side, 180 up. Less than 0 is across the body. */
interface ArmTo {
  readonly to: readonly [upper: number, lower: number];
}
/** How far they swing from how they are drawn, to where the body looks. */
interface Swing {
  readonly swing: readonly [upper: number, lower: number];
}
export type ArmKey = ArmTo | Swing;
export interface LegKey extends Swing {
  /** How far the foot is up, part of the height. */
  readonly lift?: number;
}

export interface Pose {
  readonly id: string;
  readonly name: string;
  readonly seconds: number;
  /** A limb that is held still in a walk does not take part. */
  readonly isWalk?: true;
  /** `free` is the arm that holds something then, where one does. */
  readonly isByHolder?: true;
  /** From when to when the drawing of its own is seen, where the figure has
   *  one: which of the sheet's, by its number from 0. */
  readonly own?: {
    readonly drawing: number;
    readonly from: number;
    readonly to: number;
  };
  readonly keys: readonly PoseKey[];
}

/** One step with the one leg, then the same with the other. */
const WALK_TURN = 48;

/** Arms before the body and the knees a little apart; `breath` from 0 to 1. */
const guarding = (at: number, breath: number): PoseKey => ({
  ...{ at, lean: 2 * breath, nod: -6 + 2 * breath, turn: 8 },
  free: { to: [38 + 3 * breath, 158 - 5 * breath] },
  other: { to: [36 + 3 * breath, 146 - 5 * breath] },
  legR: { swing: [-10 + 2 * breath, 16 - 3 * breath] },
  legL: { swing: [10 - 2 * breath, -16 + 3 * breath] },
});

export const POSES = [
  {
    id: "walking",
    name: "Walking",
    seconds: 1.3,
    isWalk: true,
    keys: [
      {
        ...{ at: 0, turn: WALK_TURN, lean: 2 },
        ...{ legR: { swing: [26, 0] }, legL: { swing: [-24, -6] } },
        ...{ free: { swing: [-20, 0] }, other: { swing: [20, 12] } },
      },
      {
        ...{ at: 0.25, turn: WALK_TURN, lean: 0 },
        legR: { swing: [2, 0] },
        legL: { swing: [8, -34], lift: 0.035 },
      },
      {
        ...{ at: 0.5, turn: WALK_TURN, lean: 2 },
        ...{ legR: { swing: [-24, -6] }, legL: { swing: [26, 0] } },
        ...{ free: { swing: [20, 12] }, other: { swing: [-20, 0] } },
      },
      {
        ...{ at: 0.75, turn: WALK_TURN, lean: 0 },
        legR: { swing: [8, -34], lift: 0.035 },
        legL: { swing: [2, 0] },
      },
    ],
  },
  {
    id: "talking",
    name: "Talking",
    seconds: 3.6,
    keys: [
      { at: 0, loud: 0 },
      { at: 0.08, loud: 1, nod: -4, free: { to: [28, 62] } },
      { at: 0.15, loud: 0.3, nod: 4, headTurn: 8, free: { to: [34, 105] } },
      { at: 0.22, loud: 0.9, nod: -6, headTurn: 10, free: { to: [28, 70] } },
      { at: 0.3, loud: 0.1, tilt: 5, headTurn: 8, free: { to: [34, 100] } },
      { at: 0.38, loud: 0.8, nod: -5, tilt: 5, free: { to: [26, 60] } },
      { at: 0.48, loud: 0 },
      { at: 0.58, loud: 0.9, nod: 5, headTurn: -10 },
      { at: 0.66, loud: 0.2, tilt: -5, headTurn: -12, other: { to: [26, 60] } },
      { at: 0.74, loud: 1, nod: -5, headTurn: -8, other: { to: [32, 95] } },
      { at: 0.86, loud: 0.2, nod: 2 },
    ],
  },
  {
    id: "looking",
    name: "Looking around and nodding",
    seconds: 7,
    keys: [
      { at: 0 },
      { at: 0.1, headTurn: 48, turn: 6 },
      { at: 0.2, headTurn: 44, turn: 16 },
      { at: 0.34, headTurn: -44, turn: -6 },
      { at: 0.45, headTurn: -40, turn: -16 },
      { at: 0.56 },
      { at: 0.64, nod: -24 },
      { at: 0.71, nod: 8 },
      { at: 0.78, nod: -24 },
      { at: 0.86, nod: 3 },
    ],
  },
  {
    id: "turning",
    name: "Turning around",
    seconds: 6,
    keys: [
      { at: 0 },
      { at: 0.15 },
      { at: 0.3, turn: 78, headTurn: 18 },
      { at: 0.45, turn: 180 },
      { at: 0.65, turn: 180 },
      { at: 0.8, turn: 258, headTurn: 18 },
      { at: 0.95, turn: 360 },
      { at: 1, turn: 360 },
    ],
  },
  {
    id: "raising",
    name: "Raising an arm",
    seconds: 3.6,
    keys: [
      { at: 0 },
      { at: 0.12, nod: -4 },
      { at: 0.32, free: { to: [150, 168] }, nod: 8, tilt: 5, lean: 3 },
      { at: 0.44, free: { to: [150, 150] }, nod: 8, tilt: 4, lean: 3 },
      { at: 0.56, free: { to: [152, 176] }, nod: 8, tilt: 5, lean: 3 },
      { at: 0.68, free: { to: [150, 160] }, nod: 6, tilt: 4, lean: 3 },
      { at: 0.88 },
    ],
  },
  {
    id: "stepping",
    name: "Stepping",
    seconds: 2.2,
    keys: [
      { at: 0 },
      {
        ...{ at: 0.2, lean: -4, tilt: 3 },
        legR: { swing: [-16, 14], lift: 0.09 },
        other: { swing: [10, 6] },
      },
      { at: 0.4, lean: 0 },
      { at: 0.5 },
      {
        ...{ at: 0.7, lean: 4, tilt: -3 },
        legL: { swing: [16, -14], lift: 0.09 },
        free: { swing: [-10, -6] },
      },
      { at: 0.9, lean: 0 },
    ],
  },
  {
    id: "hurt",
    name: "Hurt",
    seconds: 3.4,
    keys: [
      { at: 0 },
      {
        ...{ at: 0.1, lean: -20, nod: 10, tilt: -12 },
        ...{ free: { to: [40, 20] }, other: { to: [50, 80] } },
        legR: { swing: [-6, 8] },
      },
      {
        ...{ at: 0.25, lean: 14, nod: -22, tilt: 14, turn: 10 },
        ...{ free: { to: [18, -70] }, other: { to: [20, -50] } },
        ...{ legR: { swing: [8, -14] }, legL: { swing: [10, -16] } },
      },
      {
        ...{ at: 0.45, lean: 17, nod: -26, tilt: 10, turn: 10 },
        ...{ free: { to: [16, -78] }, other: { to: [18, -58] } },
        ...{ legR: { swing: [9, -16] }, legL: { swing: [11, -18] } },
      },
      {
        ...{ at: 0.65, lean: 14, nod: -22, tilt: 14, turn: 10 },
        ...{ free: { to: [18, -70] }, other: { to: [20, -50] } },
        ...{ legR: { swing: [8, -14] }, legL: { swing: [10, -16] } },
      },
      { at: 0.88 },
    ],
  },
  {
    id: "pointing",
    name: "Pointing",
    seconds: 3.4,
    keys: [
      { at: 0 },
      { at: 0.12, headTurn: -20 },
      { at: 0.28, free: { to: [84, 92] }, headTurn: -40, turn: -14, lean: 3 },
      { at: 0.4, free: { to: [78, 84] }, headTurn: -40, turn: -14, lean: 2 },
      { at: 0.5, free: { to: [86, 94] }, headTurn: -38, turn: -14, lean: 3 },
      { at: 0.66, free: { to: [84, 91] }, headTurn: 6, turn: -8, lean: 2 },
      { at: 0.86 },
    ],
  },
  {
    id: "strike",
    name: "Strike",
    seconds: 2.6,
    isByHolder: true,
    own: { drawing: 8, from: 0.44, to: 0.9 },
    keys: [
      { at: 0 },
      { at: 0.08 },
      // Back and up. The head turns little: with a body that leans, large ears
      // bear no more, and the whole strike would shrink with it.
      {
        ...{ at: 0.34, lean: -9, tilt: -4, nod: 4, turn: -5 },
        ...{ free: { to: [140, 208] }, other: { swing: [10, 8] } },
        legR: { swing: [-4, 6] },
      },
      {
        ...{ at: 0.44, lean: -10, tilt: -5, nod: 4, turn: -6 },
        ...{ free: { to: [144, 216] }, other: { swing: [12, 10] } },
        legR: { swing: [-4, 6] },
      },
      // Down across the body.
      {
        ...{ at: 0.54, lean: 13, tilt: 5, nod: -8, turn: 7 },
        ...{ free: { to: [-34, -52] }, other: { swing: [-14, -10] } },
        ...{ legR: { swing: [8, -12] }, legL: { swing: [8, -10] } },
      },
      {
        ...{ at: 0.66, lean: 12, tilt: 5, nod: -7, turn: 6 },
        ...{ free: { to: [-32, -48] }, other: { swing: [-13, -9] } },
        ...{ legR: { swing: [7, -11] }, legL: { swing: [7, -9] } },
      },
      { at: 0.96 },
    ],
  },
  {
    id: "cast",
    name: "Cast",
    seconds: 3.4,
    own: { drawing: 9, from: 0.24, to: 0.76 },
    keys: [
      { at: 0 },
      { at: 0.1, lean: -3, nod: -6 },
      {
        ...{ at: 0.34, lean: 3, nod: 9, loud: 0.8 },
        ...{ free: { to: [120, 158] }, other: { to: [60, 104] } },
      },
      {
        ...{ at: 0.5, lean: 4, nod: 7, tilt: 2, loud: 0.5 },
        ...{ free: { to: [124, 168] }, other: { to: [63, 112] } },
      },
      {
        ...{ at: 0.66, lean: 3, nod: 9, loud: 0.8 },
        ...{ free: { to: [120, 158] }, other: { to: [60, 104] } },
      },
      { at: 0.92 },
    ],
  },
  {
    id: "guard",
    name: "Guard",
    seconds: 4,
    own: { drawing: 10, from: 0.12, to: 0.84 },
    keys: [
      { at: 0 },
      { at: 0.04 },
      ...[0.2, 0.34, 0.48, 0.62, 0.74].map((at, n) => guarding(at, n % 2)),
      { at: 0.94 },
    ],
  },
] as const satisfies readonly Pose[];

export type PoseId = (typeof POSES)[number]["id"];
/** Those that a sheet of 16 has a drawing for. */
export const ACTS = ["strike", "cast", "guard"] as const satisfies PoseId[];
export type ActId = (typeof ACTS)[number];
