# `weather-look.ts`

## Purpose

One hour of weather (`WeatherHour` of `gps-plus-slam-app-framework/weather`)
as the city's sky takes it: the cover, the haze's visibility, the clouds'
drift and how much of the sun's light comes from the sky. Pure.
`AtmosphereRig.setWeather` applies it and keeps today's value for every field
the look leaves out.

## Public API

- `WEATHER_LIGHT` - the mapping's knobs (below, with why each is what it is).
- `WeatherLook` - `{cloudCover?, visibilityKm?, wind?, diffuseShare?,
sunshineShare?}`; a field the hour lacked is absent.
- `weatherLook(hour)` - the look of one hour.
- `directSunShare(look, sunElevationRad)` - how much of the direct sun the
  weather leaves, 0 to 1; 1 for a null look.

None throws.

## The mapping, and why each value is what it is

- **Cover = the hour's total cover.** The sky's `cloudCover` knob is already
  the share of the sky clouded, so it goes in unchanged. The cover by height
  is not used here: the sky has one cloud layer and no knob for its height.
- **Visibility, clamped to 9 to 60 km** (`WEATHER_LIGHT.visibilityKm`), the
  light dialog's own range (`LIGHT_SETTING_RANGES.hazeVisibilityKm`; a test
  holds the two equal, without an import that would make a cycle). The
  haze and the sky's tables are measured and tuned inside that range. A real
  hour of 19.4 km becomes 19 km: the value goes on the dialog's 1 km step,
  as the dialog's own looks do, because a new visibility rebuilds every sky
  table (31 ms against 17 on the measured phone), and a timelapse through
  hours of slightly different air should rebuild them only when the step
  moves. Below 9 km is fog, which this look does not draw; above 60 km the
  city at the 2.4 km far plane keeps nearly all its light, so a clear 70 km
  day and 60 km look the same. MET Norway gives no visibility: the haze then
  stays today's.
- **Wind: the ground wind's direction, the usual speed** (`driftKmPerS`
  0.01, held equal to the rig's by a test). The wind at the ground is slower
  than the one the clouds ride on, and no service gives that one. Below
  1 m/s (`minWindMs`) the direction says nothing and the usual drift stays.
  The direction is the bearing the wind comes from; the cloud offset moves
  toward it, so the clouds move with the wind (scene x east, z south:
  `along = (sin, -cos)` of the bearing).

### The sun under cloud

No service gives the direct and the diffuse light, so the cover stands in:

- **The hiding cover** `c`: where the layers are known,
  `1 - (1 - low)(1 - mid)(1 - high / 3)`, the layers as if they overlapped at
  random, high cloud by a third (`highCloudWeight`, an estimate) because thin
  high cloud lets the sun through. Without layers the total cover.
- **The curve**: `diffuseShare = 0.2 + 0.8 c²`. A clear sky has a clear sky's
  share (`clearDiffuseShare`), which leaves the sun whole; a closed one has
  share 1. The square is the shape measured for the diffuse share against
  the cover (Kasten and Czeplak, Solar Energy 24, 1980: 0.3 + 0.7 c²): few
  clouds mostly stand beside the sun, and an observer counts their sides
  too. The start is 0.2 rather than 0.3, which only moves the share itself:
  the sun kept is `1 - c²` with either.
- **`directSunShare`** is then 1 at the clear share, 0 when all the light is
  diffuse, linear between: `1 - c²`, so 94 % at a cover of 0.25, 75 % at
  0.5, 19 % at 0.9 and none at 1. The sun's height does not enter: a closed
  deck takes a sun at 3 degrees as it takes one at 30, and a clear evening
  keeps its sun. 1 with the sun at or below the horizon (the night keeps
  its own floor light).
- **The hour's sunshine decides instead** where it is known and the sun
  stands at 10 degrees or higher (`sunshineFromRad`): it says whether the
  clouds stood before the sun. Lower, a sunshine instrument can read 0 under
  a clear sky, because it has a threshold, so the cover decides.

The rig then:

- keeps `sunFloor` (0.15) of the sun light plus the rest times that share,
  so a closed deck still lets the faces toward the sun read a little
  brighter and the city's shadows do not vanish whole;
- returns `skyShare` (0.5) of the sun light it took as an even ambient sky
  light, about the mean cosine a lit face sees, so a grey day is about as
  bright overall, only flat;
- multiplies the cloud shadows' strength by the share, so they fade out
  under a closed deck and stay under broken cloud with sun between.

### Which value would change the verdict

- **The curve's power**: 1 (linear) leaves half the sun at half cover, 3
  leaves 88 %. All agree at 0 and 1.
- `highCloudWeight` 1 would make a sky of thin high cloud as grey as rain
  cloud; 0 would leave it the full sun. At 1/3 it keeps 89 %.
- `sunshineFromRad`: at 5 degrees a clear evening could go grey for up to
  half an hour; at 20 a winter day would never use the sunshine.
- `sunFloor` 0 would make a closed deck shadowless and every face equal;
  0.3 or more would make an overcast noon look sunny.
- `skyShare` 1 would make a grey day brighter than a clear one; below about
  0.3 an overcast city goes darker than the eye expects.

## Invariants & assumptions

- Only the fields the hour carries are set; no default is invented here.
- The hour's values are in range (the weather source checks each).
- This module never imports the rig or the light dialog (they import it), so
  it holds its own copy of the visibility range and of the usual drift.

## Examples

```ts
atmosphere.setWeather(weatherLook(source.at(place, sceneMs)!));
```

## Tests

`weather-look.test.ts`: a clear hour, a closed deck (sun heights 1 to 60
degrees), the curve, the layers, the sunshine against the cover, the night,
the visibility clamp and step, the wind's direction and usual speed, still
air, missing fields left out.
