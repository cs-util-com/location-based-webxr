/**
 * The small things drawn near the camera only (lines of a sports field, steps,
 * jetties...), packed so that a page draws all of them in one call: one vertex
 * buffer, and an index buffer sorted into blocks of ground, of which the page
 * keeps those that are close.
 *
 * EACH VERTEX KNOWS HOW FAR IT IS SEEN, so things that fade at different
 * distances still share the one draw.
 *
 * @see near-details.ts.md
 */

import type { EnuPoint } from "./enu.js";
import type { Rgb } from "./feature-colours.js";
import type { EnuBox } from "./ground-tint.js";

/** A point in ENU metres with its height. */
export interface Point3 extends EnuPoint {
  readonly h: number;
}

/** Plain buffers: this crosses a worker boundary. */
export interface NearDetailMesh {
  /** East, up and minus north per vertex, metres. */
  readonly positions: Float32Array;
  /** sRGB red, green and blue, then the reach in {@link REACH_UNIT_M}. */
  readonly paint: Uint8Array;
  /** Counter-clockwise from the front, block after block. */
  readonly indices: Uint32Array;
  /**
   * {@link NEAR_BLOCK_FIELDS} numbers per block: the middle of a sphere that
   * holds it as in `positions`, the radius, how far its things are seen, 1 for
   * things on a road or path and 0 for others, and where in `indices` it starts
   * and how many it has.
   */
  readonly blocks: Float32Array;
}

/** The unit of the reach in `paint`, metres: 255 of them are 1020 m. */
export const REACH_UNIT_M = 4;

/** The numbers per block in `NearDetailMesh.blocks`. */
export const NEAR_BLOCK_FIELDS = 8;

/** The side of a block, metres: small beside how far a thing is seen. */
const BLOCK_M = 48;

/** What was added at one place and is seen equally far. */
interface Block {
  readonly reachM: number;
  readonly onRoad: boolean;
  readonly indices: number[];
  min: [number, number, number];
  max: [number, number, number];
}

/** Whether a place lies in the box details are built in. */
export const isInBox = (box: EnuBox, { x, y }: EnuPoint): boolean =>
  x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;

/** A colour, its channels scaled by `factor`. */
export function shade(rgb: Rgb, factor: number): Rgb {
  const channel = (shift: number): number =>
    Math.min(255, Math.round(((rgb >> shift) & 0xff) * factor)) << shift;
  return channel(16) | channel(8) | channel(0);
}

/** Collects the things of a city. All points are ENU metres with a height. */
export class NearDetailBuilder {
  private readonly positions: number[] = [];
  private readonly paint: number[] = [];
  private readonly blocks = new Map<string, Block>();
  private block: Block | undefined;

  /**
   * What follows stands at `p` and is seen from up to `reachM` away. `onRoad`:
   * it lies on a road or path, and goes when those are not drawn.
   */
  at(p: EnuPoint, reachM: number, onRoad = false): this {
    const cell = (v: number): number => Math.floor(v / BLOCK_M);
    const key = `${reachM},${onRoad},${cell(p.x)},${cell(p.y)}`;
    this.block = this.blocks.get(key);
    if (this.block === undefined) {
      this.block = {
        reachM,
        onRoad,
        indices: [],
        min: [Infinity, Infinity, Infinity],
        max: [-Infinity, -Infinity, -Infinity],
      };
      this.blocks.set(key, this.block);
    }
    return this;
  }

  /** A flat face: its corners counter-clockwise from the front, convex. */
  face(corners: readonly Point3[], rgb: Rgb): void {
    const { block } = this;
    if (block === undefined) throw new Error("say where first: at()");
    // ONE BAD NUMBER deletes the whole draw in three.js, with no error.
    if (!corners.every(({ x, y, h }) => Number.isFinite(x + y + h))) return;
    const first = this.positions.length / 3;
    for (const { x, y, h } of corners) {
      const at = [x, h, -y] as const;
      this.positions.push(...at);
      this.paint.push(
        (rgb >> 16) & 0xff,
        (rgb >> 8) & 0xff,
        rgb & 0xff,
        Math.min(255, Math.round(block.reachM / REACH_UNIT_M)),
      );
      for (const k of [0, 1, 2] as const) {
        block.min[k] = Math.min(block.min[k], at[k]);
        block.max[k] = Math.max(block.max[k], at[k]);
      }
    }
    for (let k = 1; k + 1 < corners.length; k += 1) {
      block.indices.push(first, first + k, first + k + 1);
    }
  }

  /**
   * A box without its underside: `base` its middle on the ground, `along` a
   * unit vector, `size` its length along that, its width and its height.
   */
  box(
    base: Point3,
    along: EnuPoint,
    size: readonly [length: number, width: number, height: number],
    rgb: Rgb,
  ): void {
    const [length, width, height] = size;
    const corner = (s: number, t: number, h: number): Point3 => ({
      x: base.x + (along.x * s * length - along.y * t * width) / 2,
      y: base.y + (along.y * s * length + along.x * t * width) / 2,
      h: base.h + h,
    });
    const ring = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const;
    this.face(
      ring.map(([s, t]) => corner(s, t, height)),
      rgb,
    );
    ring.forEach(([s, t], i) => {
      const [s1, t1] = ring[(i + 1) % 4]!;
      this.face(
        [
          corner(s, t, 0),
          corner(s1, t1, 0),
          corner(s1, t1, height),
          corner(s, t, height),
        ],
        rgb,
      );
    });
  }

  build(): NearDetailMesh {
    const filled = [...this.blocks.values()].filter(
      ({ indices }) => indices.length > 0,
    );
    const total = filled.reduce((sum, { indices }) => sum + indices.length, 0);
    const indices = new Uint32Array(total);
    const blocks = new Float32Array(filled.length * NEAR_BLOCK_FIELDS);
    let start = 0;
    filled.forEach((block, i) => {
      const { min, max, reachM, onRoad } = block;
      const middle = min.map((v, k) => (v + max[k]!) / 2);
      const radius = Math.hypot(...min.map((v, k) => (max[k]! - v) / 2));
      indices.set(block.indices, start);
      blocks.set(
        [
          ...middle,
          radius,
          reachM,
          Number(onRoad),
          start,
          block.indices.length,
        ],
        i * NEAR_BLOCK_FIELDS,
      );
      start += block.indices.length;
    });
    return {
      positions: Float32Array.from(this.positions),
      paint: Uint8Array.from(this.paint),
      indices,
      blocks,
    };
  }
}
