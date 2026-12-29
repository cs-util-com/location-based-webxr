/**
 * Figures drawn from plain shapes, each hard in its own way for a skeleton:
 * arms far from the body, a hand on the body with a weapon across it, a robe
 * without legs, a robot, and a tall hat with a long beard beside a staff.
 *
 * Sidecar: `drawn-figures.ts.md`.
 */

type At = readonly [x: number, y: number];
interface Inked {
  readonly fill: string;
  /** The width of the ink around it, pixels. */
  readonly line: number;
}
/** From behind to the front, in a picture of `DRAWN_SIZE`. */
export type Shape = Inked &
  (
    | {
        readonly is: "oval";
        readonly at: At;
        readonly rx: number;
        readonly ry: number;
      }
    | { readonly is: "area"; readonly points: readonly At[] }
    /** A thick line with round ends. */
    | {
        readonly is: "limb";
        readonly points: readonly At[];
        readonly wide: number;
      }
  );
export interface DrawnFigure {
  readonly id: string;
  readonly name: string;
  readonly shapes: readonly Shape[];
}
export const DRAWN_SIZE = Object.freeze({ w: 400, h: 800 });

const INK = "#2b2118";
const SKIN = "#e9b98f";
const LINE = 6;

const oval = (
  fill: string,
  at: At,
  rx: number,
  ry = rx,
  line = LINE,
): Shape => ({ is: "oval", fill, at, rx, ry, line });
const area = (fill: string, points: readonly At[], line = LINE): Shape => ({
  ...{ is: "area", fill, points, line },
});
const limb = (
  fill: string,
  wide: number,
  points: readonly At[],
  line = LINE,
): Shape => ({ is: "limb", fill, wide, points, line });

const face = (x: number, y: number): Shape[] => [
  ...[-22, 22].flatMap((dx) => [
    oval("#fff", [x + dx, y], 9, 11, 3),
    oval(INK, [x + dx, y + 1], 4, 4, 0),
  ]),
  limb(
    INK,
    4,
    [
      [x - 15, y + 34],
      [x, y + 39],
      [x + 15, y + 34],
    ],
    0,
  ),
];
const legs = (
  fill: string,
  [top, foot]: readonly [number, number],
  wide: number,
): Shape[] =>
  [-1, 1].flatMap((side) => [
    limb(fill, wide, [
      [200 + side * 34, 520],
      [200 + side * top, 600],
      [200 + side * foot, 770],
    ]),
    oval(INK, [200 + side * (foot + 10), 778], 36, 16),
  ]);
const HEAD: readonly Shape[] = [
  area(SKIN, [
    [179, 180],
    [221, 180],
    [221, 236],
    [179, 236],
  ]),
  oval("#6b4a2f", [200, 116], 60, 58),
  oval(SKIN, [200, 130], 50, 60),
  area(
    "#6b4a2f",
    [
      [148, 112],
      [170, 76],
      [230, 76],
      [252, 112],
      [200, 94],
    ],
    3,
  ),
  ...face(200, 126),
];
const torso = (fill: string): Shape =>
  area(fill, [
    ...([
      [134, 218],
      [266, 218],
      [272, 330],
    ] as const),
    ...([
      [266, 548],
      [134, 548],
      [128, 330],
    ] as const),
  ]);

export const DRAWN_FIGURES: readonly DrawnFigure[] = [
  {
    id: "robot",
    name: "Robot",
    shapes: [
      ...legs("#6d7a8c", [36, 38], 46),
      limb("#6d7a8c", 8, [
        [200, 50],
        [200, 120],
      ]),
      oval("#f2971f", [200, 42], 12),
      area("#9fb0c4", [
        [176, 240],
        [224, 240],
        [224, 310],
        [176, 310],
      ]),
      area("#9fb0c4", [
        [112, 112],
        [288, 112],
        [288, 254],
        [112, 254],
      ]),
      area("#7f91a8", [
        [104, 296],
        [296, 296],
        [280, 610],
        [120, 610],
      ]),
      limb("#6d7a8c", 34, [
        [98, 326],
        [66, 440],
        [70, 550],
      ]),
      limb("#6d7a8c", 34, [
        [302, 326],
        [334, 440],
        [330, 550],
      ]),
      ...face(200, 180),
    ],
  },
  {
    id: "arms-apart",
    name: "Ada, arms apart",
    shapes: [
      ...legs("#3d4a63", [38, 44], 48),
      torso("#5f8f7a"),
      ...[-1, 1].flatMap((side) => [
        limb("#5f8f7a", 38, [
          [200 + side * 54, 244],
          [200 + side * 114, 340],
          [200 + side * 148, 440],
        ]),
        oval(SKIN, [200 + side * 154, 456], 20),
      ]),
      ...HEAD,
    ],
  },
  {
    id: "guard",
    name: "Guard with a spear",
    shapes: [
      ...legs("#5a4632", [38, 44], 48),
      torso("#7b5a3a"),
      limb("#8f6f4a", 38, [
        [146, 244],
        [72, 330],
        [134, 420],
      ]),
      oval(SKIN, [146, 430], 20),
      limb("#b9bec8", 14, [
        [92, 560],
        [330, 250],
      ]),
      limb("#8f6f4a", 38, [
        [254, 244],
        [312, 340],
        [262, 350],
      ]),
      oval(SKIN, [250, 350], 20),
      ...HEAD,
    ],
  },
  {
    id: "robe",
    name: "Mia in a wide robe",
    shapes: [
      area("#7c4d7e", [
        ...([
          [140, 226],
          [260, 226],
          [290, 400],
        ] as const),
        ...([
          [366, 776],
          [34, 776],
          [110, 400],
        ] as const),
      ]),
      ...[-1, 1].flatMap((side) => [
        limb("#8d5b90", 42, [
          [200 + side * 54, 250],
          [200 + side * 96, 360],
          [200 + side * 80, 470],
        ]),
        oval(SKIN, [200 + side * 78, 488], 19),
      ]),
      ...HEAD,
    ],
  },
  {
    // `test-support/set-skeletons.ts` has a skeleton that fits it.
    id: "mage",
    name: "Mage with a staff",
    shapes: [
      ...[106, 268].map((x) => oval(INK, [x, 774], 34, 12)),
      area("#3f5f9a", [
        ...([
          [110, 172],
          [258, 172],
          [276, 400],
        ] as const),
        ...([
          [336, 768],
          [12, 768],
          [92, 400],
        ] as const),
      ]),
      limb("#4d70b3", 42, [
        [104, 192],
        [59, 311],
        [48, 404],
      ]),
      oval(SKIN, [46, 426], 18),
      limb("#8a5a33", 12, [
        [377, 120],
        [377, 782],
      ]),
      oval("#59c7d8", [377, 104], 14, 16),
      limb("#4d70b3", 40, [
        [264, 192],
        [299, 284],
        [354, 300],
      ]),
      oval(SKIN, [375, 301], 17),
      oval(SKIN, [185, 126], 44, 40),
      // The beard hangs far over the neck.
      area("#e8e8ee", [
        ...([
          [142, 128],
          [162, 146],
          [208, 146],
          [228, 128],
        ] as const),
        ...([
          [222, 200],
          [185, 292],
          [148, 200],
        ] as const),
      ]),
      ...[-16, 16].map((dx) => oval(INK, [185 + dx, 118], 4, 5, 0)),
      limb(
        INK,
        4,
        [
          [174, 158],
          [196, 158],
        ],
        0,
      ),
      area("#2f4675", [
        [185, 14],
        [230, 96],
        [140, 96],
      ]),
      oval("#2f4675", [185, 96], 78, 13),
    ],
  },
];

/** Paints one on a canvas of its size. */
export function paintDrawn(
  { shapes }: DrawnFigure,
  c: CanvasRenderingContext2D,
): void {
  c.lineJoin = c.lineCap = "round";
  for (const shape of shapes) {
    const { fill, line } = shape;
    c.beginPath();
    if (shape.is === "limb") {
      for (const [x, y] of shape.points) c.lineTo(x, y);
      for (const [colour, wide] of [
        [line > 0 ? INK : fill, shape.wide + line],
        [fill, shape.wide - line],
      ] as const) {
        c.strokeStyle = colour;
        c.lineWidth = wide;
        c.stroke();
      }
      continue;
    }
    if (shape.is === "oval") {
      const [x, y] = shape.at;
      c.ellipse(x, y, shape.rx, shape.ry, 0, 0, 2 * Math.PI);
    } else {
      for (const [x, y] of shape.points) c.lineTo(x, y);
      c.closePath();
    }
    c.fillStyle = fill;
    c.fill();
    if (line === 0) continue;
    c.strokeStyle = INK;
    c.lineWidth = line;
    c.stroke();
  }
}
