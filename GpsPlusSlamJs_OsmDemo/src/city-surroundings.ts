/**
 * The fog on the land around the drawn city: reads the page's switch
 * (`cityhaze=`), gives the framework's ground fog (`ground-fog.ts`) the line at
 * which the loaded map cells end, and keeps it when the city changes.
 *
 * @see city-surroundings.ts.md
 */
import {
  createGroundFog,
  type GroundFog,
} from "gps-plus-slam-app-framework/visualization/atmosphere/ground-fog";
import {
  groundFogChoice,
  type GroundFogKey,
} from "gps-plus-slam-app-framework/visualization/atmosphere/ground-fog-looks";
import { cellToBoundary, isValidCell } from "h3-js";
import type { EnuFrame } from "osm-h3";

import { cityEdgeMap, type EdgePart } from "./city-edge.js";
import type { PlacedCity } from "./held-city.js";
import { lngDelta } from "./lng-delta.js";
import type { PerfSection } from "gps-plus-slam-app-framework/utils/perf-recorder";

/** `cityhaze=`: `m4`, also without the key, `m2`, or undefined for `off`. */
export function surroundingsAtBoot(search: string): GroundFogKey | undefined {
  return groundFogChoice(new URLSearchParams(search).get("cityhaze"));
}

export interface CitySurroundings extends Omit<GroundFog, "setEdge"> {
  /** The city as it is drawn, in the scene's frame. */
  setCity(city: PlacedCity, frame: EnuFrame): void;
  /** No city is drawn any more: it is off until the next one. */
  clear(): void;
}

/**
 * Nothing is drawn until a cell is there. `still`: no drift, for a visitor who
 * asked for less motion.
 */
export function createCitySurroundings(
  key: GroundFogKey,
  { still }: { readonly still?: boolean } = {},
): CitySurroundings {
  const { setEdge, ...fog } = createGroundFog(key, { still });
  let drawn: readonly unknown[] = [];
  let place: string | undefined;
  return {
    ...fog,
    setCity(city, frame) {
      const { lat, lng: originLng } = frame.origin;
      const now = [lat, originLng, ...city.parts.map(({ part }) => part)];
      if (now.length === drawn.length && now.every((v, i) => v === drawn[i])) {
        return;
      }
      // Off, and not taken for drawn, should the edge below fail.
      drawn = [];
      setEdge(undefined);
      if (place !== `${lat},${originLng}`) fog.placeChanged();
      place = `${lat},${originLng}`;
      const edge = cityEdgeMap(
        city.parts.map(({ part }): EdgePart =>
          isValidCell(part.cell)
            ? cellToBoundary(part.cell).map(([lat, lng]) => {
                // A cell on the antimeridian has corners on both sides of it.
                const nearLng = originLng + lngDelta(lng, originLng);
                const { x, y } = frame.toEnu({ lat, lng: nearLng });
                return { x, z: -y };
              })
            : [],
        ),
      );
      setEdge(edge);
      drawn = now;
    },
    clear() {
      drawn = [];
      setEdge(undefined);
    },
  };
}

/** The report's `fog` section: the look, and how much of it is drawn now. */
export function fogPerfSection(
  fog: Pick<GroundFog, "key" | "share"> | undefined,
): PerfSection {
  const look = fog?.key ?? "off";
  const share = Math.round((fog?.share() ?? 0) * 100) / 100;
  return { lines: [`fog ${look} · share ${share}`], json: { look, share } };
}
