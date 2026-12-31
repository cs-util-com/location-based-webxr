/**
 * One connected mesh over a figure's picture, and how much of each bone's
 * movement every point of it takes. The shares follow the outline: they are
 * measured inside of it, and go over into each other softly.
 *
 * Sidecar: `figure-skin.ts.md`.
 */

import { MathUtils } from "three";
import { depthOf, spread, toCell, toLine, type Ground } from "./figure-ground";
import {
  LIMB_POINTS,
  LIMBS,
  outOf,
  SIDES,
  type LimbName,
  type Side,
  type Skeleton,
  type Spot,
} from "./skeleton";

/** The bones, by their number in the mesh. The first stays where it is. */
export const BONE = Object.freeze({
  ...{ hips: 0, chest: 1, head: 2 },
  ...{ armR: 3, armL: 5, legR: 7, legL: 9 },
});
/** Each limb has two: the upper one, and the lower one behind it. */
export const BONES = 11;
/** A point goes with so many of them at most. */
export const MOST_BONES = 4;

/** Over which way one bone's share goes over into the next, part of the
 *  height. */
const SEAM = 0.06;

/** A point of the picture, held by the triangle it lies in. */
interface Pinned {
  readonly corners: readonly [number, number, number];
  readonly parts: readonly [number, number, number];
}

/** Lengths are parts of the picture's height: x from its middle, y from the
 *  ground up. */
export interface FigureSkin {
  readonly count: number;
  readonly x: Float32Array;
  readonly y: Float32Array;
  /** Three for each triangle: its right angle first, then the corner beside
   *  it, then the one over or under it. */
  readonly index: Uint32Array;
  /** So much of `index` has some of the figure in it. After that comes only the
   *  soft edge, which may be pulled as it has to. */
  readonly firm: number;
  /** Three for each point that lies in the middle of a longer side: the point,
   *  and the two ends that it stays between. */
  readonly ties: Uint32Array;
  /** `MOST_BONES` for each point. */
  readonly bones: Uint8Array;
  readonly shares: Float32Array;
  /** What a turned head or body slides within its outline, by point. */
  readonly head: Float32Array;
  readonly room: Float32Array;
  /** How much of the one stiff movement of what a hand holds a point takes: 1
   *  within the thing and the hand. */
  readonly held: readonly {
    readonly side: Side;
    readonly share: Float32Array;
    /** What slides at its hand. */
    readonly room: number;
  }[];
  /** 1 for each triangle that goes over from a held thing into the rest. */
  readonly beside: Uint8Array;
  /** 1 for each triangle that may fold but not tear, since a limb that passes
   *  lies over it. Missing where nothing may. */
  readonly seams?: Uint8Array;
  /** How far before or behind the body, which is 0, each point of the legs and
   *  of what hangs about them lies, as `posed-figure.ts` counts it. Missing
   *  where the skeleton says it. */
  readonly legLayers?: Float32Array;
  /** How far down its leg a point is, times its share of that leg. */
  readonly down: Readonly<Record<"legR" | "legL", Float32Array>>;
  /** From where it hangs over its bend to its end. */
  readonly joints: Readonly<Record<LimbName, readonly Spot[]>>;
  readonly neck: Spot;
  readonly hips: Spot;
  readonly headH: number;
  /** The lowest of the figure, from side to side: what stands. */
  readonly soles: readonly Pinned[];
  /** How far the picture's lower edge is below the ground. */
  readonly below: number;
}

/** Half as thick as a bone is at least and at most, part of the height. */
const THICK = { arm: [0.012, 0.045], leg: [0.02, 0.06] } as const;
const TRUNK = { ofHalf: 0.55, least: 0.03, spine: 0.02, shoulder: 0.03 };
/** `all`: from this share on a point is all head, so its seam begins under the
 *  chin. It is longer than the others: a stiff head pulls harder at it. */
const HEAD = { ofDepth: 0.8, ofTall: 0.45, seam: 0.12, all: 0.35 };
/** Of the way from the hips to the neck, so much bends when it leans. */
const SPINE = { from: 0.05, to: 0.7 };
/** Rows this far away belong to one outline: the points of a crown are one
 *  shape to a head that turns. */
const ROW_REACH = 0.045;
/** What is no higher than this can be what stands on the ground. */
const SOLE = 0.08;
const SOLES = 24;
const SMOOTHINGS = 40;
/** The hand that holds something is as stiff as that, so far around its point.
 *  From the thing on it goes over into the rest over `seam`. */
const GRIP = { hand: 0.03, seam: 0.16 };

const { clamp, lerp, smoothstep } = MathUtils;
const REGIONS = ["trunk", "head", ...LIMBS] as const;
type Region = (typeof REGIONS)[number];
type Bone = readonly [from: Spot, to: Spot, thick: number];

/** For each cell the part of the body it is nearest to, inside of the
 *  outline; also for the clear ones around. */
function regionsOf(ground: Ground, { points }: Skeleton): Uint8Array {
  const { w, h, solid } = ground;
  const { depth } = shapeOf(ground);
  const at = (name: keyof typeof points): Spot => toCell(ground, points[name]);
  const deep = (x: number, y: number): number =>
    depth[clamp(Math.floor(y), 0, h - 1) * w + clamp(Math.floor(x), 0, w - 1)]!;
  /** Half as thick as the figure is along a line: the thinnest third counts,
   *  since a line over the body is no measure of the arm. */
  const along = (list: readonly Spot[]): number => {
    const seen: number[] = [];
    for (let n = 1; n < list.length; n++) {
      const [a, b] = [list[n - 1]!, list[n]!];
      for (let k = 0.2; k < 1; k += 0.1) {
        seen.push(deep(lerp(a[0], b[0], k), lerp(a[1], b[1], k)));
      }
    }
    return seen.sort((a, b) => a - b)[Math.floor(seen.length / 3)]!;
  };
  const [neck, crown, hips] = [at("neck"), at("crown"), at("hips")];
  const half = Math.abs(at("shoulderL")[0] - at("shoulderR")[0]) / 2;
  const wide = Math.max(TRUNK.least * h, TRUNK.ofHalf * half);
  const top: Spot = [neck[0], Math.min(hips[1], neck[1] + wide)];
  const tall = Math.max(1, neck[1] - crown[1]);
  const face = Math.min(
    HEAD.ofTall * tall,
    HEAD.ofDepth * deep(neck[0], (neck[1] + crown[1]) / 2),
  );
  const lines: Record<Region, Bone[]> = {
    trunk: [
      [top, hips, wide],
      [neck, hips, TRUNK.spine * h],
      ...(["shoulderR", "shoulderL"] as const).map((name): Bone => [
        top,
        at(name),
        TRUNK.shoulder * h,
      ]),
    ],
    head: [[[neck[0], neck[1] - face], [crown[0], crown[1] + face], face]],
    ...{ armR: [], armL: [], legR: [], legL: [] },
  };
  for (const limb of LIMBS) {
    const list = LIMB_POINTS[limb].map(at);
    const [least, most] = limb.startsWith("arm") ? THICK.arm : THICK.leg;
    const thick = clamp(0.75 * along(list), least * h, most * h);
    lines[limb] = [
      [list[0]!, list[1]!, thick],
      [list[1]!, list[2]!, thick],
    ];
  }
  // Where two of them lie on each other, the one it is deeper in.
  const seeds: number[] = [];
  const owner = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (solid[i] === 0) continue;
    const spot: Spot = [(i % w) + 0.5, Math.floor(i / w) + 0.5];
    let best = 1;
    REGIONS.forEach((region, n) => {
      for (const [a, b, thick] of lines[region]) {
        const far = toLine(spot, a, b) / thick;
        if (far > best || (far === best && best < 1)) continue;
        best = far;
        owner[i] = n + 1;
      }
    });
    if (owner[i] !== 0) seeds.push(i);
  }
  const within = spread(ground, seeds, (i) => solid[i] === 1).from;
  // Sparks, and the clear ground: like the nearest cell of the figure.
  const reached: number[] = [];
  within.forEach((from, i) => from >= 0 && reached.push(i));
  const { from } = spread(ground, reached, () => true);
  return owner.map((_, i) => {
    const near = from[i]!;
    return near < 0 ? 0 : owner[within[near]!]! - 1;
  });
}

/** Of each row the middle and half the width of what `isIn`, over the rows
 *  around it, in cells. */
function outlineOf(
  { w, h, solid }: Ground,
  isIn: (cell: number) => boolean,
  reach: number,
): Spot[] {
  const rows = Array.from({ length: h }, () => ({ from: w, to: 0 }));
  for (let i = 0; i < w * h; i++) {
    if (solid[i] === 0 || !isIn(i)) continue;
    const row = rows[Math.floor(i / w)]!;
    row.from = Math.min(row.from, i % w);
    row.to = Math.max(row.to, (i % w) + 1);
  }
  return rows.map((_, y) => {
    const near = rows.slice(Math.max(0, y - reach), y + reach + 1);
    const from = Math.min(...near.map((row) => row.from));
    const to = Math.max(...near.map((row) => row.to));
    return to > from ? [(from + to) / 2, (to - from) / 2] : [w / 2, 0];
  });
}
/** 1 in the middle of the row, 0 on the outline: the outline holds. */
const insideOf = ([mid, half]: Spot, x: number): number =>
  half > 0 ? Math.max(0, 1 - ((x - mid) / half) ** 2) : 0;

/** Each square of the mesh is so many cells wide, and at a narrow gap so few. */
const SQUARE = 4;
const SMALL = 2;
/** So far around what is solid the soft edge of the picture reaches. */
const RIM = 1;

/** The mesh as squares of the picture that have some of the figure in them.
 *  Where one of them would reach over a gap, from one leg to the other, it is
 *  cut into small ones: what is apart in the picture is apart in the mesh. A
 *  small one that has only soft edge in it hangs on what it lies beside, and
 *  is there twice when that is two pieces. */
function gridOf({ w, h, solid }: Ground) {
  const left = -SQUARE - ((SQUARE - (w % SQUARE)) % SQUARE);
  const columns = Math.ceil((w - left) / SQUARE) + 1;
  const rows = Math.ceil(h / SQUARE) + 2;
  const isSolid = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < w && y < h && solid[y * w + x] === 1;
  /** Whether any of a square is solid, or right beside what is: the soft edge
   *  of the picture lies there. */
  const hasAny = (
    x0: number,
    y0: number,
    size: number,
    rim: number,
  ): boolean => {
    for (let y = y0 - rim; y < y0 + size + rim; y++) {
      for (let x = x0 - rim; x < x0 + size + rim; x++) {
        if (isSolid(x, y)) return true;
      }
    }
    return false;
  };
  const xOf = (c: number): number => left + c * SQUARE;
  const yOf = (r: number): number => (r - 1) * SQUARE;

  /** Whether the four squares around a corner hold two pieces of the figure
   *  that do not touch there. */
  const isGap = (c: number, r: number): boolean => {
    const size = 2 * SQUARE + 2 * RIM;
    const [x0, y0] = [xOf(c) - SQUARE - RIM, yOf(r) - SQUARE - RIM];
    const seen = new Uint8Array(size * size);
    let pieces = 0;
    for (let i = 0; i < size * size; i++) {
      if (
        seen[i] === 1 ||
        !isSolid(x0 + (i % size), y0 + Math.floor(i / size))
      ) {
        continue;
      }
      if (++pieces > 1) return true;
      const open = [i];
      seen[i] = 1;
      while (open.length > 0) {
        const at = open.pop()!;
        const [x, y] = [at % size, Math.floor(at / size)];
        for (let k = 0; k < 9; k++) {
          const [nx, ny] = [x + (k % 3) - 1, y + Math.floor(k / 3) - 1];
          const n = ny * size + nx;
          if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
          if (seen[n] === 1 || !isSolid(x0 + nx, y0 + ny)) continue;
          seen[n] = 1;
          open.push(n);
        }
      }
    }
    return false;
  };
  const gaps = Array.from({ length: (columns + 1) * (rows + 1) }, (_, i) =>
    isGap(i % (columns + 1), Math.floor(i / (columns + 1))),
  );

  const known = new Map<number, number>();
  const places: Spot[] = [];
  const roots: number[] = [];
  const index: number[] = [];
  const keyOf = (x: number, y: number): number =>
    (y + SQUARE) * (columns + 1) * SQUARE + (x - left);
  type Corner = (x: number, y: number) => number;
  const corner: Corner = (x, y) => {
    const key = keyOf(x, y);
    let i = known.get(key);
    if (i === undefined) {
      i = places.length;
      known.set(key, i);
      places.push([x, y]);
      roots.push(i);
    }
    return i;
  };
  const add = (x: number, y: number, size: number, of = corner): void => {
    const [a, b] = [of(x, y), of(x + size, y)];
    const [d, e] = [of(x, y + size), of(x + size, y + size)];
    const isEven = ((x - left + y + SQUARE) / size) % 2 === 0;
    if (isEven) index.push(a, b, d, e, d, b);
    else index.push(b, a, e, d, e, a);
  };
  /** Where the mesh is, in small squares. */
  const wide = ((columns + 1) * SQUARE) / SMALL;
  const smallAt = (x: number, y: number): number =>
    ((y + SQUARE) / SMALL) * wide + (x - left) / SMALL;
  const taken = new Set<number>();
  const large: Spot[] = [];
  const soft: Spot[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const [x, y] = [xOf(c), yOf(r)];
      const at = r * (columns + 1) + c;
      const isCut =
        gaps[at] ||
        gaps[at + 1] ||
        gaps[at + columns + 1] ||
        gaps[at + columns + 2];
      const small = Array.from({ length: (SQUARE / SMALL) ** 2 }, (_, k) => {
        const sx = x + (k % (SQUARE / SMALL)) * SMALL;
        return [sx, y + Math.floor(k / (SQUARE / SMALL)) * SMALL] as const;
      });
      if (!isCut) {
        if (!hasAny(x, y, SQUARE, RIM)) continue;
        add(x, y, SQUARE);
        large.push([x, y]);
        for (const [sx, sy] of small) taken.add(smallAt(sx, sy));
        continue;
      }
      for (const [sx, sy] of small) {
        if (hasAny(sx, sy, SMALL, 0)) {
          add(sx, sy, SMALL);
          taken.add(smallAt(sx, sy));
        } else if (hasAny(sx, sy, SMALL, RIM)) soft.push([sx, sy]);
      }
    }
  }

  const firm = index.length;
  /** The points that only soft squares have, by where they are. Those of two
   *  pieces are never one. */
  const loose = new Map<number, { i: number; beside: Set<number> }[]>();
  for (const [x, y] of soft) {
    for (const beside of piecesBeside(smallAt(x, y), wide, taken)) {
      const isBeside = (px: number, py: number): boolean =>
        [0, 1, 2, 3].some((k) =>
          beside.has(
            smallAt(px - (k % 2) * SMALL, py - Math.floor(k / 2) * SMALL),
          ),
        );
      const ends = [0, 1, 2, 3].map((k): Spot => [
        x + (k % 2) * SMALL,
        y + Math.floor(k / 2) * SMALL,
      ]);
      const root = ends.find(([px, py]) => isBeside(px, py))!;
      add(x, y, SMALL, (px, py) => {
        if (isBeside(px, py)) return corner(px, py);
        const key = keyOf(px, py);
        const here = loose.get(key) ?? [];
        loose.set(key, here);
        const own = here.find((one) =>
          [...one.beside].some((n) =>
            [...beside].some((m) => isTouching(n, m, wide)),
          ),
        );
        if (own) {
          for (const n of beside) own.beside.add(n);
          return own.i;
        }
        const i = places.length;
        places.push([px, py]);
        roots.push(corner(...root));
        here.push({ i, beside: new Set(beside) });
        return i;
      });
    }
  }

  // The middle of a side that small squares lie at on its other side.
  const ties = large.flatMap(([x, y]) => {
    const [x1, y1] = [x + SQUARE, y + SQUARE];
    const sides = [
      [x, y, x1, y],
      [x, y1, x1, y1],
      [x, y, x, y1],
      [x1, y, x1, y1],
    ] as const;
    return sides.flatMap(([ax, ay, bx, by]) => {
      const middle = known.get(keyOf((ax + bx) / 2, (ay + by) / 2));
      return middle === undefined
        ? []
        : [middle, corner(ax, ay), corner(bx, by)];
    });
  });
  return { places, index, firm, ties, roots };
}

/** Whether two small squares have a corner in common, or are the same. */
const isTouching = (n: number, m: number, wide: number): boolean =>
  Math.abs((n % wide) - (m % wide)) <= 1 &&
  Math.abs(Math.floor(n / wide) - Math.floor(m / wide)) <= 1;

/** The squares of the mesh around the small one `at`, by what hangs together
 *  there. */
function piecesBeside(
  at: number,
  wide: number,
  taken: ReadonlySet<number>,
): Set<number>[] {
  const pieces: Set<number>[] = [];
  for (let k = 0; k < 9; k++) {
    const n = at + (k % 3) - 1 + (Math.floor(k / 3) - 1) * wide;
    if (!taken.has(n)) continue;
    const own = pieces.filter((piece) =>
      [...piece].some((m) => isTouching(n, m, wide)),
    );
    const whole = new Set([n, ...own.flatMap((piece) => [...piece])]);
    for (const piece of own) pieces.splice(pieces.indexOf(piece), 1);
    pieces.push(whole);
  }
  return pieces;
}

/** What follows from the picture alone, whatever its skeleton is. */
interface Shape {
  readonly places: readonly Spot[];
  readonly index: readonly number[];
  readonly firm: number;
  readonly ties: readonly number[];
  /** Where each point has its place in the figure: a point of the soft edge at
   *  what it hangs on, and not at the leg across a slit. */
  readonly holds: readonly Spot[];
  /** The points that each one shares a side of a square with. */
  readonly links: readonly (readonly number[])[];
  /** How wide the squares at each point are, the smallest of them. */
  readonly steps: readonly number[];
  readonly depth: Float32Array;
}
const shapes = new WeakMap<Ground, Shape>();

/** Measured once for a picture: a finger that moves a point changes none of
 *  it. */
function shapeOf(ground: Ground): Shape {
  const known = shapes.get(ground);
  if (known) return known;
  const { places, index, firm, ties, roots } = gridOf(ground);
  const near = places.map(() => new Set<number>());
  for (let t = 0; t < index.length; t += 3) {
    const [o, a, b] = [index[t]!, index[t + 1]!, index[t + 2]!];
    near[o]!.add(a).add(b);
    near[a]!.add(o);
    near[b]!.add(o);
  }
  for (let t = 0; t < ties.length; t += 3) {
    const [middle, a, b] = [ties[t]!, ties[t + 1]!, ties[t + 2]!];
    near[middle]!.add(a).add(b);
    near[a]!.add(middle);
    near[b]!.add(middle);
  }
  const links = near.map((set) => [...set]);
  const holds = roots.map((i) => places[i]!);
  const steps = places.map(([x, y], i) =>
    Math.min(
      ...links[i]!.map((k) => Math.hypot(places[k]![0] - x, places[k]![1] - y)),
    ),
  );
  const depth = depthOf(ground);
  const shape = { places, index, firm, ties, holds, links, steps, depth };
  shapes.set(ground, shape);
  return shape;
}

/** Makes `field` soft over the mesh: what each point has goes over into its
 *  neighbours', over about `reach` cells. A tied point has what is
 *  between its two ends. */
function smoothOver(
  field: Float32Array,
  { links, ties, steps }: Shape,
  reach: number,
): void {
  const own = field.slice();
  const pulls = steps.map((step) => (reach / step) ** 2);
  for (let round = 0; round < SMOOTHINGS; round++) {
    // There and back, so that it goes as far either way.
    for (let n = 0; n < field.length; n++) {
      const i = round % 2 === 0 ? n : field.length - 1 - n;
      const near = links[i]!;
      const pull = pulls[i]!;
      let sum = 0;
      for (const k of near) sum += field[k]!;
      field[i] = (own[i]! + pull * sum) / (1 + pull * near.length);
    }
    for (let t = 0; t < ties.length; t += 3) {
      field[ties[t]!] = (field[ties[t + 1]!]! + field[ties[t + 2]!]!) / 2;
    }
  }
}

/** How far each point is from the points `seeds`, along the mesh. */
function meshWays(
  { places, index, ties }: Shape,
  seeds: readonly number[],
  most: number,
): Float32Array {
  const near = places.map((): number[] => []);
  for (const corners of [index, ties]) {
    for (let t = 0; t < corners.length; t += 3) {
      for (let k = 0; k < 3; k++) {
        const [a, b] = [corners[t + k]!, corners[t + ((k + 1) % 3)]!];
        near[a]!.push(b);
        near[b]!.push(a);
      }
    }
  }
  const far = new Float32Array(places.length).fill(Infinity);
  for (const i of seeds) far[i] = 0;
  const open = [...seeds];
  for (let n = 0; n < open.length; n++) {
    const i = open[n]!;
    for (const k of near[i]!) {
      const [a, b] = [places[i]!, places[k]!];
      const next = Math.fround(far[i]! + Math.hypot(a[0] - b[0], a[1] - b[1]));
      if (next >= far[k]! || next > most) continue;
      far[k] = next;
      open.push(k);
    }
  }
  return far;
}

/** What the hands hold, on the mesh. Every triangle that has any of a thing
 *  in it is stiff as a whole. */
function heldOn(
  { w, h }: Ground,
  shape: Shape,
  { points, held = {} }: Skeleton,
): Omit<FigureSkin["held"][number], "room">[] {
  const { holds, index, ties } = shape;
  const things = SIDES.flatMap((side) => {
    const own = held[side];
    if (own === undefined) return [];
    const [hx, hy] = points[`hand${side}`];
    const out = holds.map(([cx, cy]) => {
      const [x, y] = [(cx - w / 2) / h, cy / h];
      return Math.min(
        outOf(own, [x, y]),
        Math.hypot(x - hx, y - hy) - GRIP.hand,
      );
    });
    return [{ side, out }];
  });
  /** Where two lie on each other, the one it is deeper in. */
  const owners = holds.map((_, i) => {
    const own = things.findIndex(
      ({ out }) =>
        out[i]! <= 0 && things.every((other) => out[i]! <= other.out[i]!),
    );
    return own;
  });
  const stiff = owners.slice();
  for (let t = 0; t < index.length; t += 3) {
    const corners = index.slice(t, t + 3);
    const own = Math.max(...corners.map((i) => owners[i]!));
    for (const i of corners) if (stiff[i]! < 0) stiff[i] = own;
  }
  // What is stiff ends in no side that bends.
  for (let t = 0; t < ties.length; t += 3) {
    const own = stiff[ties[t]!]!;
    for (const i of ties.slice(t + 1, t + 3)) if (stiff[i]! < 0) stiff[i] = own;
  }
  const ways = things.map((_, n) =>
    meshWays(
      shape,
      stiff.flatMap((own, i) => (own === n ? [i] : [])),
      GRIP.seam * h,
    ),
  );
  return things.map(({ side }, n) => ({
    side,
    share: Float32Array.from(holds, (_, i) => {
      const own = ways[n]![i]!;
      const other = Math.min(
        ...ways.map((way, k) => (k === n ? Infinity : way[i]!)),
      );
      if (own === 0) return 1;
      if (own === Infinity || other === 0) return 0;
      const share = 1 - Math.min(own, other) / (GRIP.seam * h);
      return other === Infinity ? share : (share * other) / (own + other);
    }),
  }));
}

/** The mesh of the figure on `ground`, held by the bones of `skeleton`. */
export function createSkin(
  ground: Ground,
  skeleton: Skeleton,
  seam = SEAM,
): FigureSkin {
  const { w, h, solid } = ground;
  const { points } = skeleton;
  const region = regionsOf(ground, skeleton);
  const shape = shapeOf(ground);
  const { places, index, ties, holds } = shape;
  const count = places.length;
  const cellOf = ([x, y]: Spot): number =>
    clamp(Math.floor(y), 0, h - 1) * w + clamp(Math.floor(x), 0, w - 1);
  const isIn = (cell: number, name: Region): boolean =>
    REGIONS[region[cell]!] === name;

  const shared = heldOn(ground, shape, skeleton);
  const things = Object.values(skeleton.held ?? {});
  // The feet stand on the ground, not what is held.
  const isBody = (i: number): boolean =>
    solid[i] === 1 &&
    things.every(
      (one) =>
        outOf(one, [
          ((i % w) + 0.5 - w / 2) / h,
          (Math.floor(i / w) + 0.5) / h,
        ]) > 0,
    );
  let bottom = h - 1;
  const hasBody = (row: number): boolean => {
    for (let i = row * w; i < (row + 1) * w; i++) if (isBody(i)) return true;
    return false;
  };
  while (bottom > 0 && !hasBody(bottom)) bottom--;
  const below = 1 - (bottom + 1) / h;
  /** From cells, and from a skeleton. */
  const placed = ([x, y]: Spot): Spot => [(x - w / 2) / h, 1 - y / h - below];
  const up = ([x, y]: Spot): Spot => [x, 1 - y - below];
  const joints = Object.fromEntries(
    LIMBS.map((limb) => [limb, LIMB_POINTS[limb].map((p) => up(points[p]))]),
  ) as unknown as FigureSkin["joints"];
  const [neck, hips] = [up(points.neck), up(points.hips)];
  const headH = Math.max(0.02, up(points.crown)[1] - neck[1]);

  // ---- which bone each point is nearest to, then softly ----
  const x = new Float32Array(count);
  const y = new Float32Array(count);
  const whole = Array.from({ length: BONES }, () => new Float32Array(count));
  const bodyRows = outlineOf(
    ground,
    (i) => isIn(i, "trunk") || isIn(i, "legR") || isIn(i, "legL"),
    Math.round(ROW_REACH * h),
  );
  // All of a head is one shape: a brim that slid by its own width would pull at
  // the hat over it.
  const headRows = outlineOf(ground, (i) => isIn(i, "head"), h);
  const rowOf = (list: readonly Spot[], cy: number): Spot =>
    list[clamp(Math.floor(cy), 0, h - 1)]!;
  const roomIn = (list: readonly Spot[], cx: number, cy: number): number => {
    const row = rowOf(list, cy);
    return (row[1] / h) * insideOf(row, cx);
  };
  const spineH = Math.max(0.02, neck[1] - hips[1]);
  places.forEach((place, i) => {
    const [px, py] = placed(place);
    [x[i], y[i]] = [px, py];
    const own = REGIONS[region[cellOf(holds[i]!)]!]!;
    if (own === "trunk") {
      const k = smoothstep((py - hips[1]) / spineH, SPINE.from, SPINE.to);
      whole[BONE.chest]![i] = k;
      whole[BONE.hips]![i] = 1 - k;
      return;
    }
    if (own === "head") {
      whole[BONE.head]![i] = 1;
      return;
    }
    // Behind the line that halves the bend it is the lower one.
    const [root, middle, end] = joints[own] as readonly [Spot, Spot, Spot];
    const [a, b] = [unit(root, middle), unit(middle, end)];
    const past =
      (px - middle[0]) * (a[0] + b[0]) + (py - middle[1]) * (a[1] + b[1]);
    whole[BONE[own] + (past > 0 ? 1 : 0)]![i] = 1;
  });
  whole.forEach((field, bone) => {
    const own = bone === BONE.head ? HEAD.seam : seam;
    smoothOver(field, shape, own * h);
  });
  // The head is one piece down to its edge: all of its seam lies below that.
  const heads = whole[BONE.head]!;
  for (let i = 0; i < count; i++) {
    const own = Math.min(1, heads[i]! / HEAD.all);
    heads[i] = 0;
    const others = whole.reduce((sum, field) => sum + field[i]!, 0) || 1;
    for (const field of whole) field[i]! *= (1 - own) / others;
    heads[i] = own;
  }

  const bones = new Uint8Array(count * MOST_BONES);
  const shares = new Float32Array(count * MOST_BONES);
  const head = new Float32Array(count);
  const room = new Float32Array(count);
  const down = {
    legR: new Float32Array(count),
    legL: new Float32Array(count),
  };
  const armRoom = (["armR", "armL"] as const).map((limb) => {
    const [cx, cy] = toCell(ground, points[LIMB_POINTS[limb][0]]);
    return { bone: BONE[limb], room: roomIn(bodyRows, cx, cy) };
  });
  const held = shared.map((one) => ({
    ...one,
    room: armRoom.find(({ bone }) => bone === BONE[`arm${one.side}`])!.room,
  }));
  places.forEach(([cx, cy], i) => {
    const most = whole
      .map((field, bone) => [field[i]!, bone] as const)
      .sort(([a], [b]) => b - a)
      .slice(0, MOST_BONES);
    const sum = most.reduce((all, [share]) => all + share, 0);
    most.forEach(([share, bone], k) => {
      bones[i * MOST_BONES + k] = bone;
      shares[i * MOST_BONES + k] = share / sum;
    });
    head[i] = whole[BONE.head]![i]!;
    // An arm slides as a whole, with its shoulder: a torch stays straight.
    const body = armRoom.reduce(
      (own, arm) =>
        lerp(own, arm.room, whole[arm.bone]![i]! + whole[arm.bone + 1]![i]!),
      roomIn(bodyRows, cx, cy),
    );
    room[i] = lerp(body, roomIn(headRows, cx, cy), head[i]);
    for (const leg of ["legR", "legL"] as const) {
      const [from, , to] = joints[leg] as readonly [Spot, Spot, Spot];
      const way = clamp(
        (from[1] - y[i]!) / Math.max(0.02, from[1] - to[1]),
        0,
        1,
      );
      down[leg][i] = way * (whole[BONE[leg]]![i]! + whole[BONE[leg] + 1]![i]!);
    }
  });

  const beside = Uint8Array.from({ length: index.length / 3 }, (_, t) => {
    const corners = index.slice(3 * t, 3 * t + 3);
    const isSoft = held.some(({ share }) =>
      corners.some((i) => share[i]! > 0 && share[i]! < 1),
    );
    return isSoft ? 1 : 0;
  });

  return {
    beside,
    ...{ count, x, y, bones, shares, head, room, down, held },
    index: Uint32Array.from(index),
    firm: shape.firm,
    ties: Uint32Array.from(ties),
    ...{ joints, neck, hips, headH, below },
    soles: solesOf(
      ground,
      bottom,
      { x, y, bones, shares, index, held },
      placed,
    ),
  };
}

function unit(a: Spot, b: Spot): Spot {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const long = Math.hypot(dx, dy) || 1;
  return [dx / long, dy / long];
}

/** The lowest places of the figure, one for each stretch from side to side. */
function solesOf(
  { w, h, solid }: Ground,
  bottom: number,
  {
    x,
    y,
    bones,
    shares,
    index,
    held,
  }: Pick<FigureSkin, "x" | "y" | "bones" | "shares" | "held"> & {
    readonly index: readonly number[];
  },
  placed: (cell: Spot) => Spot,
): Pinned[] {
  const lowest = new Map<number, Spot>();
  for (let row = Math.ceil(bottom - SOLE * h); row <= bottom; row++) {
    for (let c = 0; c < w; c++) {
      if (row < 0 || solid[row * w + c] === 0) continue;
      lowest.set(Math.floor((c * SOLES) / w), [c + 0.5, row + 1]);
    }
  }
  const all = [...lowest.values()].flatMap((cell) => {
    const [px, py] = placed(cell);
    for (let t = 0; t < index.length; t += 3) {
      const [o, a, b] = [index[t]!, index[t + 1]!, index[t + 2]!];
      const p = (px - x[o]!) / (x[a]! - x[o]!);
      const q = (py - y[o]!) / (y[b]! - y[o]!);
      if (p < -1e-6 || q < -1e-6 || p + q > 1 + 1e-6) continue;
      return [
        { corners: [o, a, b] as const, parts: [1 - p - q, p, q] as const },
      ];
    }
    return [];
  });
  /** How much of a point goes with the arm of `side`. */
  const armOf = (i: number, side: Side): number => {
    const upper = BONE[`arm${side}`];
    let sum = 0;
    for (let k = i * MOST_BONES; k < (i + 1) * MOST_BONES; k++) {
      if (bones[k] === upper || bones[k] === upper + 1) sum += shares[k]!;
    }
    return sum;
  };
  // A held thing does not stand, unless there is nothing else, and neither does
  // what is left of it past its tip: that goes with the arm. A shoe beside the
  // tip stands, however much it is pulled along.
  const free = all.filter(({ corners }) =>
    held.every(({ side, share }) =>
      corners.every((i) => share[i]! < 1 && armOf(i, side) < 0.5),
    ),
  );
  return free.length > 0 ? free : all;
}
