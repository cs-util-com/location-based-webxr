/**
 * The windows on the city's walls: what the link asks for and which of them
 * are lit. Read-only at boot and off without the key, so the page draws the
 * smooth walls it always did.
 *
 * @see city-windows.ts.md
 */

import {
  createWallWindows,
  setWindowLight,
  WINDOW_LOOKS,
  windowLightAt,
  type WallWindows,
} from "osm-h3/three";
import {
  apparentSolarTimeHours,
  solarPosition,
} from "gps-plus-slam-app-framework/geo/solar-position";

/**
 * The windows of a link with `windows=engraved`, `glass` or `framed`, fading
 * out from `windowfade=<metres>`; undefined for a link without the key. An
 * unknown look or a fade outside 20 to 5000 m is ignored with one warning.
 */
export function windowsAtBoot(
  search: string,
  warn: (message: string) => void = console.warn,
): WallWindows | undefined {
  const params = new URLSearchParams(search);
  const asked = params.get("windows");
  if (asked === null || asked === "off") return undefined;
  const look = WINDOW_LOOKS.find((name) => name === asked);
  if (look === undefined) {
    warn(`windows "${asked}" ignored: it is one of ${WINDOW_LOOKS.join(", ")}`);
    return undefined;
  }
  const raw = params.get("windowfade");
  if (raw === null) return createWallWindows(look);
  const fadeM = Number(raw);
  if (raw !== "" && fadeM >= 20 && fadeM <= 5000) {
    return createWallWindows(look, fadeM);
  }
  warn(`windowfade "${raw}" ignored: it needs 20 to 5000 metres`);
  return createWallWindows(look);
}

/** Lights the windows for the sun of `instantMs` at a place. */
export function lightWindows(
  windows: WallWindows,
  sun: {
    readonly instantMs: number;
    readonly place: { readonly lat: number; readonly lng: number };
  },
): void {
  const { instantMs, place } = sun;
  const elevation = solarPosition(instantMs, place.lat, place.lng).elevationRad;
  setWindowLight(
    windows,
    windowLightAt(
      (elevation * 180) / Math.PI,
      apparentSolarTimeHours(instantMs, place.lng),
    ),
  );
}
