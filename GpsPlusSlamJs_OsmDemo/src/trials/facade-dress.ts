/** TRIAL. Dresses one wall, door, shop or roof item in small geometry. */
import {
  FACADE_DOOR,
  FACADE_ITEM,
  FACADE_SHOP,
  FACADE_WALL,
  ITEM,
} from "osm-h3";
import {
  FACE,
  mix,
  standAt,
  tint,
  type FacadePen,
  type Stand,
} from "./facade-pen.js";
import type { Try } from "./tries.js";

/** One wall as `facades.ts` packs it. */
export function readWall(a: Float32Array, i: number) {
  const o = i * FACADE_WALL;
  const g = (k: number): number => a[o + k]!;
  const flags = g(20);
  return {
    ax: g(0),
    ay: g(1),
    bx: g(2),
    by: g(3),
    nx: g(4),
    ny: g(5),
    base: g(6),
    top: g(7),
    /** The first bay's start, metres from the wall's own start. */
    s0: g(9) - g(8),
    startM: g(8),
    bayM: g(10),
    bays: g(11),
    uppers: g(12),
    floorM: g(13),
    groundH: g(14),
    winW: g(15),
    winH: g(16),
    sill: g(17),
    pattern: g(18),
    ground: g(19),
    isMain: (flags & 1) !== 0,
    isEnd: (flags & 2) !== 0,
    onGround: (flags & 4) !== 0,
    dress: g(21),
    wall: g(23),
    roof: g(24),
    street: g(25),
    era: g(26),
    warm: g(27) === 1,
    seed: g(28),
    groundY: g(29),
    freeFrom: g(30) - g(8),
    freeTo: g(31) - g(8),
    roofRise: g(32),
    isPart: g(33) === 1,
    len: g(34),
    use: g(35),
  };
}
export type Wall = ReturnType<typeof readWall>;

/** A number 0 to 1 of a seed and a name. */
export const pick = (seed: number, salt: number): number => {
  const v = Math.sin(seed * 9127.13 + salt * 78.233) * 43758.5453;
  return v - Math.floor(v);
};
const one = (list: readonly number[], u: number): number =>
  list[Math.min(list.length - 1, Math.floor(u * list.length))]!;

const wallStand = (w: Wall, h: number): Stand => ({
  x: w.ax,
  y: w.ay,
  h,
  ax: (w.bx - w.ax) / w.len,
  ay: (w.by - w.ay) / w.len,
  ox: w.nx,
  oy: w.ny,
});

const SHUTTERS = [
  0x4f6b57, 0x5b7684, 0x6e4f3b, 0x8a3f33, 0xd8d6cc, 0x3f5b4a, 0x7f8f98,
];
const DOORS = [
  0x4a3527, 0x6a4a33, 0x2f4a42, 0x36506a, 0x7a2f2a, 0x2c2d30, 0x8a6b45,
  0xd9d6cb,
];
const AWNINGS = [
  0xa33a32, 0x2f5d46, 0x2f4f7a, 0xc9a13b, 0x7a3b55, 0xe0dccf, 0x44474c,
  0xc2693a,
];
const SIGNS = [
  0x2c2f33, 0x7b2a28, 0x24523f, 0x26466e, 0xe6e1d3, 0xb98a2f, 0x4d3a2e,
  0x8f3f5a, 0x3a7d86,
];

/** The windows of a wall that stand whole on it, floor by floor. */
function eachWindow(
  w: Wall,
  see: (s: number, h: number, high: number, floor: number, bay: number) => void,
): void {
  if (w.pattern === 0 || w.pattern === 3 || w.pattern === 4 || w.pattern === 7)
    return;
  const yG = w.top - w.uppers * w.floorM;
  const spots = w.pattern === 2 ? [-0.65 * w.winW, 0.65 * w.winW] : [0];
  for (let b = 0; b < w.bays; b += 1) {
    if (w.pattern === 5 && b % 2 === 1) continue;
    for (const off of spots) {
      const s = w.s0 + (b + 0.5) * w.bayM + off;
      if (s - w.winW / 2 < 0.05 || s + w.winW / 2 > w.len - 0.05) continue;
      for (let i = 0; i < w.uppers; i += 1)
        if (yG + i * w.floorM + w.sill > w.groundY + 0.3)
          see(s, yG + i * w.floorM + w.sill, w.winH, i + 1, b);
      if (w.onGround && w.ground === 0) {
        const h = yG - w.groundH + w.sill;
        const high = w.winH * (1 + (w.groundH / w.floorM - 1) * 0.5);
        if (h > w.groundY + 0.3) see(s, h, high, 0, b);
      }
    }
  }
}

const isRich = (w: Wall): boolean => w.dress === 1 || w.dress === 2;
/** Whether a wall's ends are corners of its own, where a moulding turns. */
const ends = (w: Wall): readonly [number, number] => [
  Math.abs(w.freeFrom) <= 0.02 && w.startM < 0.02 ? 1 : 0,
  Math.abs(w.freeTo - w.len) <= 0.02 ? 1 : 0,
];

export function dressWall(
  pen: FacadePen,
  w: Wall,
  on: (name: Try) => boolean,
  near: boolean,
): void {
  if (w.len < 1.2) return;
  pen.on(wallStand(w, 0));
  if (on("trim")) trim(pen, w, near);
  if (on("balconies")) balconies(pen, w, near);
  if (on("shutters") && near) shutters(pen, w);
}

function trim(pen: FacadePen, w: Wall, near: boolean): void {
  const pale = mix(w.wall, 0xf4efe4, 0.45);
  const dark = tint(w.wall, 0.72);
  const [e0, e1] = ends(w);
  const from = Math.max(0, w.freeFrom);
  const to = Math.min(w.len, w.freeTo);
  if (to - from < 1) return;
  const band = (
    h0: number,
    h1: number,
    d: number,
    rgb: number,
    faces = "ftbe",
  ): void => pen.box(from - e0 * d, to + e1 * d, h0, h1, 0, d, rgb, 0, faces);
  const yG = w.top - w.uppers * w.floorM;
  if (!near) {
    pen.reach = 420;
    if (isRich(w)) {
      band(w.top - 0.3, w.top + 0.04, 0.46, pale);
      band(w.top - 0.62, w.top - 0.3, 0.22, pale, "fbe");
      band(w.top - 1.05, w.top - 0.96, 0.08, pale);
      pen.shade(from, to, w.top - 1.5, w.top - 0.6, 0, 0.42);
    } else if (w.dress === 3) {
      if (w.roofRise > 0.5) {
        band(w.top - 0.2, w.top, 0.24, mix(w.wall, 0xf2efe6, 0.7));
        pen.shade(from, to, w.top - 0.8, w.top - 0.2, 0, 0.35);
      } else band(w.top - 0.14, w.top + 0.05, 0.1, tint(pale, 0.9));
    } else if (w.dress !== 6 && w.roofRise < 0.5) {
      // A FLAT ROOF'S EDGE: a low wall with a metal cap.
      pen.box(from, to, w.top, w.top + 0.62, -0.26, 0.012, w.wall, 0, "fre");
      pen.box(
        from - e0 * 0.05,
        to + e1 * 0.05,
        w.top + 0.62,
        w.top + 0.7,
        -0.31,
        0.06,
        0x9a9c9b,
      );
    }
    if (w.onGround && w.dress !== 4) {
      pen.reach = 260;
      const h = Math.min(
        w.groundY + (isRich(w) ? 0.85 : 0.45),
        yG - w.groundH + Math.max(0.3, w.sill) - 0.14,
      );
      if (h < w.top - 1.5 && h > w.groundY + 0.1)
        band(w.groundY - 1.2, h, 0.07, dark, "fte");
      pen.shade(from, to, w.groundY - 0.2, w.groundY + 1.6, 0.14, 0, 0.09);
      if (isRich(w) && w.uppers > 0) {
        band(yG - 0.16, yG + 0.1, 0.17, pale);
        pen.shade(from, to, yG - 0.6, yG - 0.16, 0, 0.3);
      }
      if (w.dress === 1 && w.uppers > 3)
        band(
          yG + (w.uppers - 1) * w.floorM - 0.1,
          yG + (w.uppers - 1) * w.floorM + 0.06,
          0.12,
          pale,
        );
    }
    return;
  }
  if (w.isEnd && !isRich(w)) return;
  pen.reach = 110;
  const surround = isRich(w) && pick(w.seed, 3) < 0.75;
  eachWindow(w, (s, h, high, floor) => {
    const half = w.winW / 2;
    pen.box(s - half - 0.14, s + half + 0.14, h - 0.12, h, 0, 0.16, pale);
    pen.shade(s - half - 0.14, s + half + 0.14, h - 0.42, h - 0.12, 0, 0.28);
    if (!isRich(w)) return;
    const hood = floor === 1 || floor === 2;
    if (surround) {
      pen.box(s - half - 0.17, s - half, h, h + high, 0, 0.06, pale, 0, "fe");
      pen.box(s + half, s + half + 0.17, h, h + high, 0, 0.06, pale, 0, "fe");
      pen.box(
        s - half - 0.17,
        s + half + 0.17,
        h + high,
        h + high + 0.2,
        0,
        0.07,
        pale,
      );
    }
    if (hood) {
      const y = h + high + 0.24;
      pen.box(s - half - 0.3, s + half + 0.3, y, y + 0.12, 0, 0.24, pale);
      pen.shade(s - half - 0.2, s + half + 0.2, y - 0.3, y, 0, 0.3);
      if (floor === 1 && pick(w.seed, 5) < 0.5)
        pen.face(
          [
            [s - half - 0.28, 0.16, y + 0.12],
            [s + half + 0.28, 0.16, y + 0.12],
            [s, 0.16, y + 0.52],
          ],
          [0, 1, 0],
          pale,
        );
    }
  });
  // CORNER STONES on some of the old ones.
  if (isRich(w) && pick(w.seed, 7) < 0.3 && w.onGround && w.len > 4) {
    for (let y = w.groundY + 0.9, k = 0; y < w.top - 1.3; y += 0.42, k += 1) {
      const l = k % 2 === 0 ? 0.62 : 0.4;
      if (e0) pen.box(-0.05, l, y, y + 0.36, 0, 0.05, pale, 0, "fte");
      if (e1)
        pen.box(w.len - l, w.len + 0.05, y, y + 0.36, 0, 0.05, pale, 0, "fte");
    }
  }
}

function balconies(pen: FacadePen, w: Wall, near: boolean): void {
  const yG = w.top - w.uppers * w.floorM;
  const pale = mix(w.wall, 0xf0ece2, 0.5);
  const iron = 0x25272a;
  const flats = w.pattern === 5;
  const style = Math.floor(pick(w.seed, 11) * 4);
  const accent = one(
    [0xb65f3c, 0x5f7d8c, 0xd2a94f, 0x7d8f63, 0xe6e2d8, 0xe6e2d8],
    pick(w.seed, 12),
  );
  if (flats && !near) {
    pen.reach = 420;
    for (let b = 1; b < w.bays; b += 2) {
      // THE SHADER OPENS THE SECOND BAY OF EACH PAIR from 0.52 to 0.98 of both.
      const s0 = w.s0 + (b - 1 + 2 * 0.51) * w.bayM;
      const s1 = w.s0 + (b - 1 + 2 * 0.99) * w.bayM;
      if (s0 < 0 || s1 > w.len) continue;
      for (let i = 0; i < w.uppers; i += 1) {
        const y = yG + i * w.floorM;
        if (y < w.groundY + 2) continue;
        pen.box(s0, s1, y - 0.1, y + 0.08, 0, 1.35, pale);
        pen.shade(s0, s1, y - 1.5, y - 0.1, 0.05, 0.5, 0.03);
        if (style === 0)
          pen.box(s0, s1, y + 0.08, y + 1.05, 1.26, 1.35, pale, 0, "frte");
        else if (style === 1)
          pen.box(s0, s1, y + 0.16, y + 1.02, 1.28, 1.33, accent, 0, "frte");
        else if (style === 2) {
          pen.panel(
            s0,
            s1,
            y + 0.12,
            y + 1.05,
            1.31,
            0x93a9ad,
            FACE.glass,
            true,
          );
          pen.box(s0, s1, y + 1.05, y + 1.1, 1.28, 1.34, 0xb5b9ba);
        } else
          pen.panel(s0, s1, y + 0.08, y + 1.08, 1.31, iron, FACE.bars, true);
        // The two short sides, and a wall between neighbours.
        for (const s of [s0, s1])
          pen.face(
            [
              [s, 0, y + 0.08],
              [s, 1.31, y + 0.08],
              [s, 1.31, y + 1.05],
              [s, 0, y + 1.05],
            ],
            [s === s0 ? -1 : 1, 0, 0],
            style === 1 ? accent : style === 0 ? pale : iron,
            style > 1 ? FACE.bars : FACE.plain,
            [
              [0, 0],
              [1.31, 0],
              [1.31, 1],
              [0, 1],
            ],
          );
        const u = pick(w.seed + b * 0.013, i + 40);
        if (u < 0.22)
          pen.box(
            s0 + 0.2,
            s1 - 0.2,
            y + 0.95,
            y + 1.28,
            1.34,
            1.56,
            0x5f7f43,
            FACE.leaves,
          );
        else if (u < 0.34)
          pen.panel(
            s0 + 0.1,
            s1 - 0.1,
            y + 1.75,
            y + 2.45,
            1.3,
            one(AWNINGS, u * 8),
            FACE.stripes,
            true,
          );
      }
    }
  }
  // IRON BALCONIES of tall old town houses: whole floors of them in a row.
  const long =
    w.dress === 2 || (w.dress === 1 && w.uppers >= 4 && pick(w.seed, 13) < 0.4);
  if (long && !near && !w.isEnd && w.uppers >= 3) {
    pen.reach = 420;
    const from = Math.max(0.15, w.freeFrom);
    const to = Math.min(w.len - 0.15, w.freeTo);
    for (const i of new Set([1, w.uppers - 1])) {
      const y = yG + i * w.floorM + Math.min(w.sill, 0.15) - 0.05;
      pen.box(from, to, y - 0.18, y, 0, 0.75, pale);
      pen.shade(from, to, y - 1.1, y - 0.18, 0.02, 0.5, 0.03);
      pen.panel(from, to, y, y + 1, 0.72, iron, FACE.bars, true);
    }
  }
  if (!near) return;
  pen.reach = 170;
  const french =
    w.dress === 2 || (isRich(w) && w.warm && pick(w.seed, 14) < 0.6);
  if (french)
    eachWindow(w, (s, h, _high, floor) => {
      if (floor === 0 || (long && (floor === 2 || floor === w.uppers))) return;
      const half = w.winW / 2 + 0.12;
      pen.box(s - half, s + half, h - 0.1, h, 0, 0.3, pale);
      pen.panel(s - half, s + half, h, h + 0.95, 0.27, iron, FACE.bars, true);
      pen.shade(s - half, s + half, h - 0.5, h - 0.1, 0, 0.35);
    });
  // COOLERS under the windows of plain houses where it is hot.
  if (w.warm && w.dress !== 4 && w.era >= 1 && w.use < 3)
    eachWindow(w, (s, h, _high, floor, bay) => {
      if (floor === 0 || pick(w.seed + bay * 0.017, floor + 60) > 0.3) return;
      pen.box(
        s - 0.42,
        s + 0.42,
        h - 0.85,
        h - 0.25,
        0.06,
        0.4,
        0xd4d5d1,
        FACE.louvre,
      );
      pen.shade(s - 0.42, s + 0.42, h - 1.3, h - 0.85, 0, 0.35);
    });
}

function shutters(pen: FacadePen, w: Wall): void {
  const homes = w.use < 3 && w.era <= 1 && w.pattern === 1;
  if (!homes || pick(w.seed, 21) > (w.dress === 3 || w.warm ? 0.62 : 0.3))
    return;
  const half = w.winW / 2;
  const leaf = half * 0.96;
  if (w.bayM - w.winW < leaf * 2 + 0.2) return;
  pen.reach = 220;
  const rgb = one(SHUTTERS, pick(w.seed, 22));
  eachWindow(w, (s, h, high, floor, bay) => {
    if (w.onGround && floor === 0 && w.street < 6 && pick(w.seed, 23) < 0.5)
      return;
    if (pick(w.seed + bay * 0.019, floor + 80) < 0.12) {
      pen.box(s - half, s + half, h, h + high, 0, 0.05, rgb, FACE.louvre, "f");
      return;
    }
    pen.box(
      s - half - leaf - 0.03,
      s - half - 0.03,
      h,
      h + high,
      0,
      0.06,
      rgb,
      FACE.louvre,
    );
    pen.box(
      s + half + 0.03,
      s + half + leaf + 0.03,
      h,
      h + high,
      0,
      0.06,
      rgb,
      FACE.louvre,
    );
  });
}

/** The stand of a place on a wall that looks along (nx, ny). */
const facing = (
  x: number,
  y: number,
  h: number,
  nx: number,
  ny: number,
): Stand => ({
  x,
  y,
  h,
  ax: -ny,
  ay: nx,
  ox: nx,
  oy: ny,
});

export function dressDoor(pen: FacadePen, a: Float32Array, i: number): void {
  const o = i * FACADE_DOOR;
  const [x, y, h, nx, ny, kind, seed, wall, dress] = a.subarray(
    o,
    o + 9,
  ) as unknown as number[];
  pen.on(facing(x!, y!, h!, nx!, ny!));
  pen.reach = 240;
  const s = seed!;
  const pale = mix(wall!, 0xf4efe4, 0.55);
  if (kind === 2) {
    pen.box(-1.55, 1.55, 0, 2.75, 0, 0.05, pale, 0, "fte");
    pen.panel(
      -1.4,
      1.4,
      0,
      2.6,
      0.06,
      one([0xc9cac6, 0x8f979b, 0x6b5a4a, 0xe2dfd6], pick(s, 1)),
      FACE.louvre,
    );
    return;
  }
  const wide = kind === 1 ? 1.9 : 1.15;
  const high = kind === 1 ? 2.45 : 2.15;
  const step = 0.17;
  const rich = dress === 1 || dress === 2;
  const half = wide / 2;
  // The frame stands out and the leaf lies back in it.
  const f = rich ? 0.24 : 0.12;
  const top = step + high + (rich ? 0.55 : 0.12);
  pen.box(-half - f, -half, 0, top, 0, 0.14, pale, 0, "fe");
  pen.box(half, half + f, 0, top, 0, 0.14, pale, 0, "fe");
  pen.box(-half - f, half + f, top, top + (rich ? 0.28 : 0.12), 0, 0.17, pale);
  const leaf = one(DOORS, pick(s, 2));
  const glazed = kind === 1 && !rich;
  if (glazed) {
    pen.panel(-half, half, step, step + high, 0.03, 0x39474e, FACE.glass);
    pen.box(-0.03, 0.03, step, step + high, 0, 0.06, 0x54585a, 0, "f");
    pen.box(-half, half, step + 1, step + 1.05, 0, 0.06, 0x54585a, 0, "f");
  } else {
    pen.panel(-half, half, step, step + high, 0.03, leaf);
    const leaves = kind === 1 ? [-half / 2, half / 2] : [0];
    const lw = (kind === 1 ? half : wide) * 0.36;
    for (const c of leaves) {
      pen.panel(
        c - lw,
        c + lw,
        step + 0.2,
        step + 0.85,
        0.036,
        tint(leaf, 0.72),
      );
      pen.panel(
        c - lw,
        c + lw,
        step + 1.05,
        step + high - 0.2,
        0.036,
        pick(s, 3) < 0.5 ? tint(leaf, 0.72) : 0x3b464c,
        pick(s, 3) < 0.5 ? 0 : FACE.glass,
      );
    }
    if (kind === 1)
      pen.panel(-0.02, 0.02, step, step + high, 0.04, tint(leaf, 0.5));
  }
  // The light over the door.
  if (rich)
    pen.panel(-half, half, step + high + 0.06, top, 0.03, 0x3d484d, FACE.glass);
  pen.shade(-half, half, step + high - 0.5, top, 0, 0.45, 0.045);
  pen.box(-half - 0.3, half + 0.3, -0.4, step, 0, 0.42, 0xaaa69c, 0, "fte");
  if (rich || pick(s, 4) < 0.4)
    pen.box(
      -half - 0.45,
      half + 0.45,
      -0.4,
      step * 0.5,
      0.42,
      0.78,
      0x9f9b92,
      0,
      "fte",
    );
  const u = pick(s, 5);
  if (rich && u < 0.5) {
    const y0 = top + 0.28;
    pen.box(-half - 0.42, half + 0.42, y0, y0 + 0.14, 0, 0.5, pale);
    pen.shade(-half - 0.3, half + 0.3, y0 - 0.5, y0, 0, 0.4, 0.18);
  } else if (!rich && u < 0.7) {
    const y0 = step + high + 0.28;
    const deep = kind === 1 ? 1.5 : 1;
    pen.box(
      -half - 0.4,
      half + 0.4,
      y0,
      y0 + 0.13,
      0,
      deep,
      dress === 3 ? 0x8a6552 : 0xc9c9c4,
    );
    pen.shade(-half - 0.4, half + 0.4, y0 - 1.1, y0, 0, 0.42, 0.05);
    if (dress === 3 && u < 0.4)
      for (const p of [-half - 0.3, half + 0.3])
        pen.box(
          p - 0.05,
          p + 0.05,
          0,
          y0,
          deep - 0.15,
          deep - 0.05,
          0xe2ded2,
          0,
          "fre",
        );
  }
  pen.reach = 60;
  pen.box(half + f + 0.12, half + f + 0.26, 1.95, 2.2, 0, 0.14, 0x2e3033);
}

export function dressShop(pen: FacadePen, a: Float32Array, i: number): void {
  const o = i * FACADE_SHOP;
  const [x, y, h, nx, ny, wide, high, kind, seed] = a.subarray(
    o,
    o + 9,
  ) as unknown as number[];
  const s = seed!;
  pen.on(facing(x!, y!, h!, nx!, ny!));
  pen.reach = 420;
  const half = wide! / 2;
  const H = Math.max(2.9, high!);
  const signC = kind === 1 ? 0x2f8f5b : one(SIGNS, pick(s, 1));
  const frame = pick(s, 2) < 0.5 ? signC : 0x33363a;
  const sign0 = H - 0.72;
  // Base, glass and posts.
  pen.box(-half, half, -0.5, 0.42, 0, 0.1, tint(frame, 0.8), 0, "fte");
  pen.panel(-half, half, 0.42, sign0, 0.035, 0x47565c, FACE.glass);
  pen.shade(-half, half, sign0 - 0.8, sign0, 0, 0.5, 0.05);
  const door = pick(s, 3) < 0.5 ? -half + 0.75 : half - 0.75;
  for (const p of [-half + 0.05, half - 0.05, door - 0.55, door + 0.55])
    pen.box(p - 0.05, p + 0.05, 0, sign0, 0, 0.13, frame, 0, "fe");
  pen.panel(door - 0.5, door + 0.5, 0.05, 0.5, 0.115, frame);
  pen.box(door - 0.5, door + 0.5, 2.1, 2.17, 0, 0.13, frame, 0, "fb");
  // Goods in the window: a few warm shapes behind the glass.
  pen.reach = 90;
  for (let k = 0; k < 7; k += 1) {
    const p = -half + 0.35 + (k / 6) * (wide! - 0.7);
    if (Math.abs(p - door) < 0.7) continue;
    const g = 0.3 + pick(s, k + 20) * 0.7;
    pen.panel(
      p - 0.16,
      p + 0.16,
      0.44,
      0.44 + g,
      0.045,
      one([0xb9a27c, 0xc7bfae, 0x8f6b52, 0xa9b0a4, 0xc98f6a], pick(s, k + 30)),
    );
  }
  pen.reach = 420;
  pen.box(-half, half, sign0, H - 0.12, 0, 0.17, signC, 0, "tbe");
  // The letters are picked by where they lie: every shop starts elsewhere.
  const u0 = Math.floor(s * 900) * 0.3;
  pen.panel(-half, half, sign0, H - 0.12, 0.17, signC);
  const text = half * (0.45 + 0.4 * pick(s, 9));
  pen.face(
    [
      [-text, 0.18, sign0],
      [text, 0.18, sign0],
      [text, 0.18, H - 0.12],
      [-text, 0.18, H - 0.12],
    ],
    [0, 1, 0],
    signC,
    FACE.letters,
    [
      [u0, 0],
      [u0 + 2 * text, 0],
      [u0 + 2 * text, 1],
      [u0, 1],
    ],
  );
  const awning = pick(s, 4) < (kind === 2 || kind === 4 ? 0.8 : 0.32);
  if (awning) {
    const c = one(AWNINGS, pick(s, 5));
    const face = pick(s, 6) < 0.55 ? FACE.stripes : FACE.plain;
    const [y1, y0, d] = [sign0 + 0.02, sign0 - 0.62, 1.25 + pick(s, 7) * 0.5];
    const uv = [
      [0, 0],
      [wide!, 0],
      [wide!, 1],
      [0, 1],
    ] as const;
    const slope = [
      [-half, d, y0],
      [half, d, y0],
      [half, 0.18, y1],
      [-half, 0.18, y1],
    ] as const;
    pen.face(slope, [0, 0.5, 1], c, face, uv);
    pen.face(slope, [0, -0.5, -1], tint(c, 0.5), face, uv);
    pen.panel(-half, half, y0 - 0.22, y0, d, c, face, true);
    for (const [p, k] of [
      [-half, -1],
      [half, 1],
    ] as const)
      pen.face(
        [
          [p, 0.18, y0],
          [p, d, y0],
          [p, 0.18, y1],
        ],
        [k, 0, 0],
        c,
      );
    pen.shade(-half, half, 0, y0, 0.12, 0.5, 0.18);
  }
  if (kind === 1) {
    pen.box(
      half - 0.08,
      half + 0.02,
      H - 0.1,
      H + 0.75,
      0.55,
      0.8,
      0x35b06a,
      0,
      "frtbe",
    );
    pen.box(
      half - 0.08,
      half + 0.02,
      H + 0.2,
      H + 0.45,
      0.25,
      1.1,
      0x35b06a,
      0,
      "frtbe",
    );
  } else if (pick(s, 8) < 0.4) {
    pen.box(half - 0.07, half, H, H + 0.65, 0.22, 0.88, signC, 0, "frtbe");
  }
}

export function dressItem(
  pen: FacadePen,
  a: Float32Array,
  i: number,
  on: (name: Try) => boolean,
): void {
  const o = i * FACADE_ITEM;
  const [x, y, foot, yaw, kind, sx, sy, sz, rgb, seed] = a.subarray(
    o,
    o + 10,
  ) as unknown as [
    ...ReturnType<
      () => [
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
      ]
    >,
  ];
  pen.on(standAt(x, y, foot, yaw));
  pen.reach = 420;
  const [hx, hy] = [sx / 2, sy / 2];
  if (kind === ITEM.crane || kind === ITEM.cabin || kind === ITEM.heap) {
    if (on("sites")) site(pen, kind, { sx, sy, sz, rgb, seed });
    return;
  }
  if (kind >= ITEM.cross && kind <= ITEM.clock) {
    if (on("worship")) sacred(pen, kind, { sx, rgb, a, o });
    return;
  }
  if (!on("rooflife")) return;
  switch (kind) {
    case ITEM.solar: {
      // Rows leaning to the sun side of the box, on a low frame.
      const lean = Math.min(0.9, sy * 0.3);
      const p = [
        [-hx, hy * 0.8, 0.25],
        [hx, hy * 0.8, 0.25],
        [hx, -hy * 0.8, 0.25 + lean],
        [-hx, -hy * 0.8, 0.25 + lean],
      ] as const;
      const uv = [
        [0, 0],
        [sx, 0],
        [sx, 1],
        [0, 1],
      ] as const;
      pen.face(p, [0, 0.4, 1], 0x1d2b4a, FACE.solar, uv);
      pen.face(
        [
          [-hx, -hy * 0.8, 0],
          [hx, -hy * 0.8, 0],
          [hx, -hy * 0.8, 0.25 + lean],
          [-hx, -hy * 0.8, 0.25 + lean],
        ],
        [0, -1, 0],
        0x9da1a3,
      );
      return;
    }
    case ITEM.skylight:
      pen.face(
        [
          [-hx, hy, 0.15],
          [hx, hy, 0.15],
          [hx, 0, 0.75],
          [-hx, 0, 0.75],
        ],
        [0, 1, 1],
        0x9fb4bb,
        FACE.solar === 8 ? FACE.glass : 0,
      );
      pen.face(
        [
          [-hx, -hy, 0.15],
          [hx, -hy, 0.15],
          [hx, 0, 0.75],
          [-hx, 0, 0.75],
        ],
        [0, -1, 1],
        0x8ea5ad,
        FACE.glass,
      );
      pen.box(-hx, hx, -0.1, 0.15, -hy, hy, 0xc3c5c3, 0, "fre");
      return;
    case ITEM.tankPlastic:
      pen.box(-0.5, 0.5, 0, 0.5, -0.5, 0.5, 0x9b968c, 0, "frte");
      pen.round(0, 0, hx, hx * 0.98, 0.5, 0.5 + sz * 0.78, rgb, 0, 10);
      pen.round(
        0,
        0,
        hx * 0.95,
        hx * 0.3,
        0.5 + sz * 0.78,
        0.5 + sz,
        rgb,
        0,
        10,
      );
      return;
    case ITEM.tankWood: {
      const legs = 2.2;
      for (const s of [-hx * 0.62, hx * 0.62])
        for (const d of [-hx * 0.62, hx * 0.62])
          pen.box(
            s - 0.09,
            s + 0.09,
            0,
            legs,
            d - 0.09,
            d + 0.09,
            0x4c4a48,
            0,
            "fre",
          );
      pen.box(-hx, hx, legs - 0.15, legs, -hx, hx, 0x55504a, 0, "frtbe");
      pen.round(
        0,
        0,
        hx,
        hx * 0.96,
        legs,
        legs + sz * 0.62,
        rgb,
        FACE.planks,
        12,
      );
      pen.round(
        0,
        0,
        hx * 1.08,
        0,
        legs + sz * 0.62,
        legs + sz * 0.95,
        0x6b655e,
        0,
        12,
      );
      return;
    }
    case ITEM.garden: {
      pen.box(-hx, hx, 0, 0.12, -hy, hy, 0x9a7b5c, FACE.planks, "frte");
      pen.box(-hx, hx, 0.12, 0.5, hy - 0.7, hy, 0x8c8478, 0, "frte");
      pen.box(-hx, -hx + 0.7, 0.12, 0.5, -hy, hy - 0.7, 0x8c8478, 0, "frte");
      for (let k = 0; k < 7; k += 1) {
        const t = k / 6;
        const r = 0.45 + pick(seed, k) * 0.4;
        const c = one(
          [0x5f7f43, 0x6f8f4d, 0x4f7040, 0x7d9a55],
          pick(seed, k + 9),
        );
        const [s, d] =
          k < 4
            ? [-hx + 0.6 + t * 1.8 * (sx - 1.2), hy - 0.35]
            : [-hx + 0.35, -hy + (t - 0.55) * 1.8 * sy];
        pen.round(s, d, r * 0.7, r, 0.45, 0.45 + r, c, FACE.leaves, 7);
        pen.round(
          s,
          d,
          r,
          r * 0.35,
          0.45 + r,
          0.45 + r * 1.9,
          c,
          FACE.leaves,
          7,
        );
      }
      if (pick(seed, 30) < 0.6) {
        pen.box(0.32, 0.38, 0.12, 2.3, -0.03, 0.03, 0xcfcac0, 0, "fre");
        pen.round(
          0.35,
          0,
          1.35,
          0,
          2.05,
          2.6,
          one([0xe4ddca, 0xc6553f, 0x6b8fa3], pick(seed, 31)),
          0,
          8,
        );
        pen.round(0.35, 0, 0.5, 0.5, 0.82, 0.88, 0xd9d3c6, 0, 8);
      }
      return;
    }
    case ITEM.machine:
      pen.box(-hx, hx, 0.2, 0.2 + sz, -hy, hy, rgb, FACE.louvre, "frte");
      pen.box(-hx, hx, 0, 0.2, -hy + 0.2, hy - 0.2, 0x6d6f70, 0, "fre");
      pen.round(
        -hx * 0.45,
        0,
        hy * 0.62,
        hy * 0.62,
        0.2 + sz,
        0.32 + sz,
        0x4a4d50,
        0,
        10,
      );
      pen.round(
        hx * 0.45,
        0,
        hy * 0.62,
        hy * 0.62,
        0.2 + sz,
        0.32 + sz,
        0x4a4d50,
        0,
        10,
      );
      return;
    case ITEM.hut:
      pen.box(-hx, hx, 0, sz, -hy, hy, rgb, 0, "fre");
      pen.box(
        -hx - 0.15,
        hx + 0.15,
        sz,
        sz + 0.14,
        -hy - 0.15,
        hy + 0.15,
        0x85868a,
        0,
        "frtbe",
      );
      pen.panel(-0.45, 0.45, 0, 2, hy + 0.02, 0x5f6a70);
      return;
    case ITEM.vent:
      pen.round(0, 0, 0.2, 0.2, 0, sz * 0.7, rgb, 0, 7);
      pen.round(0, 0, 0.36, 0.1, sz * 0.7, sz, rgb, 0, 7);
      return;
    case ITEM.dish:
      pen.box(-0.04, 0.04, 0, 1, -0.04, 0.04, 0x77797a, 0, "fre");
      pen.round(0, 0.12, 0.05, 0.05, 0.9, 1, 0x77797a, 0, 5);
      pen.face(
        Array.from(
          { length: 9 },
          (_, k) =>
            [
              Math.cos((k / 9) * 6.283) * 0.5,
              0.15 - Math.sin((k / 9) * 6.283) * 0.2,
              1.15 + Math.sin((k / 9) * 6.283) * 0.45,
            ] as const,
        ),
        [0, 1, 0.5],
        rgb,
      );
      pen.face(
        Array.from(
          { length: 9 },
          (_, k) =>
            [
              Math.cos((k / 9) * 6.283) * 0.5,
              0.14 - Math.sin((k / 9) * 6.283) * 0.2,
              1.15 + Math.sin((k / 9) * 6.283) * 0.45,
            ] as const,
        ),
        [0, -1, -0.5],
        tint(rgb, 0.8),
      );
      return;
    default:
  }
}

function sacred(
  pen: FacadePen,
  kind: number,
  { sx, rgb, a, o }: { sx: number; rgb: number; a: Float32Array; o: number },
): void {
  pen.reach = 1000;
  const g = FACE.gold;
  if (kind === ITEM.clock) {
    // Its yaw is where the wall looks.
    const yaw = a[o + 3]!;
    pen.on(facing(a[o]!, a[o + 1]!, a[o + 2]!, Math.cos(yaw), Math.sin(yaw)));
    const r = sx;
    pen.face(
      [
        [-r, 0.05, 0],
        [r, 0.05, 0],
        [r, 0.05, 2 * r],
        [-r, 0.05, 2 * r],
      ],
      [0, 1, 0],
      0xf0ead8,
      FACE.clock,
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ],
    );
    return;
  }
  const t = Math.max(0.05, sx * 0.045);
  pen.round(0, 0, sx * 0.13, sx * 0.16, 0, sx * 0.13, rgb, g, 8);
  pen.round(0, 0, sx * 0.16, sx * 0.05, sx * 0.13, sx * 0.28, rgb, g, 8);
  if (kind === ITEM.cross) {
    pen.box(-t, t, sx * 0.25, sx * 1.15, -t, t, rgb, g, "frte");
    pen.box(
      -sx * 0.3,
      sx * 0.3,
      sx * 0.78,
      sx * 0.78 + 2 * t,
      -t,
      t,
      rgb,
      g,
      "frtbe",
    );
    return;
  }
  pen.box(-t, t, sx * 0.25, sx * 0.55, -t, t, rgb, g, "frte");
  if (kind === ITEM.finial) {
    pen.round(0, 0, sx * 0.05, sx * 0.17, sx * 0.45, sx * 0.62, rgb, g, 8);
    pen.round(0, 0, sx * 0.17, 0, sx * 0.62, sx * 1.15, rgb, g, 8);
    return;
  }
  // The crescent: a thin sickle, open upwards.
  const R = sx * 0.26;
  const cy = sx * 0.55 + R;
  const n = 14;
  for (let k = 0; k < n; k += 1) {
    const at = (
      j: number,
      inner: boolean,
    ): readonly [number, number, number] => {
      const v = (j / n) * 5.1 - Math.PI / 2 - 2.55;
      const thin = Math.sin((j / n) * Math.PI) * 0.42 * R;
      const r = inner ? R - thin : R;
      return [Math.cos(v) * r, 0, cy + Math.sin(v) * r];
    };
    const p = [at(k, false), at(k + 1, false), at(k + 1, true), at(k, true)];
    pen.face(p, [0, 1, 0], rgb, g);
    pen.face(p, [0, -1, 0], rgb, g);
  }
}

function site(
  pen: FacadePen,
  kind: number,
  {
    sx,
    sy,
    sz,
    rgb,
    seed,
  }: { sx: number; sy: number; sz: number; rgb: number; seed: number },
): void {
  if (kind === ITEM.cabin) {
    for (let k = 0; k * 2.6 < sz - 0.1; k += 1) {
      const c = k === 0 ? rgb : tint(rgb, 0.88);
      pen.box(
        -sx / 2,
        sx / 2,
        k * 2.6,
        k * 2.6 + 2.5,
        -sy / 2,
        sy / 2,
        c,
        FACE.louvre,
        "frte",
      );
      pen.panel(
        -sx / 2 + 0.5,
        -sx / 2 + 1.7,
        k * 2.6 + 1,
        k * 2.6 + 1.9,
        sy / 2 + 0.03,
        0x39464d,
        FACE.glass,
      );
      pen.panel(
        sx / 2 - 1.5,
        sx / 2 - 0.6,
        k * 2.6 + 0.1,
        k * 2.6 + 2.1,
        sy / 2 + 0.03,
        0x6d7275,
      );
    }
    return;
  }
  if (kind === ITEM.heap) {
    pen.round(0, 0, sx / 2, sx * 0.2, -0.3, sz * 0.7, rgb, FACE.leaves, 11);
    pen.round(0, 0, sx * 0.2, 0, sz * 0.7, sz, rgb, FACE.leaves, 11);
    return;
  }
  pen.reach = 1020;
  const w = 0.85;
  const beam = (
    s0: number,
    s1: number,
    h0: number,
    h1: number,
    half: number,
  ): void => {
    // A LATTICE BEAM lying: its pattern runs along it.
    for (const d of [-half, half]) {
      const uv = [
        [0, 0],
        [0, s1 - s0],
        [1.7, s1 - s0],
        [1.7, 0],
      ] as const;
      const p = [
        [s0, d, h0],
        [s1, d, h0],
        [s1, d, h1],
        [s0, d, h1],
      ] as const;
      pen.face(p, [0, 1, 0], rgb, FACE.lattice, uv);
      pen.face(p, [0, -1, 0], rgb, FACE.lattice, uv);
    }
    pen.box(s0, s1, h0 - 0.12, h0 + 0.1, half - 0.12, half, rgb, 0, "frtbe");
    pen.box(s0, s1, h0 - 0.12, h0 + 0.1, -half, -half + 0.12, rgb, 0, "frtbe");
    pen.box(s0, s1, h1 - 0.1, h1 + 0.1, -0.1, 0.1, rgb, 0, "frtbe");
  };
  const uv = [
    [0, 0],
    [1.7, 0],
    [1.7, sz],
    [0, sz],
  ] as const;
  for (const [p, n] of [
    [
      [
        [-w, w, 0],
        [w, w, 0],
        [w, w, sz],
        [-w, w, sz],
      ],
      [0, 1, 0],
    ],
    [
      [
        [-w, -w, 0],
        [w, -w, 0],
        [w, -w, sz],
        [-w, -w, sz],
      ],
      [0, -1, 0],
    ],
    [
      [
        [-w, -w, 0],
        [-w, w, 0],
        [-w, w, sz],
        [-w, -w, sz],
      ],
      [-1, 0, 0],
    ],
    [
      [
        [w, -w, 0],
        [w, w, 0],
        [w, w, sz],
        [w, -w, sz],
      ],
      [1, 0, 0],
    ],
  ] as const) {
    pen.face(p, n, rgb, FACE.lattice, uv);
    pen.face(p, [-n[0], -n[1], 0], rgb, FACE.lattice, uv);
  }
  for (const s of [-w, w])
    for (const d of [-w, w])
      pen.box(s - 0.1, s + 0.1, 0, sz, d - 0.1, d + 0.1, rgb, 0, "fre");
  pen.box(-2.2, 2.2, -1, 0.7, -2.2, 2.2, 0xa9a69f, 0, "frte");
  // Turntable, cab, the arm, its counterweight, the top and its ropes.
  pen.box(-1.1, 1.1, sz, sz + 0.7, -1.1, 1.1, 0x5a5c5e, 0, "frtbe");
  pen.box(0.7, 2.2, sz - 1.4, sz + 0.7, 0.9, 2.2, 0xe4e4e0, 0, "frtbe");
  pen.panel(0.85, 2.05, sz - 0.6, sz + 0.5, 2.23, 0x38474f, FACE.glass);
  beam(0, sx, sz + 0.8, sz + 2.1, 0.7);
  beam(-13, 0, sz + 0.8, sz + 1.5, 0.7);
  pen.box(-13.2, -10.4, sz - 1.4, sz + 0.9, -0.8, 0.8, 0x9b9993, 0, "frtbe");
  pen.box(-0.25, 0.25, sz + 0.8, sz + 7.4, -0.25, 0.25, rgb, 0, "frte");
  const rope = (s0: number, h0: number, s1: number, h1: number): void => {
    for (const n of [1, -1])
      pen.face(
        [
          [s0, 0, h0 - 0.07],
          [s1, 0, h1 - 0.07],
          [s1, 0, h1 + 0.07],
          [s0, 0, h0 + 0.07],
        ],
        [0, n, 0],
        0x3a3c3e,
      );
  };
  rope(0, sz + 7.3, sx * 0.62, sz + 2.1);
  rope(0, sz + 7.3, -12, sz + 1.5);
  const hook = sx * (0.45 + 0.4 * pick(seed, 4));
  const drop = sz * (0.35 + 0.4 * pick(seed, 5));
  pen.box(
    hook - 0.05,
    hook + 0.05,
    sz + 0.8 - drop,
    sz + 0.8,
    -0.05,
    0.05,
    0x2f3133,
    0,
    "fre",
  );
  pen.box(
    hook - 0.35,
    hook + 0.35,
    sz + 0.1 - drop,
    sz + 0.8 - drop,
    -0.2,
    0.2,
    0xd2a63a,
    0,
    "frtbe",
  );
}
