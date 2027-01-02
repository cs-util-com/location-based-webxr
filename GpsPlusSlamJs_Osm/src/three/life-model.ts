/**
 * The models of what moves, made of a few dozen flat faces each: nothing is
 * downloaded.
 *
 * A model looks along -z, its foot at the origin, in metres. Each vertex says
 * whose colour it has, how it moves and whether it glows at night.
 *
 * SEVERAL SHAPES, ONE DRAW: the same faces are laid out several times (a gull,
 * a crow), and each copy picks its shape, or one between two of them.
 *
 * @see life-model.ts.md
 */

import * as THREE from "three";

/** Whose colour a face has: its own, or one of the copy's four. */
export const LIFE_TINT = Object.freeze({
  own: 0,
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
});

/** What glows at night: a white lamp, a red one, a lit window. */
export const LIFE_GLOW = Object.freeze({
  none: 0,
  head: 1,
  tail: 2,
  window: 3,
});

/** The shapes of one model at most: each is a vertex attribute. */
export const MOST_SHAPES = 4;

/** How a face is moved by the copy's clock; the shader has the same numbers. */
export type LifeMove =
  /** An arm or a leg swings about a pivot, `amount` radians to each side. */
  | readonly ["limb", amount: number, pivotY: number]
  /** A wing beats: 0 at the shoulder, 1 at the tip, the elbow at 0.5. */
  | readonly ["wing", outwards: number]
  /** A head goes down to the ground now and then, about a pivot. */
  | readonly ["nod", pivotY: number, pivotZ: number]
  /** A wheel or a rotor turns about an axle along x. */
  | readonly ["turn", pivotY: number, pivotZ: number];

const MOVE_NUMBERS = { limb: 1, wing: 2, nod: 3, turn: 4 } as const;

export type Point = readonly [x: number, y: number, z: number];

export interface LifePaint {
  /** Packed sRGB; of a face with the copy's colour it only shades that one. */
  readonly rgb: number;
  readonly tint?: number;
  readonly glow?: number;
  /** One for the whole face, or one per corner. */
  readonly move?: LifeMove | ((corner: Point) => LifeMove);
}

/** Collects the faces of one shape. */
export class LifeKit {
  readonly positions: number[] = [];
  readonly rgb: number[] = [];
  readonly look: number[] = [];
  readonly move: number[] = [];

  /** Counter-clockwise from the front. */
  tri(a: Point, b: Point, c: Point, paint: LifePaint): this {
    const colour = new THREE.Color(paint.rgb);
    for (const corner of [a, b, c]) {
      this.positions.push(...corner);
      this.rgb.push(colour.r, colour.g, colour.b);
      this.look.push(paint.tint ?? 0, paint.glow ?? 0);
      const move =
        typeof paint.move === "function" ? paint.move(corner) : paint.move;
      if (move === undefined) this.move.push(0, 0, 0);
      else this.move.push(MOVE_NUMBERS[move[0]], move[1], move[2] ?? 0);
    }
    return this;
  }

  quad(a: Point, b: Point, c: Point, d: Point, paint: LifePaint): this {
    return this.tri(a, b, c, paint).tri(a, c, d, paint);
  }

  /** A thin face that is seen from both sides: a wing, a sail. */
  sheet(a: Point, b: Point, c: Point, d: Point, paint: LifePaint): this {
    return this.quad(a, b, c, d, paint).quad(d, c, b, a, paint);
  }

  /**
   * Skin over rings with the same number of points, counter-clockwise seen
   * from the end the rings go to; both ends are closed.
   */
  loft(rings: readonly (readonly Point[])[], paint: LifePaint): this {
    for (let r = 1; r < rings.length; r += 1) {
      const [low, high] = [rings[r - 1]!, rings[r]!];
      low.forEach((a, i) => {
        const j = (i + 1) % low.length;
        this.quad(a, low[j]!, high[j]!, high[i]!, paint);
      });
    }
    const [first, last] = [rings[0]!, rings.at(-1)!];
    for (let i = 1; i + 1 < first.length; i += 1) {
      this.tri(first[0]!, first[i + 1]!, first[i]!, paint);
      this.tri(last[0]!, last[i]!, last[i + 1]!, paint);
    }
    return this;
  }

  /** A body along z, of rings of `n` sides: the nose is the first one. */
  spindle(
    rings: readonly (readonly [
      z: number,
      halfWidth: number,
      middleY: number,
      halfHeight: number,
    ])[],
    n: number,
    paint: LifePaint,
  ): this {
    return this.loft(
      rings.map(([z, halfWidth, y, halfHeight]) =>
        Array.from({ length: n }, (_, i): Point => {
          const a = (-(i + 0.5) / n) * Math.PI * 2;
          return [Math.sin(a) * halfWidth, y + Math.cos(a) * halfHeight, z];
        }),
      ),
      paint,
    );
  }

  /** A tube of `n` sides through points that rise: a neck, a leg, a mast. */
  tube(
    rings: readonly (readonly [at: Point, halfWidth: number])[],
    n: number,
    paint: LifePaint,
  ): this {
    return this.loft(
      rings.map(([[x, y, z], halfWidth]) =>
        Array.from({ length: n }, (_, i): Point => {
          const a = ((i + 0.5) / n) * Math.PI * 2;
          return [x + Math.sin(a) * halfWidth, y, z + Math.cos(a) * halfWidth];
        }),
      ),
      paint,
    );
  }
}

/** One model: how it is built, how far it is seen and how many at most. */
export interface LifeModel {
  readonly name: string;
  /** One per shape, at most {@link MOST_SHAPES}; all with the same faces. */
  readonly shapes: readonly ((kit: LifeKit) => void)[];
  /** Drawn up to here, metres, dissolving over the last fifth. */
  readonly reachM: number;
  /** Up to here its movement is worth a new frame, metres. */
  readonly movesM: number;
  readonly most: number;
}

/**
 * The buffers of a model, without its copies. Throws an Error for shapes that
 * do not have the same faces: a copy between the two would be torn.
 */
export function lifeGeometry({
  name,
  shapes,
}: Pick<LifeModel, "name" | "shapes">): THREE.InstancedBufferGeometry {
  const kits = shapes.map((build) => {
    const kit = new LifeKit();
    build(kit);
    return kit;
  });
  const [first] = kits;
  if (first === undefined || kits.length > MOST_SHAPES) {
    throw new Error(
      `${name} has ${String(kits.length)} shapes, not 1 to ${String(MOST_SHAPES)}`,
    );
  }
  for (const kit of kits) {
    if (kit.positions.length !== first.positions.length) {
      throw new Error(`the shapes of ${name} do not have the same faces`);
    }
  }
  const geometry = new THREE.InstancedBufferGeometry();
  const add = (attribute: string, numbers: readonly number[], size: number) =>
    geometry.setAttribute(
      attribute,
      new THREE.Float32BufferAttribute(numbers, size),
    );
  add("position", first.positions, 3);
  for (let i = 1; i < MOST_SHAPES; i += 1) {
    add(`lifeShape${String(i)}`, (kits[i] ?? kits.at(-1)!).positions, 3);
  }
  add("lifeRgb", first.rgb, 3);
  add("lifeLook", first.look, 2);
  add("lifeMove", first.move, 3);
  geometry.instanceCount = 0;
  return geometry;
}
