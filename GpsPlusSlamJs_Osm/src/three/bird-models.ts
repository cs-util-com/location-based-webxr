/**
 * The birds as models: one in the air and one on the ground or the water,
 * each in four shapes, and the colours of every kind.
 *
 * @see bird-models.ts.md
 */

import type { Bird } from "../mesh/bird-kinds.js";
import {
  LIFE_TINT,
  type LifeKit,
  type LifeModel,
  type LifePaint,
  type Point,
} from "./life-model.js";
import type { LifeColours } from "./life-swarm.js";

/** A face in one of the copy's colours; `shade` is a grey to darken it. */
const tinted = (tint: number, shade = 0xffffff): LifePaint => ({
  rgb: shade,
  tint,
});

/** Where a wing is cut: how far out (0 to 1), how high, front and back edge. */
type WingCut = readonly [out: number, y: number, front: number, back: number];

interface FlyingShape {
  /** From the bill to the root of the tail, and the thickest half width. */
  readonly lengthM: number;
  readonly halfWidthM: number;
  readonly halfSpanM: number;
  readonly wing: readonly WingCut[];
  /** The tail's half width at its end, and its length. */
  readonly tail: readonly [halfWidthM: number, lengthM: number];
}

const GULL: FlyingShape = {
  lengthM: 0.4,
  halfWidthM: 0.055,
  halfSpanM: 0.62,
  // The bent wing everybody knows: up to the elbow, then out and down.
  wing: [
    [0.05, 0.02, -0.1, 0.07],
    [0.26, 0.07, -0.15, 0.03],
    [0.5, 0.11, -0.19, -0.03],
    [0.76, 0.09, -0.11, 0.0],
    [1, 0.03, 0.05, 0.07],
  ],
  tail: [0.07, 0.13],
};
const PIGEON: FlyingShape = {
  lengthM: 0.3,
  halfWidthM: 0.058,
  halfSpanM: 0.34,
  wing: [
    [0.1, 0.02, -0.09, 0.07],
    [0.3, 0.03, -0.12, 0.06],
    [0.5, 0.04, -0.14, 0.04],
    [0.76, 0.03, -0.09, 0.05],
    [1, 0.02, 0.03, 0.07],
  ],
  tail: [0.075, 0.13],
};
const CROW: FlyingShape = {
  lengthM: 0.42,
  halfWidthM: 0.06,
  halfSpanM: 0.47,
  wing: [
    [0.08, 0.02, -0.11, 0.1],
    [0.28, 0.03, -0.15, 0.11],
    [0.5, 0.05, -0.17, 0.08],
    [0.76, 0.05, -0.13, 0.08],
    [1, 0.05, -0.03, 0.06],
  ],
  tail: [0.1, 0.17],
};
const SOARER: FlyingShape = {
  lengthM: 0.5,
  halfWidthM: 0.075,
  halfSpanM: 0.86,
  // Broad wings held in a shallow V.
  wing: [
    [0.05, 0.02, -0.16, 0.16],
    [0.26, 0.06, -0.2, 0.17],
    [0.5, 0.11, -0.22, 0.14],
    [0.76, 0.17, -0.19, 0.11],
    [1, 0.23, -0.06, 0.06],
  ],
  tail: [0.14, 0.24],
};

/** The index of each shape in the air, as `LifeCopy.shape` takes it. */
export const IN_AIR = Object.freeze({ gull: 0, pigeon: 1, crow: 2, soarer: 3 });

const flying =
  ({ lengthM, halfWidthM: w, halfSpanM, wing, tail }: FlyingShape) =>
  (kit: LifeKit): void => {
    const nose = -lengthM * 0.55;
    const body = tinted(LIFE_TINT.first);
    kit.spindle(
      [
        [nose, w * 0.1, 0.005, w * 0.1],
        [nose + lengthM * 0.12, w * 0.3, 0.008, w * 0.26],
      ],
      4,
      tinted(LIFE_TINT.fourth),
    );
    kit.spindle(
      [
        [nose + lengthM * 0.1, w * 0.35, 0.012, w * 0.35],
        [nose + lengthM * 0.22, w * 0.68, 0.014, w * 0.66],
        [nose + lengthM * 0.5, w, 0, w * 0.95],
        [nose + lengthM * 0.8, w * 0.72, 0, w * 0.62],
        [nose + lengthM, w * 0.35, 0.005, w * 0.2],
      ],
      6,
      body,
    );
    const root = nose + lengthM * 0.94;
    const [tailW, tailL] = tail;
    kit.sheet(
      [-w * 0.35, 0.008, root],
      [-tailW, 0.008, root + tailL],
      [tailW, 0.008, root + tailL],
      [w * 0.35, 0.008, root],
      body,
    );
    for (const side of [-1, 1]) {
      const corner = (
        [out, y, front, back]: WingCut,
        atBack: boolean,
      ): Point => [side * out * halfSpanM, y, atBack ? back : front];
      for (let i = 1; i < wing.length; i += 1) {
        const [inner, outer] = [wing[i - 1]!, wing[i]!];
        const corners = [
          corner(inner, false),
          corner(inner, true),
          corner(outer, true),
          corner(outer, false),
        ] as const;
        const move = ([x]: Point) => ["wing", Math.abs(x) / halfSpanM] as const;
        const isTip = i === wing.length - 1;
        const above = {
          ...tinted(isTip ? LIFE_TINT.third : LIFE_TINT.second),
          move,
        };
        const below = {
          ...tinted(isTip ? LIFE_TINT.third : LIFE_TINT.first, 0xd8d8d8),
          move,
        };
        const [a, b, c, d] = corners;
        // Counter-clockwise from above is another way round on each side.
        kit.quad(a, b, c, d, side > 0 ? above : below);
        kit.quad(d, c, b, a, side > 0 ? below : above);
      }
    }
  };

interface RestingShape {
  /** The body: half its length, half its width and height, and its middle. */
  readonly body: readonly [
    halfLength: number,
    halfWidth: number,
    halfHeight: number,
    middleY: number,
  ];
  /** The neck from the breast to the head: height, depth, half width. */
  readonly neck: readonly [
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
  ];
  /** The bill's length and half width. */
  readonly bill: readonly [number, number];
  /** How thick the legs are; 0 for who swims. */
  readonly legM: number;
}

const STANDING_PIGEON: RestingShape = {
  body: [0.15, 0.066, 0.062, 0.14],
  neck: [
    [0.15, -0.1, 0.04],
    [0.2, -0.12, 0.03],
    [0.245, -0.13, 0.03],
    [0.275, -0.128, 0.016],
  ],
  bill: [0.035, 0.007],
  legM: 0.006,
};
const SWIMMING_DUCK: RestingShape = {
  body: [0.25, 0.1, 0.085, 0.045],
  neck: [
    [0.06, -0.17, 0.05],
    [0.15, -0.2, 0.034],
    [0.215, -0.215, 0.045],
    [0.262, -0.21, 0.024],
  ],
  bill: [0.07, 0.022],
  legM: 0,
};
const SWIMMING_SWAN: RestingShape = {
  body: [0.52, 0.2, 0.19, 0.12],
  neck: [
    [0.16, -0.38, 0.09],
    [0.42, -0.5, 0.05],
    [0.68, -0.44, 0.045],
    [0.77, -0.47, 0.035],
  ],
  bill: [0.11, 0.02],
  legM: 0,
};
const STANDING_EGRET: RestingShape = {
  body: [0.24, 0.072, 0.085, 0.5],
  neck: [
    [0.53, -0.16, 0.045],
    [0.68, -0.25, 0.026],
    [0.84, -0.18, 0.024],
    [0.9, -0.22, 0.026],
  ],
  bill: [0.13, 0.01],
  legM: 0.009,
};

/** The index of each shape at rest, as `LifeCopy.shape` takes it. */
export const AT_REST = Object.freeze({ pigeon: 0, duck: 1, swan: 2, egret: 3 });

const resting =
  ({ body, neck, bill, legM }: RestingShape) =>
  (kit: LifeKit): void => {
    const [halfL, w, h, y] = body;
    kit.spindle(
      [
        [-halfL, w * 0.4, y + h * 0.1, h * 0.45],
        [-halfL * 0.55, w * 0.92, y, h * 0.96],
        [halfL * 0.2, w, y + h * 0.05, h],
        [halfL * 0.7, w * 0.6, y + h * 0.3, h * 0.55],
        [halfL * 1.25, w * 0.22, y + h * 0.55, h * 0.14],
      ],
      6,
      tinted(LIFE_TINT.first),
    );
    // The folded wings lie over the flanks and cross over the tail.
    for (const side of [-1, 1]) {
      const c: readonly Point[] = [
        [side * w * 0.3, y + h * 1.06, -halfL * 0.5],
        [side * w * 1.06, y + h * 0.15, -halfL * 0.35],
        [side * w * 0.8, y + h * 0.35, halfL * 0.75],
        [side * w * 0.08, y + h * 0.95, halfL * 1.1],
      ];
      kit.sheet(c[0]!, c[1]!, c[2]!, c[3]!, tinted(LIFE_TINT.second));
    }
    const move = ["nod", 0.17, -0.07] as const;
    kit.tube(
      neck.map(([up, depth, half]) => [[0, up, depth], half] as const),
      5,
      { ...tinted(LIFE_TINT.third), move },
    );
    const [billL, billW] = bill;
    const [, , [headY, headZ, headW]] = neck;
    kit.spindle(
      [
        [headZ - headW * 0.7 - billL, billW * 0.8, headY - billW, billW * 0.4],
        [headZ - headW * 0.7, billW, headY, billW],
      ],
      4,
      { ...tinted(LIFE_TINT.fourth), move },
    );
    const footY = legM === 0 ? y : 0;
    for (const side of [-1, 1]) {
      const x = side * w * 0.45;
      kit.tube(
        [
          [[x, footY, 0.01], legM],
          [[x, y, 0.01], legM],
        ],
        3,
        tinted(LIFE_TINT.fourth),
      );
    }
  };

export const BIRD_IN_AIR: LifeModel = {
  name: "bird-in-air",
  shapes: [flying(GULL), flying(PIGEON), flying(CROW), flying(SOARER)],
  reachM: 520,
  movesM: 420,
  most: 220,
};

export const BIRD_AT_REST: LifeModel = {
  name: "bird-at-rest",
  shapes: [
    resting(STANDING_PIGEON),
    resting(SWIMMING_DUCK),
    resting(SWIMMING_SWAN),
    resting(STANDING_EGRET),
  ],
  reachM: 170,
  movesM: 90,
  most: 160,
};

/** How one kind looks in the air and at rest. */
export interface BirdLook {
  readonly inAir: number;
  readonly atRest: number;
  /** Its size against the model of its shape, in the air and at rest. */
  readonly scale: readonly [inAir: number, atRest: number];
  /** Body, upper side of the wings, their tips, bill. */
  readonly air: readonly LifeColours[];
  /** Body, folded wings, head and neck, bill and legs. */
  readonly rest: readonly LifeColours[];
}

const CROW_BLACK: LifeColours = [0x24252a, 0x2b2c33, 0x1b1c20, 0x1b1c20];
const PIGEON_LOOKS = {
  air: [
    [0x868e97, 0xa3a9af, 0x4b5159, 0x40434a],
    [0x8d949c, 0xb4b9bd, 0x565c64, 0x40434a],
    [0x5d646d, 0x6a727b, 0x3b4048, 0x40434a],
    [0xd9d8d4, 0xe6e5e1, 0xb9b7b1, 0xb98a7c],
    [0x8a6a58, 0x9c7b67, 0x5d473c, 0x6a4f45],
  ],
  rest: [
    [0x8d949c, 0xa6acb1, 0x4d6a66, 0xb0564e],
    [0x868e97, 0x9ca3a9, 0x5a5470, 0xb0564e],
    [0x5d646d, 0x59616a, 0x3f504f, 0xa04f48],
    [0xdedcd7, 0xe9e8e4, 0xd2d0cb, 0xc06a5e],
    [0x8a6a58, 0x9c7b67, 0x6b4b3d, 0xa04f48],
  ],
} as const;
const GULL_LOOKS = {
  air: [
    [0xf6f6f3, 0xbac2c8, 0x2f3338, 0xe0a63a],
    [0xf3f3ef, 0x9aa4ac, 0x24272b, 0xe0a63a],
    // A young one, still speckled brown.
    [0xd8cfc0, 0xa8998a, 0x4d443c, 0x57483c],
  ],
  rest: [
    [0xf6f6f3, 0xb4bcc2, 0xf7f7f4, 0xe0a63a],
    [0xf3f3ef, 0x98a2aa, 0xf4f4f0, 0xe0a63a],
    [0xd8cfc0, 0xa08f7e, 0xcabfaf, 0x57483c],
  ],
} as const;
const EGRET_WHITE: LifeColours = [0xf8f8f5, 0xfbfbf8, 0xf8f8f5, 0xd9a53c];
const HERON_GREY: LifeColours = [0xb9c0c6, 0x8b959e, 0xe4e6e6, 0xc79a4a];

export const BIRD_LOOKS: Readonly<Record<Bird, BirdLook>> = {
  gull: {
    ...{ inAir: IN_AIR.gull, atRest: AT_REST.duck, scale: [0.95, 0.78] },
    ...GULL_LOOKS,
  },
  tern: {
    ...{ inAir: IN_AIR.gull, atRest: AT_REST.duck, scale: [0.66, 0.6] },
    air: [
      [0xf7f7f5, 0xd5dadd, 0x6c737a, 0xd9693c],
      [0xf7f7f5, 0xc7cdd2, 0x555c63, 0xd9a53c],
    ],
    rest: [[0xf7f7f5, 0xd5dadd, 0x2a2c30, 0xd9693c]],
  },
  pigeon: {
    ...{ inAir: IN_AIR.pigeon, atRest: AT_REST.pigeon, scale: [1, 1.05] },
    ...PIGEON_LOOKS,
  },
  crow: {
    ...{ inAir: IN_AIR.crow, atRest: AT_REST.pigeon, scale: [1, 1.45] },
    air: [CROW_BLACK],
    rest: [CROW_BLACK],
  },
  soarer: {
    ...{ inAir: IN_AIR.soarer, atRest: AT_REST.pigeon, scale: [1, 1.8] },
    air: [
      [0x6a5440, 0x574434, 0x2c241e, 0xb9a06a],
      [0x4a4038, 0x3d352f, 0x24201d, 0x8f8b82],
    ],
    rest: [CROW_BLACK],
  },
  duck: {
    ...{ inAir: IN_AIR.crow, atRest: AT_REST.duck, scale: [0.95, 1] },
    air: [[0x8f8271, 0x7d6c58, 0x544a3e, 0xc9a23f]],
    rest: [
      // The drake, and twice the duck.
      [0xb5b0a6, 0x8d8272, 0x1f5f4a, 0xd2b23c],
      [0x94795a, 0x7b6247, 0x8a6f50, 0xb57d3a],
      [0x876c4f, 0x6e573f, 0x7d6448, 0xa8763a],
    ],
  },
  swan: {
    ...{ inAir: IN_AIR.soarer, atRest: AT_REST.swan, scale: [1.2, 1] },
    air: [[0xf7f7f4, 0xfafaf8, 0xf2f2ee, 0xd9773a]],
    rest: [[0xf5f5f1, 0xfbfbf9, 0xf7f7f3, 0xd9773a]],
  },
  egret: {
    ...{ inAir: IN_AIR.crow, atRest: AT_REST.egret, scale: [1.15, 0.9] },
    air: [EGRET_WHITE],
    rest: [EGRET_WHITE],
  },
  heron: {
    ...{ inAir: IN_AIR.soarer, atRest: AT_REST.egret, scale: [1, 1.05] },
    air: [HERON_GREY],
    rest: [HERON_GREY],
  },
};
