// The simulated room in numbers: metres, y up, the middle of the floor at 0.
// What is built from these stands exactly there, so a measured point can be
// compared with the truth.

export const ROOM = { width: 6, depth: 5, height: 2.5 };
const BACK = -ROOM.depth / 2;
const LEFT = -ROOM.width / 2;

/** `[low corner, high corner]` of the plain blocks. */
export const BLOCKS = {
  basin: [
    [-0.3, 0.7, BACK],
    [0.3, 0.85, BACK + 0.45],
  ],
  door: [
    [LEFT, 0, -1],
    [LEFT + 0.04, 2.05, -0.1],
  ],
  table: [
    [-2.2, 0.71, 0.5],
    [-1, 0.75, 1.2],
  ],
};
/** A box on the floor, turned about its middle. */
export const BOX = { at: [1.7, 0.2, -0.3], size: [0.6, 0.4, 0.4], turnDeg: 25 };

/** The middle line of a pipe: two ends and four bends, around the corner. */
export const PIPE = [
  [0.6, 0.4, BACK + 0.08],
  [1.3, 0.4, BACK + 0.08],
  [1.3, 1.1, BACK + 0.08],
  [2.92, 1.1, BACK + 0.08],
  [2.92, 1.1, -1.2],
  [2.92, 2, -1.2],
];

/** Two marks on the back wall, one metre apart, for the repeat tests. */
export const MARKS = [
  [-1.6, 1.3, BACK],
  [-0.6, 1.3, BACK],
];

function boxCorner(side, front) {
  const turn = (BOX.turnDeg * Math.PI) / 180;
  const [x, z] = [(side * BOX.size[0]) / 2, (front * BOX.size[2]) / 2];
  return [
    BOX.at[0] + x * Math.cos(turn) + z * Math.sin(turn),
    BOX.at[1] + BOX.size[1] / 2,
    BOX.at[2] - x * Math.sin(turn) + z * Math.cos(turn),
  ];
}

const topOf = (name, [low, high]) => ({
  [`${name} back left`]: [low[0], high[1], low[2]],
  [`${name} back right`]: [high[0], high[1], low[2]],
  [`${name} front right`]: [high[0], high[1], high[2]],
  [`${name} front left`]: [low[0], high[1], high[2]],
});
const [doorLow, doorHigh] = BLOCKS.door;

/** Every known place by its name, as `[x, y, z]`. */
export const TRUE_POINTS = {
  ...topOf('basin', BLOCKS.basin),
  ...topOf('table', BLOCKS.table),
  'box back left': boxCorner(-1, -1),
  'box back right': boxCorner(1, -1),
  'box front right': boxCorner(1, 1),
  'box front left': boxCorner(-1, 1),
  // Seen from inside of the room.
  'door bottom left': [doorHigh[0], doorLow[1], doorHigh[2]],
  'door top left': [doorHigh[0], doorHigh[1], doorHigh[2]],
  'door top right': [doorHigh[0], doorHigh[1], doorLow[2]],
  'door bottom right': [doorHigh[0], doorLow[1], doorLow[2]],
  'pipe start': PIPE[0],
  'pipe bend 1': PIPE[1],
  'pipe bend 2': PIPE[2],
  'pipe bend 3': PIPE[3],
  'pipe bend 4': PIPE[4],
  'pipe end': PIPE[5],
  'mark A': MARKS[0],
  'mark B': MARKS[1],
};

/** The known place next to a point: `{ name, distanceM }`. */
export function nearestTruth(position) {
  let best = null;
  for (const [name, at] of Object.entries(TRUE_POINTS)) {
    const distanceM = Math.hypot(...at.map((v, i) => v - position[i]));
    if (!best || distanceM < best.distanceM) best = { name, distanceM };
  }
  return best;
}
