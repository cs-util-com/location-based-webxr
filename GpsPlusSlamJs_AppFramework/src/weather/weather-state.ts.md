# `weather-state.ts`

## Purpose

One word for an hour of weather.

## Public API

- `weatherState(hour)`: `'dry' | 'drizzle' | 'rain' | 'snow' | 'fog' | 'unknown'`; never throws.
- `WEATHER_STATE_LIMITS`: wet from 0.1 mm/h, rain from 0.5, fog under 1000 m of visibility or from a fog share of 0.5.

## Invariants & assumptions

- **Cover alone never becomes rain.** Of the hours with at least 90 % cover, 43 to 71 % were dry, depending on the service (288 place-hours of one evening).
- Snow when it is at least 0.1 mm/h and at least the rain. Falling water wins over fog, because one word must be chosen; the numbers stay readable.
- Without a known amount the word is `fog` or `unknown`, never `dry`.
- The services disagree on wet or dry in about 10 % of the hours at 0.1 mm/h and 8 % at 0.2: a higher limit would call fewer hours wet, not settle the matter.

## Example

```ts
weatherState({ rainMmPerH: 0.3, snowMmPerH: 0 }); // 'drizzle'
```

## Tests

`weather-state.test.ts`: both sides of every limit, and any cover without an amount.
