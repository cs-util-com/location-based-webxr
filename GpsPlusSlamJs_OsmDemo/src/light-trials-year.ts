/**
 * What the date and the place alone say about the year: how far the leaves
 * have turned or fallen, where snow lies on mountains, where the moon stands.
 * Pure. It never guesses today's weather: snow in a town needs a report.
 *
 * @see light-trials-year.ts.md
 */
const DAY_MS = 86_400_000;
const DEG = Math.PI / 180;

const ease = (x: number, from: number, to: number): number => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** The day of the northern year, 0 to 365: half a year on in the south. */
export function northernDay(instantMs: number, lat: number): number {
  const year = new Date(instantMs).getUTCFullYear();
  const day = (instantMs - Date.UTC(year, 0, 1)) / DAY_MS;
  return lat < 0 ? (day + 182.6) % 365.25 : day;
}

export interface Season {
  /** How far the leaves have turned, 0 to 1. */
  readonly autumn: number;
  /** How bare the leaf trees are, 0 to 1. */
  readonly bare: number;
  /** How far the trees flower, 0 to 1. */
  readonly blossom: number;
  /** How pale the grass is: late summer and winter, 0 to 1. */
  readonly dry: number;
}

/**
 * The season of leaf trees. Autumn comes about 2.5 days later per degree
 * toward the equator, spring about 2 days earlier; within 23 degrees of it and
 * in the half-tropics up to 30 there is none.
 */
export function seasonAt(instantMs: number, lat: number): Season {
  const day = northernDay(instantMs, lat);
  const south = 50 - Math.abs(lat);
  const has = ease(Math.abs(lat), 24, 34);
  const turn = 272 + 2.5 * south;
  const spring = 112 - 2 * south;
  const fallen = ease(day, turn + 28, turn + 58);
  const out = ease(day, spring - 10, spring + 16);
  const bare = has * (day < 200 ? 1 - out : fallen);
  const autumn = has * (day < 200 ? 0 : ease(day, turn - 6, turn + 24));
  const blossom =
    has *
    ease(day, spring - 12, spring - 2) *
    (1 - ease(day, spring + 8, spring + 20));
  const winter =
    day < 200
      ? 1 - ease(day, spring - 30, spring + 5)
      : ease(day, turn + 20, turn + 70);
  return { autumn, bare, blossom, dry: has * winter };
}

/** Mean height of the lasting summer snow, metres, by degrees of latitude. */
const SUMMER_SNOW: readonly (readonly [number, number])[] = [
  [0, 5000],
  [20, 5700],
  [30, 5600],
  [40, 3900],
  [47, 3000],
  [60, 1700],
  [70, 1000],
  [80, 200],
  [90, 0],
];

/**
 * Over which height over the sea snow lies at this date, from the climate: the
 * summer line, sunk by up to 2,000 m at the end of winter away from the tropics.
 */
export function snowLineM(instantMs: number, lat: number): number {
  const north = Math.abs(lat);
  const at = SUMMER_SNOW.findIndex(([deg]) => deg >= north);
  const [d1, h1] = SUMMER_SNOW[Math.max(1, at)]!;
  const [d0, h0] = SUMMER_SNOW[Math.max(1, at) - 1]!;
  const summer = h0 + ((h1 - h0) * (north - d0)) / (d1 - d0);
  // Deepest in the middle of February, highest in the middle of August.
  const day = northernDay(instantMs, lat);
  const cold = 0.5 + 0.5 * Math.cos(((day - 46) / 365.25) * 2 * Math.PI);
  return summer - 2000 * ease(north, 22, 42) * cold;
}

export interface MoonSight {
  /** Toward the moon: east, up, south (the scene's axes). */
  readonly direction: readonly [number, number, number];
  /** The lit share of its disc, 0 to 1. */
  readonly lit: number;
  /** Whether it is growing. */
  readonly waxing: boolean;
}

/** The moon to about half a degree (the main terms of its motion). */
export function moonAt(instantMs: number, lat: number, lng: number): MoonSight {
  const days = instantMs / DAY_MS - 10_957.5;
  const l = (218.316 + 13.176396 * days) * DEG;
  const m = (134.963 + 13.064993 * days) * DEG;
  const f = (93.272 + 13.22935 * days) * DEG;
  const lon = l + 6.289 * DEG * Math.sin(m);
  const beta = 5.128 * DEG * Math.sin(f);
  const tilt = 23.4397 * DEG;
  const ra = Math.atan2(
    Math.sin(lon) * Math.cos(tilt) - Math.tan(beta) * Math.sin(tilt),
    Math.cos(lon),
  );
  const dec = Math.asin(
    Math.sin(beta) * Math.cos(tilt) +
      Math.cos(beta) * Math.sin(tilt) * Math.sin(lon),
  );
  const sidereal = (280.46062 + 360.98564737 * days + lng) * DEG;
  const hour = sidereal - ra;
  const phi = lat * DEG;
  const up =
    Math.sin(phi) * Math.sin(dec) +
    Math.cos(phi) * Math.cos(dec) * Math.cos(hour);
  const east = -Math.cos(dec) * Math.sin(hour);
  const north =
    Math.cos(phi) * Math.sin(dec) -
    Math.sin(phi) * Math.cos(dec) * Math.cos(hour);
  const g = (357.529 + 0.98560028 * days) * DEG;
  const sunLon =
    (280.459 + 0.98564736 * days) * DEG +
    1.915 * DEG * Math.sin(g) +
    0.02 * DEG * Math.sin(2 * g);
  const apart = Math.acos(Math.cos(beta) * Math.cos(lon - sunLon));
  return {
    direction: [east, up, -north],
    lit: (1 - Math.cos(apart)) / 2,
    waxing: Math.sin(lon - sunLon) > 0,
  };
}
