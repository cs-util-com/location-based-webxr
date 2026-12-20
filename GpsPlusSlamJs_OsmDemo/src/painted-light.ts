/**
 * The light of a scheme lit by a map look (the painted one, the old town):
 * today's light, handed over to the map look
 * (`map-look.ts` in the app framework) by a weight that falls with the sun
 * (`painted-evening.ts`). At weight 1
 * it is the light the dialog shows under that scheme (brighter
 * exposure, pale veil, earlier haze start) with a fill light and without the
 * physical haze; at weight 0 it is exactly today's light, so evening and
 * night keep theirs.
 *
 * The map look's own curves do the mixing (`mapLookParameters`): the
 * exposure is today's plus a weighted offset, and the density scale has a
 * knee. Nothing here mixes those a second time. A field the viewer set (the
 * dialog's `touched`, or a value off its default) keeps its value at every
 * weight.
 *
 * Pure: no three.js objects, so it runs in node.
 *
 * @see painted-light.ts.md
 */

import {
  MAP_LOOK,
  mapLookParameters,
  type MapLook,
} from "gps-plus-slam-app-framework/visualization/atmosphere/map-look";

import { TONE_MAPPING_EXPOSURE } from "./atmosphere-rig.js";
import {
  DEFAULT_LIGHT_SETTINGS,
  mapLookDefaults,
  rebaseLightSettings,
  veilOf,
  type LightSettings,
} from "./light-settings.js";
import { rigLightOf, type BlendedLight } from "./look-light.js";
import { blendVeils, veilBlendOf } from "./veil-blend.js";

/**
 * The painted light at `weight` (its share, in [0, 1]) for the
 * dialog's `current` settings, read against its `defaults` with the
 * `touched` fields kept. `mapLook` is the look of the drawn scheme
 * (`mapLookOf`), the painted scheme's when left out.
 *
 * @throws RangeError for a weight outside [0, 1] or not finite.
 */
export function paintedLight(
  current: LightSettings,
  defaults: LightSettings,
  touched: ReadonlySet<keyof LightSettings>,
  weight: number,
  mapLook: MapLook = MAP_LOOK,
): BlendedLight {
  const under = (scheme: LightSettings): LightSettings =>
    rebaseLightSettings(current, defaults, scheme, touched);
  const today = under(DEFAULT_LIGHT_SETTINGS);
  const painted = under(mapLookDefaults(mapLook));
  const look = mapLookParameters(weight, "neutral", {
    todayStartRatio: today.hazeStartRatio,
    look: mapLook,
  });
  if (weight === 0) return { settings: today, light: rigLightOf(today) };
  // A field that is the same under both lights is the viewer's own value.
  const settings: LightSettings = {
    ...painted,
    exposureEv:
      painted.exposureEv === today.exposureEv
        ? today.exposureEv
        : today.exposureEv + look.exposureOffsetEv,
    hazeStartRatio:
      painted.hazeStartRatio === today.hazeStartRatio
        ? today.hazeStartRatio
        : (look.hazeStartRatio ?? today.hazeStartRatio),
  };
  const strength = look.veil?.strength ?? 0;
  return {
    settings,
    light: {
      ...rigLightOf(settings),
      veil: blendVeils(
        [painted, today].map((s) =>
          veilBlendOf(veilOf(s), TONE_MAPPING_EXPOSURE),
        ),
        [strength, 1 - strength],
      ),
      mapLook: { weight, densityScale: look.densityScale, look: mapLook },
    },
  };
}
