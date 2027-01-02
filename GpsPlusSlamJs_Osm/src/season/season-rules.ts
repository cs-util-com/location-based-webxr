/**
 * What the date, the place and its height say about the year: how far the
 * leaves have turned, where snow lies, where the trees end and whether a
 * morning is white with frost. Pure numbers from the climate, never from a
 * list of places. Whether snow lies in a low town is weather and no season:
 * only a report says so (`townSnowFrom`).
 *
 * @see season-rules.ts.md
 */
import {
  climateSharesAt,
  drynessAt,
  treeLineM,
  type Climate,
} from "../region/climate.js";

const DAY_MS = 86_400_000;
const YEAR_DAYS = 365.25;

/** A moment at a place. */
export interface SeasonPlace {
  readonly instantMs: number;
  readonly lat: number;
  readonly lng: number;
  /** Height over the sea, metres. */
  readonly heightM: number;
}

/** The leaf trees of a place on a day; every field 0 to 1. */
export interface LeafSeason {
  /** How far the leaves have turned. */
  readonly autumn: number;
  /** How far the crowns have gone over to winter's quiet colour. */
  readonly winter: number;
  /** How far the flowering trees flower. */
  readonly blossom: number;
  /** How young the leaves are: the light green of spring. */
  readonly fresh: number;
  /** The share of leaf trees that turn at all; the others are evergreen. */
  readonly turning: number;
  /** How many of the turning trees turn red rather than yellow. */
  readonly red: number;
}

/** What a view needs for its place and day. */
export interface SeasonState {
  readonly foot: LeafSeason;
  readonly footM: number;
  /** The same higher up, where autumn comes sooner and spring later. */
  readonly top: LeafSeason;
  readonly topM: number;
  readonly snowLineM: number;
  readonly treeLineM: number;
}

/** A weather report's hour, as far as it is known. */
export interface ReportedHour {
  readonly temperatureC?: number;
  readonly cloudCover?: number;
  /** Snow as water, mm per hour. */
  readonly snowMmPerH?: number;
}

/** Eased 0 to 1 while `x` goes from `from` to `to`. */
function ease(x: number, from: number, to: number): number {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/** The value at `x` on a line through points sorted by their first number. */
function between(
  x: number,
  points: readonly (readonly [number, number])[],
): number {
  let [x0, y0] = points[0] ?? [0, 0];
  for (const [x1, y1] of points) {
    if (x <= x1)
      return x1 === x0 ? y1 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    [x0, y0] = [x1, y1];
  }
  return y0;
}

/** The day of the northern year, 0 to 365: half a year on in the south. */
function northernDay(instantMs: number, lat: number): number {
  const year = new Date(instantMs).getUTCFullYear();
  const day = (instantMs - Date.UTC(year, 0, 1)) / DAY_MS;
  return lat < 0 ? (day + YEAR_DAYS / 2) % YEAR_DAYS : day;
}

/** How far a longitude lies in a band, eased over 10 degrees outside it. */
function inBand(lng: number, from: number, to: number): number {
  return Math.min(ease(lng, from - 10, from), 1 - ease(lng, to, to + 10));
}

/**
 * The leaf trees of a place on a day. Autumn comes 2.5 days later per degree
 * toward the equator and a day sooner per 40 m up, spring 2 days sooner per
 * degree and a day later per 40 m (the usual rules of thumb of phenology).
 * Nothing between the tropics or in a tropical climate: the seasons fade in
 * from 24 to 34 degrees.
 */
export function leafSeasonAt(place: SeasonPlace): LeafSeason {
  const { instantMs, lng } = place;
  const north = Math.abs(place.lat);
  const day = northernDay(instantMs, place.lat);
  const south = 50 - north;
  const later = Math.min(75, Math.max(0, place.heightM) / 40);
  const has =
    ease(north, 24, 34) *
    Math.max(0, 1 - shareOf(place, ["tropical-wet", "tropical-dry"]));
  const turn = 276 + 2.5 * Math.max(-10, south) - later;
  const spring = 108 - 2 * Math.max(-12, south) + later;
  const inSpring = day < 205;
  const autumn = inSpring ? 0 : ease(day, turn - 8, turn + 28);
  const gone = ease(day, turn + 34, turn + 66);
  const out = ease(day, spring - 14, spring + 14);
  return {
    // The colour stays under the winter's, which covers it.
    autumn: has * (inSpring ? 1 - ease(day, spring - 14, spring) : autumn),
    winter: has * (inSpring ? 1 - out : gone),
    blossom:
      has *
      ease(day, spring - 16, spring - 6) *
      (1 - ease(day, spring + 14, spring + 28)),
    fresh: has * out * (1 - ease(day, spring + 20, spring + 60)),
    turning: 0.92 - 0.5 * evergreenShare(place),
    red: 0.3 + 0.45 * redShare(place.lat, lng),
  };
}

/** How much of a place has one of these climates, 0 to 1. */
function shareOf(
  { lat, lng }: SeasonPlace,
  climates: readonly Climate[],
): number {
  return climateSharesAt({ lat, lng }).reduce(
    (sum, { kind, share }) => sum + (climates.includes(kind) ? share : 0),
    0,
  );
}

/**
 * How much of a place has the evergreen leaf trees of mild winters, 0 to 1:
 * olive and holm oak round the Mediterranean, camphor and live oak in the warm
 * rain of the subtropics, eucalyptus and figs in the south.
 */
function evergreenShare(place: SeasonPlace): number {
  return Math.max(
    shareOf(place, ["mediterranean", "desert"]),
    1 - ease(Math.abs(place.lat), 28, 38),
    place.lat < 0 ? 1 : 0,
  );
}

/** The red maples: eastern North America and eastern Asia. */
function redShare(lat: number, lng: number): number {
  if (lat < 0) return 0;
  return Math.max(inBand(lng, -95, -55), inBand(lng, 115, 148));
}

/** Mean height of the lasting summer snow, metres, by degrees of latitude. */
const SUMMER_SNOW = [
  [0, 5000],
  [20, 5700],
  [30, 5600],
  [40, 3900],
  [47, 3000],
  [60, 1700],
  [70, 1000],
  [80, 500],
  [90, 500],
] as const;
/** The line sinks this far by the end of winter, away from the tropics. */
const WINTER_SINKS_M = 2000;
/** Where little falls, little stays: in a desert the line is this much higher. */
const DRY_RAISES_M = 800;
/**
 * By the date alone no snow lies below this height. Farther down it comes and
 * goes with the weather even in cold countries.
 */
const LOWEST_SNOW_M = 500;

/**
 * The height over the sea above which snow lies on a day, from the climate:
 * deepest in the middle of February, highest in the middle of August.
 */
export function snowLineM({
  instantMs,
  lat,
  lng,
}: Pick<SeasonPlace, "instantMs" | "lat" | "lng">): number {
  const north = Math.abs(lat);
  const day = northernDay(instantMs, lat);
  const cold = 0.5 + 0.5 * Math.cos(((day - 46) / YEAR_DAYS) * 2 * Math.PI);
  const line =
    between(north, SUMMER_SNOW) +
    DRY_RAISES_M * drynessAt({ lat, lng }) -
    WINTER_SINKS_M * ease(north, 22, 42) * cold;
  return Math.max(LOWEST_SNOW_M, line);
}

/** How far above the place the second leaf season is taken, metres. */
const TOP_ABOVE_M = 1000;

/** Everything a view of a place needs to know of a day. */
export function seasonAt(place: SeasonPlace): SeasonState {
  const topM = place.heightM + TOP_ABOVE_M;
  return {
    foot: leafSeasonAt(place),
    footM: place.heightM,
    top: leafSeasonAt({ ...place, heightM: topM }),
    topM,
    snowLineM: snowLineM(place),
    treeLineM: treeLineM(place.lat),
  };
}

/** The usual coldest temperature of a night, degrees Celsius. */
function usualNightC(place: SeasonPlace): number {
  const north = Math.abs(place.lat);
  const day = northernDay(place.instantMs, place.lat);
  const cold = 0.5 + 0.5 * Math.cos(((day - 25) / YEAR_DAYS) * 2 * Math.PI);
  const summer = between(north, [
    [0, 22],
    [25, 23],
    [45, 14],
    [60, 10],
    [90, -2],
  ]);
  const winter = between(north, [
    [0, 21],
    [20, 14],
    [35, 2],
    [50, -2],
    [60, -7],
    [90, -32],
  ]);
  const height = Math.max(0, place.heightM) * 0.006;
  return summer + (winter - summer) * cold - height;
}

/** A number from 0 to 1 that belongs to one day at one place. */
function ownOfDay({ instantMs, lat, lng }: SeasonPlace): number {
  // The local day, and the place to a degree: neighbours share their weather.
  const day = Math.floor(instantMs / DAY_MS + lng / 360);
  const seed =
    day * 12.9898 + Math.round(lat) * 78.233 + Math.round(lng) * 37.719;
  const wave = Math.sin(seed) * 43758.5453;
  return wave - Math.floor(wave);
}

export interface FrostPlace extends SeasonPlace {
  readonly sunElevationRad: number;
  /** Whether the sun climbs: no frost is left in the evening. */
  readonly rising: boolean;
  /** The hour's report, where there is one; else the climate guesses. */
  readonly weather?: ReportedHour | undefined;
}

/**
 * How white a morning is, 0 to 1: after a clear night below zero, from before
 * sunrise until the sun stands 14 degrees high. Without a report the climate
 * says how cold nights usually are, and about half of them are clear.
 */
export function frostAt(place: FrostPlace): number {
  if (!place.rising) return 0;
  const sunDeg = (place.sunElevationRad * 180) / Math.PI;
  const hour = 1 - ease(sunDeg, 4, 14);
  const own = ownOfDay(place);
  const reported = place.weather?.temperatureC;
  const coldC = reported ?? usualNightC(place) + 8 * (own - 0.5);
  const clear =
    place.weather?.cloudCover ?? (reported === undefined ? 1.6 * own : 0);
  return hour * (1 - ease(coldC, -2, 1.5)) * (1 - ease(clear, 0.45, 0.85));
}

/**
 * How much snow lies in a town, 0 to 1, from the reported hours before now,
 * the oldest first: 2 mm of water (about 2 cm of snow) cover it, and above
 * freezing it melts, faster the warmer. An hour that says nothing adds none.
 */
export function townSnowFrom(hours: Iterable<ReportedHour>): number {
  let waterMm = 0;
  for (const { snowMmPerH = 0, temperatureC = 0 } of hours) {
    waterMm += temperatureC <= 2 ? snowMmPerH : 0;
    waterMm = Math.max(0, waterMm - 0.04 * Math.max(0, temperatureC));
  }
  return ease(waterMm, 0, 2);
}
