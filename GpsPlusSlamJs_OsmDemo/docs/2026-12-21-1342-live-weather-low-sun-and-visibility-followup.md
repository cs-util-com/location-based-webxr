# Live weather: a grey low sun and the service's visibility: follow-up

**Status:** closed.

## A grey low sun kept its full sun

- The diffuse share came from the hour's radiation, which says nothing around
  sunrise and sunset and was missing after the last stamp. In both cases the
  low sun kept its full direct light under 100 % cover, so a grey dusk looked
  sunnier than the hour before it.
- Closed: the share now comes from the cover, at every height of the sun
  (`src/weather-look.ts.md`, "The sun under cloud"). `weather-look.test.ts`
  holds a closed deck at 1, 3, 10, 30 and 60 degrees. The threshold on the
  radiation and the clear share by the sun's height are gone with the
  radiation.

## Does the service cap the visibility?

- The worry: the forecast might cap its visibility near 24 km, which would
  make a clear day hazier than the default sky. Four places checked with the
  service used then showed no such cap.
- Closed: that service is no longer asked. MET Norway gives no visibility, so
  the default haze stays; Bright Sky's sample answers go up to 40 km.
