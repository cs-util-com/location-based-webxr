# `live-weather.ts`

## Purpose

The live weather's state in the OsmDemo store and the controller that keeps
it on the scene's place and hour. The weather itself comes from the
framework's weather source (`gps-plus-slam-app-framework/weather`, its
sidecars say who is asked, how often and what is kept). The view reads the
look through `selectWeatherLook`; `main.ts` wires it only for `weather=live`.

## Public API

- The status: `idle | loading | ready | failed`.
- `LiveWeatherState` - `{status, hour}`; `hour` is the scene's `WeatherHour`,
  or null (none yet, or none known for the scene's time).
- Actions `weatherLoading()`, `weatherReady(hour | null)`,
  `weatherFailed()`; `liveWeatherReducer` (mounted at `weather` in
  `osm-store.ts`; a payload that is not an hour or null is ignored).
- `selectLiveWeather(state)`; `selectWeatherLook(state)` - the
  `WeatherLook` of a ready hour, else null; memoised on the weather state,
  so a subscriber can compare by reference.
- `weatherCreditEntries(credit)` - the rows for the map's Credits view: the
  service's credit and the licence, each with its link; none without one.
- `followLiveWeather(store, {enabled, source, showCredit, now?})` - returns an
  unsubscribe. No error modes: the source never throws.

## Invariants & assumptions

- **Off, nothing at all**: `enabled: false` never touches the source, and
  `main.ts` does not even create one, so without the link's switch no
  request leaves the page and nothing is stored.
- **The page never waits**: until the first answer the status is `loading`
  and the sky is today's. When every service fails it is `failed`, the sky
  stays today's, and the source asks again after 10 minutes.
- **`load` runs on every store change**, not only on a sun step: that is what
  refreshes the weather of a scene that stands still. The source answers a
  call with nothing to do from memory.
- **Dispatches only on change**: a new hour object or a new status. The
  source gives the same object for the same hour, so a timelapse that moves
  the sun every frame dispatches only when the picked hour changes.
- **An answer for a place the scene has left** stays with the source and
  does not reach the store.
- **An hour of the last 12 hours, or of the viewer's today, that is not
  known shows the weather of now.** The page opens in the afternoon's sun; in the evening that hour is
  past, and outside part of Europe no service has past hours, so the plain
  link would show no weather. It is real weather of that place, of a later
  hour. The viewer's today counts as a whole because the page opens on their
  date in the place's sun: in Tokyo, seen from Europe in the evening, that is
  more than 12 hours ago. Now is asked for even when a stored answer knows the past hour, or an
  earlier evening's forecast would never be renewed.
- **No hour known** (a scene weeks away, or yesterday where only the service
  without past hours reaches): `ready` with `hour` null, today's fixed sky,
  since a borrowed hour would be a made-up sky.
- **The credit follows the answer in use**: `showCredit` is called when
  another service's answer, or none, is in use, not on every change.

## Examples

```ts
followLiveWeather(store, {
  enabled: true,
  source: createWeatherSource({ fetch, store: null, random: Math.random }),
  showCredit: (credit) =>
    mapView.setWeatherAttribution(weatherCreditEntries(credit)),
});
```

## Tests

`live-weather.test.ts`, on the real store and the real source with only the
network replaced: the reducer's states and its refusal of a bad payload, the
selector, no request without the switch, the hour pick, no dispatch for sun
steps inside one hour, the weather of now for an unknown hour of today, a scene outside the window, the failure and the
10-minute wait, an answer for a place left behind, the credit, the
unsubscribe.
