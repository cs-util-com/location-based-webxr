// The small sunlit square and the virtual things in it, as meshes.

import { cross, map3, MATERIAL, Mesh, TAU, unit } from "./mesh";
import { CODE, DOTS, PIN, PLINTH_HEIGHT, type Vec3 } from "./places";

export const PLINTH_WIDTH = 1.16;

/** x, y, size, turn */
export const TREES: readonly (readonly [number, number, number, number])[] = [
  [-6.6, 1.6, 1, 0.3],
  [-5.2, 8.2, 1.12, 1.9],
  [6.8, 6.4, 1.08, 4.1],
  [7.6, -1.6, 0.96, 2.6],
  [-7.2, -6.4, 1.04, 5.2],
  [3.4, -9.6, 1.1, 0.9],
  [1.2, 11.5, 0.98, 3.3],
];
/** x, y, turn */
export const BENCHES: readonly Vec3[] = [
  [4.1, 3.7, -0.9],
  [-4.3, 3.6, 0.8],
  [4.9, -4.6, 0.75],
];

const SAND: Vec3 = [0.8, 0.74, 0.65];
const GREY: Vec3 = [0.76, 0.75, 0.72];
const CREAM: Vec3 = [0.83, 0.78, 0.7];
const CLAY: Vec3 = [0.72, 0.65, 0.57];
/** x, y, width, depth, height, plaster */
const HOUSES: readonly (readonly [
  number,
  number,
  number,
  number,
  number,
  Vec3,
])[] = [
  [-15, 19, 14, 8, 11, SAND],
  [-0.5, 21, 14.6, 8, 14, GREY],
  [14.4, 19, 15, 8, 10.6, CREAM],
  [21, 4, 8, 21, 13, CLAY],
  [21, -14, 8, 14, 10.4, GREY],
  [-21, 4, 8, 21, 12.4, CREAM],
  [-21, -14, 8, 14, 14, SAND],
  [-9, -22, 15, 8, 10.8, CLAY],
  [7.5, -22, 17.8, 8, 13.2, CREAM],
];

const STEEL: Vec3 = [0.13, 0.14, 0.15];
const OAK: Vec3 = [0.5, 0.33, 0.19];
const LIME: Vec3 = [0.78, 0.74, 0.67];
const BARK: Vec3 = [0.25, 0.2, 0.16];
const GOLD: Vec3 = [1, 0.5, 0.02];
const WHITE: Vec3 = [1, 1, 1];

/** Repeatable random numbers, so the leaves are the same on every visit. */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a * 16807) % 2147483647;
    return a / 2147483647;
  };
}

/** What stands close by and throws a shadow. */
function near(): Mesh {
  const mesh = new Mesh();
  // The plinth: one block of stone on a recessed foot.
  const foot = PLINTH_WIDTH - 0.16;
  mesh.box([0, 0, 0], [foot, foot, 0.08], [0.3, 0.29, 0.27]);
  mesh.box(
    [0, 0, 0.07],
    [PLINTH_WIDTH, PLINTH_WIDTH, PLINTH_HEIGHT - 0.07],
    LIME,
  );
  for (const [x, y, turn] of BENCHES) {
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    for (const a of [-0.72, 0.72]) {
      mesh.box([x + c * a, y + s * a, 0], [0.3, 0.42, 0.4], LIME, { turn });
    }
    for (const b of [-0.18, 0, 0.18]) {
      mesh.box([x - s * b, y + c * b, 0.4], [2.1, 0.15, 0.055], OAK, { turn });
    }
  }
  for (const [x, y, k] of TREES) {
    mesh.bar(
      [x, y, 0],
      [x + 0.05, y, 2.7 * k],
      [0.13 * k, 0.085 * k],
      BARK,
      MATERIAL.stone,
    );
    for (const a of [0.4, 2.3, 4.4]) {
      mesh.bar(
        [x + 0.04, y, 2.35 * k],
        [x + Math.cos(a) * 0.8 * k, y + Math.sin(a) * 0.8 * k, 3.7 * k],
        [0.06, 0.03],
        BARK,
        MATERIAL.stone,
        7,
      );
    }
    mesh.disc([x, y, 0], [0.75, 0.012], [0.16, 0.13, 0.1]);
  }
  // The printed code on its post.
  const [qx, qy, qz] = CODE;
  mesh.box([qx, qy + 0.03, 0], [0.05, 0.03, qz + 0.1], STEEL);
  mesh.box([qx, qy + 0.03, 0], [0.3, 0.24, 0.015], STEEL);
  mesh.box([qx, qy, qz - 0.25], [0.5, 0.025, 0.5], [0.9, 0.9, 0.9], {
    front: MATERIAL.code,
  });
  return mesh;
}

/** The ground and the houses around the square. */
function far(): Mesh {
  const mesh = new Mesh();
  mesh.quad(
    [
      [-90, -90, 0],
      [90, -90, 0],
      [90, 90, 0],
      [-90, 90, 0],
    ],
    [0, 0, 1],
    [0.6, 0.57, 0.52],
    MATERIAL.paving,
  );
  for (const [x, y, sx, sy, h, plaster] of HOUSES) {
    mesh.box([x, y, 0], [sx, sy, h], plaster, { side: MATERIAL.wall });
    mesh.box([x, y, h], [sx + 0.5, sy + 0.5, 0.35], [0.7, 0.67, 0.61]);
    mesh.box([x, y, h + 0.35], [sx - 2, sy - 2, 1.7], [0.33, 0.35, 0.37]);
  }
  return mesh;
}

function sky(): Mesh {
  const mesh = new Mesh();
  mesh.sheet(
    24,
    8,
    (q, k) => [
      Math.cos(q * TAU) * 120 * Math.cos(k * 1.5),
      Math.sin(q * TAU) * 120 * Math.cos(k * 1.5),
      Math.sin(k * 1.5) * 120 - 2,
    ],
    WHITE,
    MATERIAL.sky,
  );
  return mesh;
}

/** One crown of single leaves; every tree is a turned and scaled copy. */
function crown(): Mesh {
  const mesh = new Mesh();
  const rnd = random(7);
  for (let i = 0; i < 2600; i++) {
    const z = rnd() * 2 - 1;
    const a = rnd() * TAU;
    const q = Math.sqrt(1 - z * z);
    const outward: Vec3 = [Math.cos(a) * q, Math.sin(a) * q, z];
    const bump =
      1 + 0.09 * Math.sin(a * 3 + z * 4) + 0.07 * Math.sin(a * 5 - z * 6);
    const r = (0.62 + 0.38 * Math.sqrt(rnd())) * bump;
    const place: Vec3 = [
      outward[0] * r * 1.75,
      outward[1] * r * 1.75,
      4.1 + outward[2] * r * 1.5,
    ];
    const t = unit([rnd() - 0.5, rnd() - 0.5, rnd() - 0.7]);
    const w = unit(cross(t, unit([rnd() - 0.5, rnd() - 0.5, rnd() - 0.5])));
    const l = 0.13 + rnd() * 0.07;
    const g = 0.75 + rnd() * 0.5;
    const normal = unit(
      map3(outward, (x, k) => x + (rnd() - 0.5) * 0.7 + (k === 2 ? 0.25 : 0)),
    );
    const at = (u: number, s: number): Vec3 =>
      map3(place, (x, k) => x + t[k] * u * l + w[k] * s * l * 0.55);
    mesh.quad(
      [at(-1, 0), at(0, 1), at(1, 0), at(0, -1)],
      normal,
      [0.2 * g + r * 0.03, 0.29 * g + r * 0.05, 0.075 * g],
      MATERIAL.leaf,
      r,
      r,
    );
  }
  return mesh;
}

/** The sculpture: a closed band whose square section turns as it goes round. */
function sculpture(): Mesh {
  const mesh = new Mesh();
  mesh.sheet(
    96,
    32,
    (q, k) => {
      const a = q * TAU;
      const b = -k * TAU;
      const c = Math.cos(b);
      const s = Math.sin(b);
      const e = 0.172 / (Math.abs(c) ** 7 + Math.abs(s) ** 7) ** (1 / 7);
      const t = b + a * 0.75;
      const radius = 0.5 + Math.cos(t) * e;
      return [
        Math.sin(a) * radius,
        Math.sin(t) * e,
        0.69 - Math.cos(a) * radius,
      ];
    },
    GOLD,
    MATERIAL.gloss,
  );
  return mesh;
}

/** The pin and the dots, dropped during the session. */
function dropped(): Mesh {
  const mesh = new Mesh();
  for (const [x, y] of DOTS) {
    mesh.disc([x, y, 0.004], [0.15, 0.035], GOLD, MATERIAL.gloss);
  }
  mesh.bar(
    [...PIN, 0.01],
    [...PIN, 0.6],
    [0.008, 0.035],
    GOLD,
    MATERIAL.gloss,
    16,
  );
  mesh.ball([...PIN, 0.68], 0.145, GOLD, MATERIAL.gloss);
  return mesh;
}

/** The marks drawn into the phone's picture, one metre in size. */
function markShapes(): Record<"line" | "ring" | "dot", Mesh> {
  const line = new Mesh();
  line.box([0.5, 0, 0], [1, 1, 1], WHITE);
  const ring = new Mesh();
  ring.sheet(
    56,
    1,
    (q, k) => {
      const r = 0.4 + 0.045 * k;
      return [Math.cos(q * TAU) * r, Math.sin(q * TAU) * r, 0];
    },
    WHITE,
  );
  const dot = new Mesh();
  dot.disc([0, 0, 0], [0.055, 0.004], WHITE, MATERIAL.stone, 20);
  return { line, ring, dot };
}

export const buildWorld = () => ({
  near: near(),
  far: far(),
  sky: sky(),
  crown: crown(),
  sculpture: sculpture(),
  dropped: dropped(),
  ...markShapes(),
});
