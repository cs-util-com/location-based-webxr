# `weather-source.ts`

## Purpose

The weather block's one entry for an app: the weather of a place and an hour from whichever service answers, kept on the device.

## Public API

- `createWeatherSource({fetch, store, random, now?, warn?})` gives `WeatherSource`:
  - `load(place, atMs)`: starts the work and returns; a time asked for while a request for the place is on its way is looked at after it (the last one, when there are several); never throws; ignores a value that is no place or time. Cheap when there is nothing to do, so it may be called on every change;
  - `at(place, atMs)`, `range(place, fromMs, toMs)`, `credit(place)`, `status(place)`: from memory, synchronous, never a request;
  - `subscribe(listener)`: called after a stored or new answer and after a failure; returns the unsubscribe.
- `status`: `idle`, `loading` (no answer yet), `ready` (an answer is here, also while a newer one is on its way), `failed`.
- `SERVICE_TIMEOUT_MS` 5000, `REFRESH_AFTER_MS` 3 hours, `RETRY_AFTER_MS` 10 minutes.

## Invariants & assumptions

- **The stored answer first.** It is announced before any request goes out; the storage may hold a request up for 2 s at most, and an answer it gives later still counts unless a service was faster.
- **The place is rounded to 0.1 degree** before anything else sees it.
- **Who is asked:** the services that cover the place and the time, in the device's order, each for 5 s, its body included. A refusal, a useless body and an answer without a single rain amount all move on to the next. No one is asked for a time outside every service's window.
- **When again:** after 3 hours AND past `Expires`; the header may be hidden from a page of another origin and is then ignored. While an answer is fresh, only another service is asked, and only for a time the answer's own service could not cover (yesterday, for a forecast that starts now).
- **When a service fails** for a place, it is not asked for it again for 10 minutes; the others still are. When all that were asked fail, the old answer stays, and one warning per source is logged.
- **Two open pages:** before any request the storage is read again, so an answer another page fetched is used. Only two pages asking at the same moment both ask.
- A refresh replaces the whole answer, so hours before a new forecast's start leave the memory.
- An order drawn per device means two devices side by side can see different skies.
- The places asked for in one page visit stay in memory; only the storage is bounded.

## Example

```ts
const weather = createWeatherSource({
  fetch: (url, init) => fetch(url, init),
  store: indexedDbKeyValueStore(globalThis.indexedDB, 'weather', 'answers'),
  random: Math.random,
});
weather.subscribe(() => show(weather.at(place, Date.now())));
weather.load(place, Date.now());
```

## Tests

`weather-source.test.ts`: the request, the pick, sharing, windows, a second time while busy, order, timeout, fallback, the rest of each service, another page's answer, refresh, offline use, a request that never settles, records, the bound, missing, failing and silent storage.
