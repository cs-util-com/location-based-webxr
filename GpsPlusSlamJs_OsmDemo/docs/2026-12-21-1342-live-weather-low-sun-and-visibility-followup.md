# Live weather: a grey low sun and the service's visibility: follow-up

**Status:** open.

## A grey low sun keeps its full sun

- `weatherLook` reads the diffuse share only when the hour's light (direct
  plus diffuse) is at least `minLightWm2` (5 W/m²), and `hourAt` leaves the
  radiation out when no stamp covers the scene's time (after the last stamp).
- In both cases `directSunShare` is 1: under 100 % cover the low sun keeps
  its full direct light and the cloud shadows keep their full strength, so a
  grey dusk or dawn looks sunnier than the hour before it.
- What to do: when the diffuse share is missing, let the cover stand in for
  it (for example a share that rises from the clear one at 0 % cover to 1 at
  100 %), with a test for a closed deck at 3 degrees and below 5 W/m², and
  one for an hour after the last stamp.

## Does the service cap the visibility?

- The worry: the best-match model might cap `visibility` near 24 km in some
  regions, which would make a clear day with `weather=live` hazier than the
  default sky.
- Checked on 2026-12-21 with one call per place (rounded big-city centres,
  `past_days=2`, `forecast_days=2`, 96 hours each):
  - Madrid (40.4, -3.7): up to 53.1 km, 9 hours at 20 % cover or less, the
    clearest at 53.1 km.
  - Denver (39.7, -105.0): up to 90.0 km, 22 clear hours.
  - Sydney (-33.9, 151.2): up to 38.2 km, 70 clear hours, the top values
    37.8 to 38.2 km.
  - The demo's check place (rounded 47.0, 7.8): up to 50.0 km, no clear
    hour in the window.
- No cap near 24 km in these four. Sydney's clear hours stay under 40 km,
  so a clear day there comes out somewhat hazier than the default sky.
- What to do: look again only if a place shows the same value hour after
  hour under a clear sky; then compare another model by its `models=` key.
