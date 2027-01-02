/**
 * The vehicles of a street as flat faces, each kind twice: one to stand beside
 * and one for down the road. Everything is worked out here, nothing is loaded.
 *
 * A model looks along -z, its wheels on y = 0, in metres, x to its right.
 *
 * @see vehicle-models.ts.md
 */

import {
  VEHICLE_KINDS,
  VEHICLE_SIZE_M,
  type VehicleKind,
} from "../mesh/vehicle-kinds.js";

/** East, up, back and the paint, per corner. */
export const CORNER_FIELDS = 4;

/**
 * Paint that is no colour of its own: below zero. Colours are `0xrrggbb`.
 * A leg also says how far down it is (0 to 1), added to its number.
 */
export const PAINT = {
  body: -1,
  second: -2,
  skin: -3,
  head: -4,
  tail: -5,
  glass: -6,
  leftLeg: -12,
  rightLeg: -14,
} as const;

type V3 = readonly [number, number, number];
type V2 = readonly [number, number];

const TYRE = 0x1b1c1e;
const RIM = 0x9a9da1;
const DARK = 0x222427;
const PLATE = 0xd9d9cf;
const CHROME = 0x4a4d52;

/** Collects the corners of triangles. */
class Faces {
  readonly corners: number[] = [];

  tri(a: V3, b: V3, c: V3, paint: number): void {
    for (const p of [a, b, c]) this.corners.push(...p, paint);
  }

  quad(a: V3, b: V3, c: V3, d: V3, paint: number): void {
    this.tri(a, b, c, paint);
    this.tri(a, c, d, paint);
  }

  /** The same on the left and on the right. */
  sides(a: V3, b: V3, c: V3, d: V3, paint: number): void {
    this.quad(a, b, c, d, paint);
    const m = ([x, y, z]: V3): V3 => [-x, y, z];
    this.quad(m(a), m(b), m(c), m(d), paint);
  }

  /**
   * A flat piece cut into columns at `us` and rows at `vs` (from 0 to 1): `a`
   * to `b` along, `a` to `d` up. `paint` names a column and a row.
   */
  panel(
    [a, b, c, d]: readonly [V3, V3, V3, V3],
    us: readonly number[],
    vs: readonly number[],
    paint: (column: number, row: number) => number,
  ): void {
    const at = (u: number, v: number): V3 =>
      [0, 1, 2].map((k) => {
        const low = a[k]! + (b[k]! - a[k]!) * u;
        return low + (d[k]! + (c[k]! - d[k]!) * u - low) * v;
      }) as unknown as V3;
    for (let i = 1; i < us.length; i += 1) {
      for (let j = 1; j < vs.length; j += 1) {
        this.quad(
          at(us[i - 1]!, vs[j - 1]!),
          at(us[i]!, vs[j - 1]!),
          at(us[i]!, vs[j]!),
          at(us[i - 1]!, vs[j]!),
          paint(i - 1, j - 1),
        );
      }
    }
  }

  box([x0, y0, z0]: V3, [x1, y1, z1]: V3, paint: number): void {
    const p = (x: number, y: number, z: number): V3 => [x, y, z];
    this.quad(
      p(x0, y0, z0),
      p(x0, y0, z1),
      p(x0, y1, z1),
      p(x0, y1, z0),
      paint,
    );
    this.quad(
      p(x1, y0, z0),
      p(x1, y0, z1),
      p(x1, y1, z1),
      p(x1, y1, z0),
      paint,
    );
    this.quad(
      p(x0, y0, z0),
      p(x1, y0, z0),
      p(x1, y1, z0),
      p(x0, y1, z0),
      paint,
    );
    this.quad(
      p(x0, y0, z1),
      p(x1, y0, z1),
      p(x1, y1, z1),
      p(x0, y1, z1),
      paint,
    );
    this.quad(
      p(x0, y1, z0),
      p(x1, y1, z0),
      p(x1, y1, z1),
      p(x0, y1, z1),
      paint,
    );
  }

  /** Skin round upright rings, closed at the top: [height, half x, half z, z]. */
  column(
    rings: readonly (readonly [number, number, number, number])[],
    sides: number,
    paint: number,
  ): void {
    const at = ([y, rx, rz, z]: (typeof rings)[number], i: number): V3 => {
      const angle = ((i + 0.5) / sides) * Math.PI * 2;
      return [Math.sin(angle) * rx, y, z + Math.cos(angle) * rz];
    };
    for (let r = 1; r < rings.length; r += 1) {
      for (let i = 0; i < sides; i += 1) {
        const [low, high] = [rings[r - 1]!, rings[r]!];
        this.quad(
          at(low, i),
          at(low, i + 1),
          at(high, i + 1),
          at(high, i),
          paint,
        );
      }
    }
    const top = rings.at(-1)!;
    for (let i = 1; i + 1 < sides; i += 1) {
      this.tri(at(top, 0), at(top, i), at(top, i + 1), paint);
    }
  }

  /** A pair of wheels on one axle. */
  axle(z: number, halfM: number, radiusM: number, isFar: boolean): void {
    if (isFar) {
      const r = radiusM * 0.86;
      const [x, y] = [halfM + 0.01, radiusM];
      this.sides(
        [x, 0, z - r * 0.6],
        [x, 0, z + r * 0.6],
        [x, y + r, z + r * 0.6],
        [x, y + r, z - r * 0.6],
        TYRE,
      );
      return;
    }
    const n = 9;
    const at = (x: number, r: number, i: number): V3 => {
      const angle = (i / n) * Math.PI * 2;
      return [x, radiusM - Math.cos(angle) * r, z + Math.sin(angle) * r];
    };
    const inM = halfM - 0.2;
    for (let i = 0; i < n; i += 1) {
      this.sides(
        at(halfM, radiusM, i),
        at(halfM, radiusM, i + 1),
        at(halfM, radiusM * 0.64, i + 1),
        at(halfM, radiusM * 0.64, i),
        TYRE,
      );
      // The tread, where it shows below the body.
      if (i < 2 || i > n - 3) {
        this.sides(
          at(halfM, radiusM, i),
          at(halfM, radiusM, i + 1),
          at(inM, radiusM, i + 1),
          at(inM, radiusM, i),
          TYRE,
        );
      }
    }
    const rim = radiusM * 0.64;
    for (const side of [1, -1]) {
      for (let i = 1; i + 1 < n; i += 1) {
        const x = side * (halfM - 0.025);
        this.tri(at(x, rim, 0), at(x, rim, i), at(x, rim, i + 1), RIM);
      }
      // THE ARCH: dark behind the wheel, a little larger.
      for (let i = 0; i < 5; i += 1) {
        const p = (k: number): V3 => {
          const angle = (k / 5) * Math.PI;
          const r = radiusM * 1.2;
          return [
            side * (halfM - 0.035),
            radiusM + Math.sin(angle) * r,
            z - Math.cos(angle) * r,
          ];
        };
        this.tri(
          [side * (halfM - 0.035), radiusM * 0.7, z],
          p(i),
          p(i + 1),
          DARK,
        );
      }
    }
  }
}

/** What makes a car of one kind. Lengths from its nose, heights from the road. */
interface CarShape {
  /** Heights of the nose, of the foot of the windscreen and of the tail. */
  readonly nose: number;
  readonly belt: number;
  readonly tail: number;
  /** The foot and top of the windscreen, the top and foot of the back window. */
  readonly screen: V2;
  readonly back: V2;
  /** Pillars between the side windows, as shares of the cabin. */
  readonly pillars: readonly number[];
  /** Without side windows behind the first pillar. */
  readonly isVan?: boolean;
  /** An open bed behind the cabin. */
  readonly hasBed?: boolean;
  /** Dark plastic round the foot of the body. */
  readonly isRugged?: boolean;
  /** Half the roof's width as a share of the body's. */
  readonly roof: number;
  readonly axles: V2;
  readonly wheel: number;
}

const CARS: Partial<Record<VehicleKind, CarShape>> = {
  hatch: {
    nose: 0.72,
    belt: 0.95,
    tail: 0.98,
    screen: [0.98, 1.62],
    back: [3.45, 3.92],
    pillars: [0.5, 0.86],
    roof: 0.72,
    axles: [0.78, 3.33],
    wheel: 0.31,
  },
  sedan: {
    nose: 0.7,
    belt: 0.93,
    tail: 0.98,
    screen: [1.32, 2.02],
    back: [3.3, 3.98],
    pillars: [0.48, 0.86],
    roof: 0.7,
    axles: [0.9, 3.68],
    wheel: 0.33,
  },
  estate: {
    nose: 0.71,
    belt: 0.95,
    tail: 0.96,
    screen: [1.25, 1.95],
    back: [4.2, 4.55],
    pillars: [0.38, 0.7],
    roof: 0.72,
    axles: [0.88, 3.62],
    wheel: 0.33,
  },
  suv: {
    nose: 0.92,
    belt: 1.12,
    tail: 1.12,
    screen: [1.18, 1.75],
    back: [4.02, 4.45],
    pillars: [0.42, 0.76],
    roof: 0.76,
    isRugged: true,
    axles: [0.86, 3.6],
    wheel: 0.37,
  },
  van: {
    nose: 0.98,
    belt: 1.24,
    tail: 1.24,
    screen: [0.72, 1.45],
    back: [5.16, 5.26],
    pillars: [0.3],
    isVan: true,
    roof: 0.86,
    axles: [0.92, 4.1],
    wheel: 0.34,
  },
  pickup: {
    nose: 0.98,
    belt: 1.14,
    tail: 1.1,
    screen: [1.42, 1.98],
    back: [3.2, 3.42],
    pillars: [0.5],
    hasBed: true,
    isRugged: true,
    roof: 0.76,
    axles: [0.98, 4.35],
    wheel: 0.39,
  },
  kei: {
    nose: 0.86,
    belt: 1.0,
    tail: 1.02,
    screen: [0.5, 1.0],
    back: [3.2, 3.36],
    pillars: [0.38, 0.76],
    roof: 0.84,
    axles: [0.52, 2.9],
    wheel: 0.28,
  },
};

const SILL_M = 0.24;

const mirrored = ([x, y, z]: V3): V3 => [-x, y, z];

/** A car under construction: its shape with the measures of its kind. */
interface CarPlan {
  readonly faces: Faces;
  readonly shape: CarShape;
  readonly isFar: boolean;
  readonly lengthM: number;
  readonly heightM: number;
  /** Half its width. */
  readonly w: number;
  /** From metres behind the nose to the model's own. */
  readonly z: (fromNose: number) => number;
}

function car(kind: VehicleKind, shape: CarShape, isFar: boolean): number[] {
  const faces = new Faces();
  const [lengthM, widthM, heightM] = VEHICLE_SIZE_M[kind];
  const w = widthM / 2;
  const z = (fromNose: number): number => fromNose - lengthM / 2;
  const plan = { faces, shape, isFar, lengthM, heightM, w, z };
  const stations = isFar ? farStations(plan) : nearStations(plan);
  addBody(plan, stations);
  addEnd(plan, stations[0]!, PAINT.head, CHROME);
  addEnd(plan, stations.at(-1)!, PAINT.tail, PAINT.body);
  addCabin(plan);
  if (!isFar) addMirrors(plan);
  for (const at of shape.axles) faces.axle(z(at), w + 0.03, shape.wheel, isFar);
  return faces.corners;
}

/** Where the bed of a pickup begins, metres behind its nose. */
const bedAt = ({ back }: CarShape): number => back[1] + 0.06;

/** Half a cross-section: metres from the nose, width, shoulder and top. */
type Station = (
  at: number,
  narrow: number,
  shoulder: number,
  top: number,
) => V3[];

/** THE BODY: stations from the nose back. */
function nearStations({ shape, lengthM, w, z }: CarPlan): V3[][] {
  const { nose, belt, tail, screen, back } = shape;
  const station: Station = (at, narrow, shoulder, top) => {
    const half = w * narrow;
    return [
      [half * 0.97, SILL_M, z(at)],
      [half, SILL_M + (shoulder - SILL_M) * 0.5, z(at)],
      [half * 0.94, shoulder, z(at)],
      [0, top, z(at)],
    ];
  };
  const middle = (nose + belt) / 2;
  const rear = shape.hasBed === true ? bedAt(shape) : back[1];
  const boot =
    rear < lengthM - 0.3
      ? [station(lengthM - 0.14, 0.96, tail - 0.03, tail)]
      : [];
  return [
    station(0.03, 0.84, nose - 0.14, nose - 0.1),
    station(0.16, 0.94, nose - 0.05, nose),
    station(screen[0] * 0.55, 1, middle, middle + 0.05),
    station(screen[0], 1, belt, belt + 0.03),
    station(rear, 1, tail, tail + 0.02),
    ...boot,
    station(lengthM - 0.03, 0.9, tail - 0.12, tail - 0.1),
  ];
}

function farStations({ shape, lengthM, w, z }: CarPlan): V3[][] {
  const { nose, belt, tail, screen } = shape;
  const station: Station = (at, narrow, shoulder, top) => [
    [w * narrow, SILL_M, z(at)],
    [w * narrow * 0.96, shoulder, z(at)],
    [0, top, z(at)],
  ];
  return [
    station(0, 0.9, nose - 0.08, nose),
    station(screen[0], 1, belt, belt + 0.03),
    station(lengthM - 0.1, 0.97, tail - 0.02, tail),
  ];
}

/** The skin between the stations. */
function addBody(
  { faces, shape, isFar, z }: CarPlan,
  stations: readonly V3[][],
): void {
  const bedZ = shape.hasBed === true ? z(bedAt(shape)) - 1e-6 : Infinity;
  const isLowDark = !isFar && shape.isRugged === true;
  for (let i = 1; i < stations.length; i += 1) {
    const [a, b] = [stations[i - 1]!, stations[i]!];
    for (let k = 1; k < a.length; k += 1) {
      // INTO THE BED one looks: its floor is dark and lies low.
      const isBed = k === a.length - 1 && a[0]![2] >= bedZ;
      const isDark = isBed || (k === 1 && isLowDark);
      const paint = isDark ? DARK : PAINT.body;
      faces.sides(a[k - 1]!, b[k - 1]!, b[k]!, a[k]!, paint);
    }
  }
}

/** AN END: lamps at both sides, the number plate between. */
function addEnd(
  { faces, isFar }: CarPlan,
  edge: readonly V3[],
  lamp: number,
  middle: number,
): void {
  const [low, high] = [edge[0]!, edge.at(-2)!];
  const corners = [mirrored(low), low, high, mirrored(high)] as const;
  if (isFar) {
    faces.panel(corners, [0, 0.2, 0.8, 1], [0, 0.55, 1], (i, j) => {
      if (j === 0) return PAINT.body;
      return i === 1 ? middle : lamp;
    });
    return;
  }
  const us = [0, 0.2, 0.37, 0.63, 0.8, 1];
  faces.panel(corners, us, [0, 0.28, 0.58, 1], (i, j) => {
    if (j === 2) return i === 0 || i === us.length - 2 ? lamp : middle;
    if (j === 0) return DARK;
    return i === 2 ? PLATE : PAINT.body;
  });
  faces.tri(mirrored(high), high, edge.at(-1)!, PAINT.body);
}

/** THE CABIN: windows between pillars under a roof. */
function addCabin(plan: CarPlan): void {
  const { faces, shape, isFar, heightM, w, z } = plan;
  const { belt, tail, screen, back } = shape;
  const [foot, top] = [w * 0.93, w * shape.roof];
  const roofY = heightM - 0.05;
  const a: V3 = [foot, belt, z(screen[0])];
  const b: V3 = [foot, tail, z(back[1])];
  const c: V3 = [top, roofY - 0.02, z(back[0])];
  const d: V3 = [top, roofY, z(screen[1])];
  const m = mirrored;
  addWindows(plan, [a, b, c, d]);
  addWindows(plan, [m(a), m(b), m(c), m(d)]);

  const edges = isFar ? [0, 1] : [0, 0.06, 0.94, 1];
  const window = (i: number): number =>
    isFar || i === 1 ? PAINT.glass : PAINT.body;
  faces.panel([m(a), a, d, m(d)], edges, [0, 1], window);
  faces.panel(
    [m(b), b, c, m(c)],
    edges,
    [0, 1],
    shape.isVan === true ? () => PAINT.body : window,
  );
  // The roof is a little round: its ends are closed.
  const ridge = isFar ? 0 : 0.05;
  const front: V3 = [0, d[1] + ridge, d[2]];
  const rear: V3 = [0, c[1] + ridge, c[2]];
  faces.sides(d, c, rear, front, PAINT.body);
  faces.tri(m(d), d, front, PAINT.body);
  faces.tri(m(c), c, rear, PAINT.body);
}

/** The windows of one side; a van has them beside its driver only. */
function addWindows(
  { faces, shape: { pillars, isVan = false }, isFar }: CarPlan,
  corners: readonly [V3, V3, V3, V3],
): void {
  if (isFar) {
    const us = isVan ? [0, pillars[0]!, 1] : [0, 1];
    faces.panel(corners, us, [0, 0.85, 1], (i, j) =>
      i === 0 && j === 0 ? PAINT.glass : PAINT.body,
    );
    return;
  }
  const between = pillars.flatMap((at) => [at - 0.022, at + 0.022]);
  const us = [0, 0.07, ...between, 0.95, 1];
  faces.panel(corners, us, [0.03, 0.86, 1], (i, j) => {
    const isWindow = j === 0 && i % 2 === 1 && !(isVan && i > 1);
    return isWindow ? PAINT.glass : PAINT.body;
  });
}

/** Mirrors at the foot of the windscreen. */
function addMirrors({ faces, shape, w, z }: CarPlan): void {
  const at = z(shape.screen[0] + 0.42);
  for (const side of [1, -1]) {
    const x = [side * w * 0.95, side * (w + 0.13)].sort((p, q) => p - q);
    faces.box(
      [x[0]!, shape.belt + 0.02, at],
      [x[1]!, shape.belt + 0.15, at + 0.09],
      PAINT.body,
    );
  }
}

/** A long box on wheels with windows all round. */
function bus(isFar: boolean): number[] {
  const faces = new Faces();
  const [lengthM, widthM, heightM] = VEHICLE_SIZE_M.bus;
  const [l, w] = [lengthM / 2, widthM / 2];
  const [low, top] = [0.32, heightM - 0.08];
  const windows = isFar ? 1 : 7;
  const us = [0, 0.02];
  for (let i = 0; i < windows; i += 1) {
    const [from, to] = [
      0.02 + (0.95 * i) / windows,
      0.02 + (0.95 * (i + 1)) / windows,
    ];
    us.push(from + (isFar ? 0.95 : 0.118), to);
  }
  us.push(1);
  const side = (x: number): [V3, V3, V3, V3] => [
    [x, low, -l],
    [x, low, l],
    [x * 0.97, top, l],
    [x * 0.97, top, -l],
  ];
  for (const x of [w, -w]) {
    faces.panel(side(x), us, [0, 0.16, 0.36, 0.86, 1], (i, j) => {
      if (j === 2 && i % 2 === 1 && i < us.length - 2) return PAINT.glass;
      // Doors on the side of the kerb reach down as glass does.
      return j === 0 ? PAINT.second : j === 2 && !isFar ? DARK : PAINT.body;
    });
  }
  const end = (
    z: number,
    lamp: number,
    glass: readonly [number, number],
  ): void =>
    faces.panel(
      [
        [-w, low, z],
        [w, low, z],
        [w * 0.97, top, z],
        [-w * 0.97, top, z],
      ],
      [0, 0.16, 0.84, 1],
      [0, 0.1, 0.2, glass[0], glass[1], 1],
      (i, j) => {
        if (j === 1) return i === 1 ? PAINT.second : lamp;
        if (j === 3) return PAINT.glass;
        return j === 0 ? PAINT.second : PAINT.body;
      },
    );
  end(-l, PAINT.head, [0.3, 0.86]);
  end(l, PAINT.tail, [0.55, 0.85]);
  faces.sides(
    [w * 0.97, top, -l],
    [w * 0.97, top, l],
    [0, heightM, l],
    [0, heightM, -l],
    PAINT.body,
  );
  for (const z of [-l, l]) {
    faces.tri(
      [-w * 0.97, top, z],
      [w * 0.97, top, z],
      [0, heightM, z],
      PAINT.body,
    );
  }
  if (!isFar) {
    faces.box(
      [-0.8, heightM - 0.05, -l * 0.5],
      [0.8, heightM + 0.2, -l * 0.12],
      0xc9ccce,
    );
    for (const x of [w + 0.02, -w - 0.2]) {
      faces.box([x, 1.9, -l - 0.14], [x + 0.18, 2.35, -l - 0.02], DARK);
    }
  }
  for (const z of [-l + 2.6, l - 3.1]) faces.axle(z, w + 0.035, 0.48, isFar);
  return faces.corners;
}

/** A cab with a box behind it. */
function truck(isFar: boolean): number[] {
  const faces = new Faces();
  const [lengthM, widthM, heightM] = VEHICLE_SIZE_M.truck;
  const [l, w] = [lengthM / 2, widthM / 2];
  const [back, top] = [-l + 1.75, 2.35];
  for (const x of [w * 0.96, -w * 0.96]) {
    faces.panel(
      [
        [x, 0.42, -l],
        [x, 0.42, back],
        [x * 0.95, top, back],
        [x * 0.95, top, -l + 0.22],
      ],
      [0, 0.12, 0.8, 1],
      [0, 0.5, 0.88, 1],
      (i, j) => (j === 1 && i === 1 ? PAINT.glass : PAINT.body),
    );
  }
  const c = w * 0.96;
  faces.panel(
    [
      [-c, 0.42, -l],
      [c, 0.42, -l],
      [c * 0.95, top, -l + 0.22],
      [-c * 0.95, top, -l + 0.22],
    ],
    [0, 0.2, 0.8, 1],
    [0, 0.16, 0.3, 0.5, 0.9, 1],
    (i, j) => {
      if (j === 1) return i === 1 ? CHROME : PAINT.head;
      return j === 3 ? PAINT.glass : j === 0 ? DARK : PAINT.body;
    },
  );
  faces.quad(
    [-c, top, -l + 0.22],
    [c, top, -l + 0.22],
    [c, top, back],
    [-c, top, back],
    PAINT.body,
  );
  faces.box([-w, 0.85, back + 0.12], [w, heightM, l], PAINT.second);
  faces.box([-w * 0.8, 0.5, back], [w * 0.8, 0.85, l - 0.05], DARK);
  for (const x of [-w * 0.82, w * 0.6]) {
    const z = l + 0.01;
    faces.quad(
      [x, 0.62, z],
      [x + 0.24, 0.62, z],
      [x + 0.24, 0.8, z],
      [x, 0.8, z],
      PAINT.tail,
    );
  }
  for (const z of [-l + 1.05, l - 1.55]) faces.axle(z, w + 0.03, 0.45, isFar);
  return faces.corners;
}

/** Three wheels, a hood and a bench, open at its sides. */
function rickshaw(isFar: boolean): number[] {
  const faces = new Faces();
  const [lengthM, widthM, heightM] = VEHICLE_SIZE_M.rickshaw;
  const [l, w] = [lengthM / 2, widthM / 2];
  const low = 0.28;
  const nose: V3 = [0.28, low, -l];
  const noseTop: V3 = [0.3, 0.95, -l + 0.14];
  const wide: V3 = [w, low, -l + 1.05];
  const wideTop: V3 = [w, 0.72, -l + 1.05];
  const end: V3 = [w, low, l];
  const endTop: V3 = [w * 0.97, 0.86, l];
  const m = ([x, y, z]: V3): V3 => [-x, y, z];
  faces.sides(nose, wide, wideTop, noseTop, PAINT.body);
  faces.sides(wide, end, endTop, wideTop, PAINT.body);
  faces.quad(m(nose), nose, noseTop, m(noseTop), PAINT.body);
  // The windscreen and the hood over all of it.
  const roof: V3 = [w * 0.82, heightM - 0.1, -l + 0.5];
  const roofEnd: V3 = [w * 0.9, heightM - 0.12, l - 0.12];
  faces.quad(m(noseTop), noseTop, roof, m(roof), PAINT.glass);
  faces.sides(
    roof,
    roofEnd,
    [0, heightM, l - 0.15],
    [0, heightM, -l + 0.55],
    PAINT.second,
  );
  faces.quad(m(endTop), endTop, roofEnd, m(roofEnd), PAINT.second);
  faces.quad(m(end), end, endTop, m(endTop), PAINT.body);
  const back: V3 = [w * 0.95, 0.8, l - 0.75];
  faces.sides(
    endTop,
    back,
    [w * 0.88, heightM - 0.12, l - 0.7],
    roofEnd,
    PAINT.second,
  );
  // The bench and who drives: dark behind the open sides.
  faces.box([-w * 0.85, 0.5, l - 0.95], [w * 0.85, 1.2, l - 0.25], DARK);
  faces.box([-0.2, 0.75, -l + 0.95], [0.2, 1.3, -l + 1.2], 0x5d6a78);
  faces.box([-0.1, 1.3, -l + 0.97], [0.1, 1.53, -l + 1.17], PAINT.skin);
  const z = -l - 0.02;
  faces.quad(
    [-0.1, 0.7, z],
    [0.1, 0.7, z],
    [0.1, 0.88, z],
    [-0.1, 0.88, z],
    PAINT.head,
  );
  for (const x of [-w * 0.85, w * 0.67]) {
    const at = l + 0.01;
    faces.quad(
      [x, 0.55, at],
      [x + 0.12, 0.55, at],
      [x + 0.12, 0.72, at],
      [x, 0.72, at],
      PAINT.tail,
    );
  }
  faces.axle(l - 0.45, w * 0.96, 0.22, isFar);
  faces.axle(-l + 0.28, 0.09, 0.22, true);
  return faces.corners;
}

/** A bicycle and who rides it; the legs say so in their paint. */
function cyclist(isFar: boolean): number[] {
  const faces = new Faces();
  addWheels(faces, isFar);
  addFrame(faces, isFar);
  addLegs(faces, isFar);
  addRider(faces, isFar);
  return faces.corners;
}

const FRAME = 0x33393e;

function addWheels(faces: Faces, isFar: boolean): void {
  const n = isFar ? 6 : 10;
  for (const z of [-0.53, 0.53]) {
    for (let i = 0; i < n; i += 1) {
      const at = (k: number, r: number): V3 => {
        const angle = (k / n) * Math.PI * 2;
        return [0, 0.34 + Math.cos(angle) * r, z + Math.sin(angle) * r];
      };
      faces.quad(
        at(i, 0.34),
        at(i + 1, 0.34),
        at(i + 1, 0.275),
        at(i, 0.275),
        TYRE,
      );
    }
  }
}

function addFrame(faces: Faces, isFar: boolean): void {
  const bar = ([y0, z0]: V2, [y1, z1]: V2, half = 0.022): void => {
    for (const [dx, dz] of [
      [half, half],
      [half, -half],
    ] as const) {
      faces.quad(
        [-dx, y0, z0 - dz],
        [dx, y0, z0 + dz],
        [dx, y1, z1 + dz],
        [-dx, y1, z1 - dz],
        FRAME,
      );
    }
  };
  bar([0.34, -0.53], [0.98, -0.38]);
  bar([0.34, 0.02], [0.95, 0.2]);
  if (isFar) return;
  bar([0.82, -0.4], [0.82, 0.16]);
  bar([0.78, -0.4], [0.34, 0.02]);
  bar([0.34, 0.02], [0.34, 0.53]);
  bar([0.34, 0.53], [0.82, 0.16]);
  faces.box([-0.26, 0.98, -0.42], [0.26, 1.01, -0.38], FRAME);
  faces.box([-0.07, 0.93, 0.08], [0.07, 0.98, 0.32], DARK);
  faces.box([-0.04, 0.8, -0.56], [0.04, 0.88, -0.5], PAINT.head);
  faces.box([-0.03, 0.62, 0.84], [0.03, 0.7, 0.88], PAINT.tail);
}

/** THE LEGS hang straight from the hip; the shader bends and turns them. */
function addLegs(faces: Faces, isFar: boolean): void {
  for (const [x, leg] of [
    [-0.1, PAINT.leftLeg],
    [0.1, PAINT.rightLeg],
  ] as const) {
    const sides = isFar ? 3 : 4;
    const ring = (down: number, r: number, i: number): V3 => {
      const angle = (i / sides) * Math.PI * 2;
      return [x + Math.sin(angle) * r, down, Math.cos(angle) * r];
    };
    const parts = [
      [0, 0.085],
      [0.5, 0.07],
      [1, 0.045],
    ] as const;
    for (let k = 1; k < parts.length; k += 1) {
      const [[d0, r0], [d1, r1]] = [parts[k - 1]!, parts[k]!];
      for (let i = 0; i < sides; i += 1) {
        for (const [d, r, j] of [
          [d0, r0, i],
          [d0, r0, i + 1],
          [d1, r1, i + 1],
          [d0, r0, i],
          [d1, r1, i + 1],
          [d1, r1, i],
        ] as const) {
          const [px, , pz] = ring(d, r, j);
          faces.corners.push(px, 0, pz, leg + d);
        }
      }
    }
  }
}

function addRider(faces: Faces, isFar: boolean): void {
  const sides = isFar ? 4 : 7;
  faces.column(
    [
      [0.92, 0.15, 0.12, 0.17],
      [1.18, 0.15, 0.11, 0.07],
      [1.4, 0.2, 0.12, -0.06],
      [1.49, 0.09, 0.07, -0.1],
    ],
    sides,
    PAINT.body,
  );
  for (const side of [-1, 1]) {
    const x = side * 0.2;
    // Arms to the handlebar.
    faces.quad(
      [x - 0.045, 1.33, -0.02],
      [x + 0.045, 1.33, -0.02],
      [x + 0.035, 1.03, -0.4],
      [x - 0.035, 1.03, -0.4],
      PAINT.body,
    );
    if (isFar) continue;
    faces.quad(
      [x, 1.38, -0.07],
      [x, 1.28, 0.02],
      [x, 0.99, -0.38],
      [x, 1.06, -0.42],
      PAINT.body,
    );
    faces.box([x - 0.04, 0.99, -0.45], [x + 0.04, 1.06, -0.36], PAINT.skin);
  }
  faces.column(
    [
      [1.47, 0.055, 0.055, -0.11],
      [1.58, 0.08, 0.095, -0.14],
      [1.68, 0.085, 0.1, -0.14],
    ],
    isFar ? 4 : 6,
    PAINT.skin,
  );
  faces.column(
    [
      [1.63, 0.1, 0.125, -0.12],
      [1.73, 0.085, 0.11, -0.12],
      [1.79, 0.04, 0.05, -0.11],
    ],
    isFar ? 4 : 6,
    0x3a2e27,
  );
}

function modelOf(kind: VehicleKind, isFar: boolean): number[] {
  const shape = CARS[kind];
  if (shape !== undefined) return car(kind, shape, isFar);
  if (kind === "bus") return bus(isFar);
  if (kind === "truck") return truck(isFar);
  return kind === "rickshaw" ? rickshaw(isFar) : cyclist(isFar);
}

/** All kinds in one table: a row each, filled up with corners at its start. */
export interface VehicleTable {
  /** `CORNER_FIELDS` numbers per corner, `corners` of them per kind. */
  readonly values: Float32Array;
  readonly corners: number;
  /** The triangles each kind really has. */
  readonly triangles: readonly number[];
}

/** The models of every kind, near by or for down the road. */
export function vehicleTable(isFar: boolean): VehicleTable {
  const models = VEHICLE_KINDS.map((kind) => modelOf(kind, isFar));
  const corners = Math.max(...models.map((m) => m.length)) / CORNER_FIELDS;
  const values = new Float32Array(models.length * corners * CORNER_FIELDS);
  models.forEach((model, i) => values.set(model, i * corners * CORNER_FIELDS));
  return {
    values,
    corners,
    triangles: models.map((m) => m.length / CORNER_FIELDS / 3),
  };
}
