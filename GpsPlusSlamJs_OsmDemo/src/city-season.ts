/**
 * The year on the city and the land around it: reads the link, asks the
 * library's season rules for the scene's day and hands the answer to its look
 * (`createSeasonLook` in `osm-h3`). On by default; snow in a low town shows
 * only where a weather report says so.
 *
 * @see city-season.ts.md
 */
import { chainShaderPatch } from "gps-plus-slam-app-framework/utils/chain-shader-patch";
import {
  createSeasonLook,
  frostAt,
  seasonAt,
  townSnowFrom,
  type ReportedHour,
  type SeasonDay,
} from "osm-h3/three";
import type * as THREE from "three";

import { smoothstep } from "./easing.js";

/** `off` draws no season, `snow` and `frost` force theirs, to look at them. */
export type CitySeasonMode = "auto" | "off" | "snow" | "frost";

const MODES: readonly string[] = ["auto", "off", "snow", "frost"];
const HOUR_MS = 3_600_000;
/** Snow that fell longer ago is not asked after. */
const SNOW_REMEMBERED_MS = 48 * HOUR_MS;
/** The sun's heights between which it clears the frost it falls on, degrees. */
const THAW = Object.freeze({ fromDeg: 1, toDeg: 7 });

/** `season=`; an unknown value is ignored with one warning. */
export function citySeasonAtBoot(
  search: string,
  warn: (message: string) => void = console.warn,
): CitySeasonMode {
  const raw = new URLSearchParams(search).get("season");
  if (raw === null) return "auto";
  if (MODES.includes(raw)) return raw as CitySeasonMode;
  warn(`season "${raw}" ignored: it is auto, off, snow or frost`);
  return "auto";
}

interface Place {
  readonly lat: number;
  readonly lng: number;
}

/** The part of a weather source this reads (`weather-source.ts`). */
export interface SeasonWeather {
  at(place: Place, atMs: number): ReportedHour | undefined;
  range(place: Place, fromMs: number, toMs: number): readonly ReportedHour[];
}

export interface CitySeasonOptions {
  readonly mode: Exclude<CitySeasonMode, "off">;
  /** The scene's moment and place, asked before each frame. */
  readonly now: () => { readonly instantMs: number; readonly place: Place };
  /** The sun's height there, radians. */
  readonly sunHeight: (instantMs: number, place: Place) => number;
  /** The reports, on a page that asks for any. */
  readonly weather?: SeasonWeather | undefined;
}

/** The day to show; `datumM` is the scene's height over the sea. */
export function citySeasonDay(
  { mode, now, sunHeight, weather }: CitySeasonOptions,
  datumM: number,
): SeasonDay {
  const { instantMs, place } = now();
  const at = { instantMs, lat: place.lat, lng: place.lng, heightM: datumM };
  const sunElevationRad = sunHeight(instantMs, place);
  const rising = sunHeight(instantMs + HOUR_MS / 6, place) > sunElevationRad;
  const sunDeg = (sunElevationRad * 180) / Math.PI;
  const thawed = (sunDeg - THAW.fromDeg) / (THAW.toDeg - THAW.fromDeg);
  return {
    state: seasonAt(at),
    townSnow:
      mode === "snow"
        ? 1
        : townSnowFrom(
            weather?.range(place, instantMs - SNOW_REMEMBERED_MS, instantMs) ??
              [],
          ),
    frost:
      mode === "frost"
        ? 1
        : frostAt({
            ...at,
            sunElevationRad,
            rising,
            weather: weather?.at(place, instantMs),
          }),
    melted: smoothstep(Math.min(1, Math.max(0, thawed))),
  };
}

export interface CitySeason {
  /** Patches the city ground's material, once, before its land-use tint. */
  applyToGround(material: THREE.Material): void;
  /** The scene's origin, for snow patches that stay where they are. */
  setOrigin(origin: Place): void;
  /** Before each frame: the day, the camera and whatever is new in the scene. */
  prepareFrame(frame: {
    readonly scene: THREE.Object3D;
    readonly eye: THREE.Vector3Like;
    readonly datumM: number;
  }): void;
  /** A tile set's `load-model` listener, for the land around the city. */
  readonly onTile: (event: unknown) => void;
  /** The globe's space to the scene's, before each frame that draws both. */
  matchGlobe(nearFromWorld: THREE.Matrix4): void;
  /** Off while AR borrows the materials: the street is the real one. */
  setEnabled(on: boolean): void;
}

/** The season at work in a page. */
export function createCitySeason(options: CitySeasonOptions): CitySeason {
  const look = createSeasonLook(chainShaderPatch);
  let origin: Place | undefined;
  let shownFor = "";
  let shownHour: ReportedHour | undefined;

  /** Anew once a minute of the scene's time, and with a place or a report. */
  const follow = (datumM: number): void => {
    const { instantMs, place } = options.now();
    const key = `${Math.floor(instantMs / 60_000)} ${place.lat} ${place.lng} ${origin?.lat} ${origin?.lng} ${datumM}`;
    const hour = options.weather?.at(place, instantMs);
    if (key === shownFor && hour === shownHour) return;
    shownFor = key;
    shownHour = hour;
    look.setPlace({ ...(origin ?? place), datumM });
    look.setDay(citySeasonDay(options, datumM));
  };

  return {
    applyToGround: look.applyToGround,
    setOrigin(next) {
      origin = { lat: next.lat, lng: next.lng };
    },
    prepareFrame({ scene, eye, datumM }) {
      follow(datumM);
      look.setEye(eye);
      look.applyTo(scene);
    },
    onTile: look.onTile,
    matchGlobe: look.matchGlobe,
    setEnabled: look.setEnabled,
  };
}
