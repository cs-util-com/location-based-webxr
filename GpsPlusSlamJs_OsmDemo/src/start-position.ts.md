# `src/start-position.ts`

## Purpose

Chooses where to load city data for a link.

## Public API

- `parseStartPosition(search: string): LatLng` takes the first usable position
  from the coordinate pair, named site, camera target and `DEFAULT_START`.
  The camera target serves when the query names a place (`lat`, `lng` or
  `site` is present) that is not usable, and with the globe (`world`) also when
  it names none. Without the globe a bare address keeps `DEFAULT_START`: the
  app writes camera keys into it, and a reload must not move the city.
  If exactly one of `lat` and `lng` has a finite numeric value, it warns once
  and names the other key. Two blanks produce no warning.
- `DEFAULT_START`: Manhattan at the Central Park edge, taken from
  `PICKER_PLACES[0]`. Defined in `picker-places.ts` and re-exported here, so
  `url-state.ts` can measure a camera target against it without importing
  this module.

## Invariants & assumptions

- The start position and the camera's ground limit share `startPlace` in
  `url-state.ts` (which reads the place through module-internal helpers), so they agree
  on the city the link loads; this function only adds `console.warn`.
- The place parsing in `url-state.ts` rejects empty and whitespace-only values
  before conversion because `Number('')` and `Number(' ')` both yield zero.
  Both coordinates must be finite and in range to override a site.
- **`0` is a legitimate coordinate.** The check rejects EMPTY, never falsy.
- **It takes a `string`, not `window.location`.** That is what makes every
  rejection branch testable without a browser — see below.

## Examples

```ts
const start = parseStartPosition(window.location.search);
parseStartPosition("?lat=1&clat=2&clng=3&cdist=900"); // warns about lng, returns { lat: 2, lng: 3 }
```

## Tests

`start-position.test.ts` — the valid cases, both Null Island forms, the
half-empty pair, and the absent / non-numeric / out-of-range branches, with
their warnings caught by a spy (the one for `?lat=NaN&lng=7` names `lat`);
an unusable place (blank pair, half pair, unknown site) whose camera is
refused opens at `DEFAULT_START` without its angles, on both sides of
`MAX_DISTANCE_M`; and the outer ground limit, with its two places asserted on
either side of `OUTER_RING.extentM`.

**Why this module exists at all:** it began as a helper inside `main.ts`, which
is DOM wiring and has no unit tests, while the e2e suite only ever passes a
valid pair through `AT_FIXTURE`. Every guard was therefore unreachable by the
gate — the whole thing could have been deleted and everything stayed green.
The string input lets `start-position.test.ts` check missing and blank halves,
silent inputs and panned globe views. `url-state.test.ts` covers the camera fallback and site
precedence.
