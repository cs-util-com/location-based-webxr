// The place of the scene in metres: x along the wall, y away from it, z up.
// Everything here is made up for the illustration.

export type P2 = readonly [number, number];
export type P3 = readonly [number, number, number];

/** What the text can ask for; the page starts with `lost`. */
export type SceneName = "lost" | "look" | "walk" | "move" | "real";

export const CODE = { size: 1.5, z: 1.6 };
export const WALL = { w: 2.2, d: 0.25, h: 2.7 };
export const PHONE = { w: 0.74, h: 1.36, z: 1.3 };
/** Where the phone starts, and how far the walk goes. */
export const START: P2 = [0.4, 2.8];
export const WALK = 6;
/** Where the loose print hangs, seen from its place on the wall. */
export const HOME: P2 = [0.15, -2.75];
/** The white bases, one for each orange block. */
export const STOPS: readonly P2[] = [
  [2.6, 0.9],
  [5, 1.2],
  [2.6, 5.85],
];
/** Possible places of the blocks while nothing is known: shift and turn. */
export const DOUBT: readonly P3[] = [
  [0.7, -1.1, 0.16],
  [-1.3, 0.5, -0.2],
  [1.2, 0.9, 0.3],
  [-0.5, -1.3, -0.34],
  [-1.5, -0.6, 0.12],
];
/** Where GPS puts the walker: how far along the path, and how far beside it. */
export const FIXES: readonly P2[] = [
  [0.1, 0.5],
  [0.16, -0.62],
  [0.24, 0.34],
  [0.3, -0.3],
  [0.38, 0.66],
  [0.45, -0.5],
  [0.52, 0.22],
  [0.59, -0.7],
  [0.66, 0.5],
  [0.73, -0.2],
  [0.8, 0.62],
  [0.87, -0.46],
  [0.94, 0.3],
];

export interface View {
  az: number;
  el: number;
  at: P3;
  wide: number;
  tall: number;
}
/** How each scene is looked at: direction, middle, and what has to fit. */
export const VIEWS: Readonly<Record<SceneName, View>> = {
  lost: { az: 0.6, el: 0.66, at: [1.95, 1.7, 0.3], wide: 7.9, tall: 7.4 },
  look: { az: 0.42, el: 0.52, at: [0.5, 1.5, 1.15], wide: 4.7, tall: 4.9 },
  walk: { az: 0.6, el: 0.7, at: [2.3, 2.2, 0.2], wide: 9, tall: 7.8 },
  move: { az: 0.6, el: 0.7, at: [2.25, 1.6, 0.45], wide: 8.4, tall: 7.4 },
  real: { az: 0, el: 0.0001, at: [0, 0, CODE.z], wide: 2.35, tall: 2.5 },
};

/** What is drawn at this moment. */
export interface Now {
  az: number;
  el: number;
  x: number;
  y: number;
  z: number;
  wide: number;
  tall: number;
  /** 1: the phone does not know where it is, 0: it does. */
  doubt: number;
  /** The print, seen from its place on the wall. */
  sx: number;
  sy: number;
  /** The phone and the direction it looks. */
  px: number;
  py: number;
  turn: number;
  /** How far the wall stands from its measured place. */
  mx: number;
  my: number;
  /** 1: only the code is left, flat on the screen. */
  front: number;
  beam: number;
  walk: number;
  /** How far along the path the phone is, 0 to 1. */
  fix: number;
  /** 1: GPS rings go out from the phone. */
  ring: number;
}

export const firstLook = (): Now => ({
  az: 0.6,
  el: 0.66,
  x: 1.95,
  y: 1.7,
  z: 0.45,
  wide: 7.9,
  tall: 7.4,
  doubt: 1,
  sx: HOME[0],
  sy: HOME[1],
  px: START[0],
  py: START[1],
  turn: -Math.PI / 2,
  mx: 0,
  my: 0,
  front: 0,
  beam: 0,
  walk: 0,
  fix: 0,
  ring: 1,
});
