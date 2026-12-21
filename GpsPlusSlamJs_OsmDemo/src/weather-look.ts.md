# `weather-look.ts`

## Purpose

One hour of weather (`open-meteo.ts`) as the city's sky takes it: the cover,
the haze's visibility, the clouds' drift and how much of the sun's light
comes from the sky. Pure. `AtmosphereRig.setWeather` applies it and keeps
today's value for every field the look leaves out.

## Public API

- `WEATHER_LIGHT` - the mapping's knobs (below, with why each is what it is).
- `WeatherLook` - `{cloudCover?, visibilityKm?, wind?, diffuseShare?}`; a
  field the hour lacked is absent.
- `weatherLook(hour)` - the look of one hour.
- `directSunShare(diffuseShare, sunElevationRad)` - how much of the direct
  sun the weather leaves, 0 to 1.

## The mapping, and why each value is what it is

- **Cover = `cloud_cover` / 100.** The sky's `cloudCover` knob is already
  the share of the sky clouded, so the service's total cover goes in
  unchanged: no new cloud model, no tuning. The cover by height is not used:
  the sky has one cloud layer and no knob for its height.
- **Visibility, clamped to 9 to 60 km** (`WEATHER_LIGHT.visibilityKm`), the
  light dialog's own range (`LIGHT_SETTING_RANGES.hazeVisibilityKm`; a test
  holds the two equal, without an import that would make a cycle). The
  haze and the sky's tables are measured and tuned inside that range. A real
  hour of 19.4 km becomes 19 km: the value goes on the dialog's 1 km step,
  as the dialog's own looks do, because a new visibility rebuilds every sky
  table (31 ms against 17 on the measured phone), and a timelapse through
  hours of slightly different air should rebuild them only when the step
  moves. Below 9 km is fog, which this look does not draw; above 60 km the city at the 2.4 km far plane keeps nearly all
  its light, so a clear 70 km day and 60 km look the same.
- **Wind: the 850 hPa wind, m/s to km/s one to one, capped at 40 m/s**
  (`maxWindMs`). 850 hPa is about 1.5 km up, where the low clouds that
  dominate a grey day drift. One to one keeps today's drift for today's
  wind: the fixed sky drifts at 0.01 km/s, the same as a 10 m/s wind. The
  cap only stops a jet-level outlier from making the clouds race. The
  direction is the bearing the wind comes from; the cloud offset moves
  toward it, so the clouds move with the wind (scene x east, z south:
  `along = (sin, -cos)` of the bearing).
- **The diffuse share softens the sun.** `diffuseShare = diffuse / (direct +
diffuse)`, read only when the hour had at least 5 W/m² (`minLightWm2`):
  below that, around sunrise and sunset, the hourly mean says nothing about
  the sky. `directSunShare` is 1 up to a clear sky's share at the sun's
  height, 0 when all the light is diffuse, linear between, and 1 with the sun at or below the horizon (the night keeps its
  own floor light). The rig then:
  - keeps `sunFloor` (0.15) of the sun light plus the rest times that share,
    so a closed deck still lets the faces toward the sun read a little
    brighter and the city's shadows do not vanish whole;
  - returns `skyShare` (0.5) of the sun light it took as an even ambient sky
    light, about the mean cosine a lit face sees, so a grey day is about as
    bright overall, only flat;
  - multiplies the cloud shadows' strength by the share, so they fade out
    under a closed deck (where the light is diffuse) and stay under broken
    cloud with sun between.

- **The clear share depends on the sun's height.** The service's direct
  light is measured on a flat surface: the light on a surface facing the
  sun times the sine of the sun's height. Under a clear sky it therefore
  shrinks toward the horizon while the diffuse light does not, and the
  diffuse share climbs to 0.5 at 5 degrees with no cloud at all. Read
  against one fixed clear share, a clear evening would lose a third of its
  sun and its cloud shadows would fade. The clear share at height e is
  `max(clearDiffuseShare, k / (k + sin e))` with `k` =
  `clearDiffuseToNormal` 0.1 (a clear sky's diffuse over its direct light
  facing the sun: about 40 over 400 W/m² near sunset, 60 over 700 at a
  winter noon): 0.2 from about 24 degrees up, 0.37 at 10, 0.53 at 5. An
  overcast low sun still has almost no direct light, so it is still
  softened.
- **The radiation is the hour that covers the scene's time**, not the
  nearest stamp: the service's radiation is the mean over the hour before
  its stamp, so the nearest stamp could describe an hour centred up to an
  hour away (around sunset, partly darkness). `hourAt` takes it from the
  first stamp at or after the scene's time.

### Which value would change the verdict

- `clearDiffuseToNormal` 0.1: the winter noon's 0.09 would dim a clear
  sun at 10 degrees a little (to about 97 %); 0.2 or more would let a thin
  grey sky at a low sun read as clear.
- `sunFloor` 0 would make a closed deck shadowless and every face equal;
  0.3 or more would make an overcast noon look sunny.
- `skyShare` 1 would make a grey day brighter than a clear one; below about
  0.3 an overcast city goes darker than the eye expects.
- The real call this was checked with: a winter morning hour at 100 % cover,
  19.4 km visibility, 850 hPa wind 10.8 m/s from 243 degrees, 0.3 W/m² direct
  and 5.8 W/m² diffuse (share 0.95; at a 3 degree sun the clear share is
  0.66 and the sun keeps 0.15 + 0.85 x 0.15 = 27 % of its light); the next
  hour 92 % cover, 6.3 direct and 33.8 diffuse (share 0.84; at 10 degrees
  the clear share is 0.37 and the sun keeps 36 %).

## Invariants & assumptions

- Only the fields the hour carries are set; no default is invented here.
- `weatherLook` never imports the rig or the light dialog (they import
  this), so it holds its own copy of the visibility range.

## Examples

```ts
const look = weatherLook(hourAt(forecast, sceneMs)!);
atmosphere.setWeather(look);
```

## Tests

`weather-look.test.ts`: a clear hour, a broken deck, a closed deck, the
night, the visibility clamp (and its range equal to the dialog's), the wind
direction in the scene frame, the light threshold, missing fields left out.
