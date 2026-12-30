# `weather-answer.ts`

## Purpose

What one answer says about an instant, which of its values are too old to be believed, and the check of an answer read back from storage.

## Public API

- `hourAt(answer, atMs)`: the nearest hour, its rain, snow and sunshine taken from the hour that covers the instant (the first stamp at or after it). An hour without a cloud cover takes cover and layers from the nearest hour that has one, up to 3 hours away; `hoursBetween` does not. Undefined outside the answer.
- `hoursBetween(answer, fromMs, toMs)`: the hours with a stamp in the span, both ends included, each with its own amounts.
- `knowsRain(hours)`; `checkedExpiry(expiresAtMs, fetchedAtMs)`; `checkedAnswer(raw, services, nowMs)`: undefined for anything that is no answer. None throws.

## Invariants & assumptions

- **Rain, snow, fog share and visibility are left out of hours more than 24 hours after the request.** Measured on 14,640 place-hours of archived forecasts: of the hours forecast as wet, 58 % were wet one day later, 47 % after three days, 26 % after seven. Fog and visibility were not measured and follow the rain. Clouds stay: even a 7-day-old cover was nearer than a fixed one. At 48 hours instead of 24, about every second "rain" would be wrong.
- Hours before the request never lose anything.
- The nearest hour may be 3 hours away between two stamps (a long forecast steps by 6), half an hour before the first stamp, and an hour after the last.
- The same answer and pair of stamps give the same object.
- An `Expires` more than a day ahead is cut to a day, so a wrong header cannot silence a place. An answer from the future (a clock set back) is refused, since it would never grow old.

## Example

```ts
hourAt(answer, Date.now())?.cloudCover;
```

## Tests

`weather-source.test.ts` (through the source), `weather-services.property.test.ts` (any stored JSON).
