# `live-weather.ts`

## Purpose

The live weather's state in the OsmDemo store and the controller that keeps
it on the scene's place and hour: asks the Open-Meteo forecast
(`open-meteo.ts`) once per rounded place, picks the hour and dispatches it.
The view reads it through `selectWeatherLook`; `main.ts` wires it only for
`weather=live`.

## Public API

- `LIVE_WEATHER_TIMEOUT_MS` - 5000: a request given up after it.
- The status: `idle | loading | ready | failed`.
- `LiveWeatherState` - `{status, hour}`; `hour` is the picked `WeatherHour`,
  or null (none yet, or the scene's time outside the forecast's window).
- Actions `weatherLoading()`, `weatherReady(hour | null)`,
  `weatherFailed()`; `liveWeatherReducer` (mounted at `weather` in
  `osm-store.ts`; a payload that is not an hour or null is ignored).
- `selectLiveWeather(state)`; `selectWeatherLook(state)` - the
  `WeatherLook` of a ready hour, else null; memoised on the weather state,
  so a subscriber can compare by reference.
- `WeatherFetch` - `(url, {signal}) => Promise<{ok, status, json()}>`, the
  network boundary (the page passes `fetch`, tests a mock).
- `followLiveWeather(store, {enabled, fetch, warn?})` - returns an
  unsubscribe.

## Invariants & assumptions

- **Off, nothing at all**: `enabled: false` returns at once, so no request
  can leave the page without the link's switch.
- **Privacy**: the place is rounded to 0.1 degree before the request, and
  each rounded place is asked ONCE per page load (an in-memory cache, never
  stored). Moving the scene's hour picks from the cached answer.
- **The page never waits**: the request runs beside everything else; until
  it answers the status is `loading` and the sky is today's.
- **A failed or slow request** (an HTTP error, a body the parser refuses, or
  no answer in 5 s) marks that place failed for the session, leaves today's
  sky, and logs ONE console warning per session, however many places fail.
- **A late answer for a place the scene has left** is cached but does not
  reach the store; the controller re-reads the current place.
- **Dispatches only on change**: a new hour object, a new status. `hourAt`
  gives the same object for the same forecast and pair of stamps, so a
  timelapse that moves the sun every frame dispatches only when the picked
  hour (or the hour its radiation comes from) changes.
- Outside the forecast's window (before the day before yesterday or after the end of tomorrow, in UTC) the
  status is `ready` with `hour` null: today's fixed sky, since a borrowed
  hour from another day would be a made-up sky. A place not yet asked is not
  asked while the scene's time is outside the window (`forecastWindow` on the
  `now` clock, `Date.now` by default): the answer would hold no hour for it,
  so the position would leave for nothing.

## Examples

```ts
if (liveWeatherAtBoot(location.search)) {
  followLiveWeather(store, { enabled: true, fetch: (u, i) => fetch(u, i) });
  let look = selectWeatherLook(store.getState());
  store.subscribe(() => {
    const next = selectWeatherLook(store.getState());
    if (next === look) return; // only a new look resyncs the sky
    look = next;
    view.setWeather(look);
  });
}
```

## Tests

`live-weather.test.ts`: the reducer's states and its refusal of a bad
payload, the selector, no request without the switch (the fetch mocked at
the boundary only), the rounded request and the hour pick, one request per
rounded place, no dispatch for sun steps inside one hour, the window's edge,
no request for a scene outside the window, a failure warned once and not asked
again, a refused body, the timeout, a stale answer dropped.
