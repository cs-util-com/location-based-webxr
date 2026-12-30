# `weather-memory.ts`

## Purpose

What the weather block keeps on the device: the last answer of up to 50 rounded places, and this device's order of the services.

## Public API

- `createWeatherMemory(store | null, services, random)` gives `WeatherMemory`:
  - `order()`: the services in this device's order, drawn once and stored;
  - `read(place, nowMs)`: the stored answer, checked, counted as used now;
  - `write(place, answer)`.
- `MAX_PLACES` 50, `STORAGE_TIMEOUT_MS` 2000.

## Invariants & assumptions

- **Nothing rejects.** Without a store, or with one that fails, everything works from the page's own memory.
- Keys: `order`, `recent` (the places, last used first), `place:<lat>,<lng>`. Changes run one after the other. A place missing from `recent` counts as the longest unused, so a lost list still bounds the store.
- A record of another format, service or shape is ignored; the next answer replaces it.
- A stored order that is not exactly the known services is drawn anew. When the store cannot be read, or says nothing for 2 s, the order is drawn for this page only and not written, since the store may hold one.
- Two tabs may each write `recent`; the loser's place then only looks longer unused than it is.

## Example

```ts
const memory = createWeatherMemory(null, ['met-norway'], Math.random);
await memory.order(); // ['met-norway']
```

## Tests

`weather-source.test.ts` ("the order of the services", "storing").
