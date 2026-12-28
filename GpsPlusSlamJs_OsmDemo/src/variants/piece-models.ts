/**
 * The shared models behind `pieces.ts`, from boxes and prisms, each well
 * under 300 triangles. The front looks north (+z), the base is at 0.
 *
 * @see piece-models.ts.md
 */

import type { MeshBuilder } from "osm-h3";
import { box, composed, poiModelFor, prism, type MeshData } from "osm-h3";

export interface PieceModel {
  readonly mesh: MeshData;
  /** Colour of the faces the model does not paint, before a piece's own. */
  readonly colour: number;
  /** True for what shines by itself: lit signs. */
  readonly glows?: true;
}

const STONE = 0xcac3b4;
const BRONZE = 0x8fa08a;
const DARK = 0x3d4247;

/** A box or prism tilted about its own lower end. */
function tilted(
  b: MeshBuilder,
  at: {
    x?: number;
    y?: number;
    z?: number;
    rotateX?: number;
    rotateZ?: number;
  },
  draw: () => void,
): void {
  b.pushTransform(at);
  draw();
  b.popTransform();
}

/** A person in a long coat, 1.85 m, standing at height `base`. */
function person(b: MeshBuilder, base: number, z = 0): void {
  prism(b, 0.3, 0.21, 0.95, 7, base, 0, z);
  prism(b, 0.2, 0.27, 0.5, 7, base + 0.95, 0, z);
  prism(b, 0.27, 0.09, 0.12, 7, base + 1.45, 0, z);
  head(b, base + 1.55, 0.115, z);
  for (const side of [-1, 1]) {
    tilted(b, { x: side * 0.27, y: base + 0.78, z, rotateZ: side * 0.12 }, () =>
      box(b, 0.12, 0.68, 0.14),
    );
  }
}

/** A head of radius `r` whose chin is at `y`. */
function head(b: MeshBuilder, y: number, r: number, z = 0): void {
  prism(b, r * 0.62, r, r, 7, y, 0, z);
  prism(b, r, r * 0.55, r * 1.35, 7, y + r, 0, z);
}

/** A stepped stone block of width `w` and height `h`. */
function plinth(b: MeshBuilder, w: number, h: number, d = w): void {
  box(b, w * 1.45, 0.18, d * 1.45);
  box(b, w, h - 0.3, d, 0.18);
  box(b, w * 1.16, 0.12, d * 1.16, h - 0.12);
}

/** Stone below, bronze above: both paints, for the looks with two materials. */
function onStone(
  w: number,
  h: number,
  figure: (b: MeshBuilder) => void,
  d = w,
): MeshData {
  return composed((b) => {
    b.paint(STONE);
    plinth(b, w, h, d);
    b.paint(BRONZE);
    figure(b);
  });
}

function rider(b: MeshBuilder, base: number): void {
  box(b, 0.62, 0.68, 1.75, base + 1);
  tilted(b, { y: base + 1.45, z: 0.75, rotateX: 0.55 }, () =>
    box(b, 0.32, 0.95, 0.42),
  );
  tilted(b, { y: base + 2.1, z: 1.12, rotateX: 1.9 }, () =>
    box(b, 0.24, 0.62, 0.28),
  );
  for (const [x, z] of [
    [-0.2, -0.72],
    [0.2, -0.72],
    [-0.2, 0.7],
  ] as const) {
    box(b, 0.17, 1.05, 0.2, base, x, z);
  }
  // One raised foreleg, or it reads as a table.
  tilted(b, { x: 0.2, y: base + 1.05, z: 0.7, rotateX: 1.1 }, () =>
    box(b, 0.17, 0.6, 0.2),
  );
  tilted(b, { y: base + 0.75, z: -1, rotateX: -0.25 }, () =>
    box(b, 0.14, 0.85, 0.14),
  );
  // The rider: legs over the horse's back, a body, a head.
  box(b, 0.86, 0.7, 0.26, base + 1.05, 0, 0.05);
  prism(b, 0.22, 0.27, 0.72, 7, base + 1.68, 0, 0.05);
  head(b, base + 2.45, 0.13, 0.05);
}

/** All of them white, for a look in one colour. */
function unpainted(mesh: MeshData): MeshData {
  const { colours: _painted, ...plain } = mesh;
  return plain;
}

const statue = onStone(0.85, 1.3, (b) => person(b, 1.3));
const bust = onStone(0.42, 1.35, (b) => {
  prism(b, 0.12, 0.27, 0.22, 7, 1.35);
  prism(b, 0.27, 0.09, 0.12, 7, 1.57);
  head(b, 1.67, 0.13);
});
const equestrian = onStone(1.1, 1.8, (b) => rider(b, 1.8), 2.5);
const sculpture = onStone(0.8, 0.45, (b) => {
  for (const [i, size] of [0.62, 0.5, 0.4, 0.3].entries()) {
    b.pushTransform({
      y: 0.45 + i * 0.52,
      rotateY: i * 0.55,
      rotateX: 0.08 * i,
    });
    box(b, size, 0.56, size * 0.72);
    b.popTransform();
  }
});
const plaque = composed((b) => {
  b.paint(STONE);
  box(b, 0.5, 0.75, 0.22);
  b.paint(BRONZE);
  tilted(b, { y: 0.74, rotateX: -0.35 }, () => box(b, 0.52, 0.06, 0.4));
});
const war = composed((b) => {
  b.paint(STONE);
  box(b, 3, 0.18, 1.9);
  box(b, 2.4, 0.18, 1.4, 0.18);
  box(b, 1.9, 1.3, 0.4, 0.36);
  box(b, 0.7, 2.5, 0.55, 0.36);
  b.paint(BRONZE);
  box(b, 0.1, 0.9, 0.04, 1.6, 0, 0.29);
  box(b, 0.42, 0.1, 0.04, 2.1, 0, 0.29);
});

const plain = (build: (b: MeshBuilder) => void, colour = 0xffffff) => ({
  mesh: composed(build),
  colour,
});

/** Statues: painted in two materials, and again in one as `<name>-plain`. */
const FIGURES = { statue, bust, equestrian, sculpture, plaque, war };

const MODELS: Readonly<Record<string, PieceModel>> = {
  ...Object.fromEntries(
    Object.entries(FIGURES).flatMap(([name, mesh]) => [
      [name, { mesh, colour: STONE }],
      [`${name}-plain`, { mesh: unpainted(mesh), colour: 0xffffff }],
    ]),
  ),
  stele: plain((b) => {
    box(b, 1.1, 0.16, 0.6);
    box(b, 0.8, 1.75, 0.24, 0.16);
    box(b, 0.6, 0.12, 0.24, 1.91);
  }),
  // Four sides, turned so that a face and not an edge looks forward.
  obelisk: plain((b) => {
    box(b, 1.5, 0.25, 1.5);
    box(b, 1.1, 0.7, 1.1, 0.25);
    b.pushTransform({ rotateY: Math.PI / 4 });
    prism(b, 0.55, 0.36, 4, 4, 0.95);
    prism(b, 0.36, 0, 0.55, 4, 4.95);
    b.popTransform();
  }),
  column: plain((b) => {
    box(b, 1.6, 0.5, 1.6);
    prism(b, 0.45, 0.36, 5, 9, 0.5);
    box(b, 0.95, 0.25, 0.95, 5.5);
    person(b, 5.75);
  }),
  cross: plain((b) => {
    box(b, 0.8, 0.4, 0.6);
    box(b, 0.2, 2.1, 0.18, 0.4);
    box(b, 0.95, 0.2, 0.18, 1.7);
  }),
  boulder: plain((b) => {
    prism(b, 0.62, 0.7, 0.35, 7);
    prism(b, 0.7, 0.34, 0.55, 7, 0.35);
  }),
  /** A flat plate on the ground, 1 m square and 3 cm thick. */
  slab: plain((b) => box(b, 1, 0.03, 1)),
  /** A unit box on its base, the middle of its back at the origin. */
  panel: plain((b) => box(b, 1, 1, 1, 0, 0, 0.5)),
  /** The same, shining by itself. */
  light: { ...plain((b) => box(b, 1, 1, 1, 0, 0, 0.5)), glows: true },
  /** A cloth 1 m wide that falls 0.45 m over 1 m, back edge at the origin. */
  awning: plain((b) => {
    b.pushTransform({ rotateX: 0.42 });
    box(b, 1, 0.05, 1.1, 0, 0, 0.55);
    b.popTransform();
    box(b, 1, 0.18, 0.04, -0.62, 0, 1);
  }),
  /** The dark bar a hanging sign is on, 1 m out from the wall. */
  bar: {
    mesh: composed((b) => box(b, 0.06, 0.06, 1, 0, 0, 0.5)),
    colour: DARK,
  },
};

/** The model of a piece, or undefined for a name nothing is known of. */
export function pieceModel(name: string): PieceModel | undefined {
  if (!name.startsWith("symbol:")) return MODELS[name];
  const model = poiModelFor(name.slice("symbol:".length));
  return model?.symbol && { mesh: model.symbol, colour: model.colour };
}

/** The names of all models but the symbols, for the test of their sizes. */
export const PIECE_MODELS = Object.keys(MODELS);
