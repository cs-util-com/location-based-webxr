# `open-meteo.ts`

## Purpose

The Open-Meteo forecast behind the `weather=live` link: the request, the
parser of its answer and the pick of the scene's hour. Pure: no fetch, no
clock, no store (`live-weather.ts` fetches, caches and keeps the store).

## Public API

- The endpoint, `https://api.open-meteo.com/v1/forecast` (module-private).
- `OPEN_METEO_CREDIT` - the credit the service asks for, "Weather data by
  Open-Meteo.com", linked to `https://open-meteo.com/`, as an
  `AttributionEntry` for the map's Credits view.
- `WeatherPlace` `{lat, lng}`, degrees.
- `WeatherHour` - `{atMs, cloudCover?, visibilityM?, wind?, radiation?}`:
  `cloudCover` 0 to 1, `visibilityM` metres, `wind` `{speedMs, fromDeg}`
  (the bearing it blows from, 0 to 360), `radiation` `{directWm2,
diffuseWm2}`. A value the parser refused is absent.
- `Forecast` `{hours}` - the hours in the service's order.
- `roundedPlace(place)` - the place rounded to 0.1 degree (about 11 km).
- `forecastRequestUrl(place)` - the request for the rounded place:
  `hourly=cloud_cover,visibility,wind_speed_850hPa,wind_direction_850hPa,direct_radiation,diffuse_radiation`,
  `timezone=UTC`, `past_days=2`, `forecast_days=2`, `wind_speed_unit=ms`.
  The forecast's days count today, so the window runs from the start of the
  day before yesterday to the end of tomorrow (UTC): 24 to 48 h ahead,
  depending on the hour. Asking for 3 would reach a full two days ahead;
  2 keeps the answer small and covers a scene moved a day either way.
- `parseForecast(body)` - the hours of a parsed response body; a
  `TypeError` for a body without an hourly time line of hour stamps (an
  empty one and the service's error object `{"error": true, "reason": ...}` included).
- `forecastWindow(nowMs)` - the span one answer asked at `nowMs` covers:
  from the start of the UTC day before yesterday to the end of tomorrow.
  `live-weather.ts` asks nothing for a scene outside it.
- `hourAt(forecast, atMs)` - the hour nearest `atMs`, or undefined when the
  scene's time is outside the window: before the first stamp, or no stamp
  within half an hour and not in the hour after the last stamp (23:00
  tomorrow stands for the hour up to midnight, so 23:45 tomorrow still has
  its weather). Its radiation comes from the hour that covers `atMs` (the
  first stamp at or after it: the service's radiation is the mean of the
  hour before its stamp), and is left out when no stamp covers it. The same forecast and
  pair of stamps give the same object (a per-forecast memo), so the caller
  can tell "still this hour" by reference.

## Invariants & assumptions

- **The fields, checked against the service.** Open-Meteo's forecast docs
  and one real call (HTTP 200, 96 hours, no nulls) agree on the names and
  units: the cloud cover in % (instant), `visibility` in m (instant), the
  pressure-level wind as `wind_speed_850hPa` / `wind_direction_850hPa` in
  m/s with `wind_speed_unit=ms` and degrees, `direct_radiation` and
  `diffuse_radiation` in W/m², the time line as
  `YYYY-MM-DDTHH:MM` in UTC with `timezone=UTC`. The test fixture is
  trimmed from that response, the position changed.
- **The radiation is the mean of the PRECEDING hour** (the docs say so; the
  `_instant` variants exist). So the 09:00 hour's light is that of 08:00 to
  09:00, half an hour behind the cover. Accepted: the look only uses the
  ratio of the two, which changes slowly.
- **Nothing is trusted.** Each value is checked on its own: missing, not a
  finite number, or out of range (cover outside 0 to 100, a negative
  visibility, speed or radiation) leaves only that value out. A column whose
  length is not the time line's is ignored whole. The wind needs both its
  speed and its direction, the radiation both its parts. A direction outside
  0 to 360 is folded into it.
- **Only what is read is asked for**: not the cover by height (the sky has
  no knob for a cloud's height) nor the weather code (rain and snow are not
  drawn).
- **Privacy.** The request carries only the rounded place; there is no key
  (the free tier needs none).

## Examples

```ts
const url = forecastRequestUrl({ lat: 50.1234, lng: 8.6789 }); // lat 50.1, lng 8.7
const forecast = parseForecast(await (await fetch(url)).json());
const hour = hourAt(forecast, sceneInstantMs); // undefined outside the window
```

## Tests

`open-meteo.test.ts`: a good response (fixture from a real call), missing
fields, wrong types, values out of range, a column of the wrong length, the
service's error object, the rounding in the request, the hour pick inside
and outside the window, before the first stamp and in the last hour up to
the window's end, the
window's span, the credit's words and link. The fixture keeps two fields the
request no longer asks for, to show that unread fields are ignored.
