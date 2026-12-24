# `world-cloud-veil.ts`

## Purpose

How much of their cover the globe's clouds keep at a camera height (`?world`,
a trial). The way out from a city goes up through the cloud deck, and a cloud
over the looked-at place hid it until the camera was far above. While the
camera is close above the deck few clouds are left; they come back further out,
and the same on the way in. Pure numbers;
[`world-globe.ts`](./world-globe.ts.md) hands them to the globe's clouds
(`coverShare`).

## Public API

- `WORLD_CLOUD_VEIL`: the heights and the low share, each explained at its
  field.
- `cloudCoverShareAt(altitudeM)`: the share of the clouds' cover, 0.2 to 1, at
  a camera height over the sea. Any number is taken; NaN (an unknown height)
  gives 1.

## Invariants & assumptions

- **Heights, not distances.** The veil depends on whether the camera is above
  the deck: a flat view from 13 km away can still be under it. At a tilt of 50
  degrees the height is 0.77 of the distance to the place, so 6 and 20 km up
  are about 8 and 26 km away.
- **The deck is the globe's,** 2.8 to 3.2 km up, not the city's own at 1.8 to
  2.2 km. A test ties `baseM` to it.
- 1 up to the deck's underside, so the clouds seen from the ground do not
  change; falling to 3.6 km, 0.2 to 6 km, rising to 1 at 20 km. So the share
  is not monotone as a whole: it only falls below 6 km and only rises above.
  Both ways go by equal factors of the height and are eased. A place that
  itself lies above 2.8 km has the thin clouds around it.
- **One share for everything drawn from the deck:** the slab, the shell mixed
  with it, and the shell's ground shadow; with `cloudshadow` the city's own
  cloud shadows take it too, as a share of their strength. The high layer at
  9 km keeps its cover: its veil was 0.01 at most in the measured views.
- The share scales the map's cover, not the opacity: clouds get smaller and
  fewer, and those that are left stay whole clouds. It is a uniform, so no
  shader is built and no pass is added.
- **Why these numbers.** The veil is the drawn opacity over the middle of the
  picture at a tilt of 50 degrees, for the bundled cloud map over a cloudy place
  and for a closed sky (a cover of 1 everywhere) at three places. Without the
  law it is 0.6 to 0.9 and 0.9 to 1. The clouds drift, so one view gives another
  number a minute later; the order of the values below held at every place.
  - Low share, closed sky, 5 km from the place: 0.00 at 0.1, up to 0.01 at 0.2,
    up to 0.52 at 0.3, 0.84 at 0.4. 0.2 is the most that leaves the place
    readable. For the bundled map alone 0.4 would do.
  - Near end, closed sky, 9 km away: up to 0.81 at 4 km, 0.07 to 0.49 at 6
    where there is a veil at all, 0.12 at 8. 8 km wins if a closed sky must
    stay open out to 10 km away; the clouds then come back faster (0.067 of the
    share in a zoom step, not 0.051). Under the bundled map 6 km shows none.
  - Far end: at 12 km the clouds come back at 0.089 a step, at 30 km they are
    still thin (0.7) 20 km away. Between 15 and 30 km no value was clearly
    better.
  - The fall's end: at 3.2 km a broken sky shows no veil at all on the way up,
    at 3.6 km one faint puff (0.25), at 4 km three steps of it (0.65 at most).
    Under a closed sky the veil falls by at most 0.88, 0.73 and 0.52 in one step
    of the wheel. 3.6 km is the middle; 3.2 km wins if a closed sky does not
    matter.
- **On a real GPU** (tilts of 35, 50 and 70 degrees, a closed sky, five or six
  places, one step of the wheel at a time; the veil is the contrast the city
  loses):
  - With the clouds whole, the city stays gone (a veil of 0.93 and more) all
    the way from 3 to 6 km up, but for a gap that drifted over one of the places.
    With the law it is back at 3.6 km.
  - At a share of 0.2 a veil of 0 to 0.4 is left from 4 to 6 km up at most
    places, 0.8 at worst, as the clouds drift: more than the march on the CPU
    gives; the city is readable at most places, not at the worst. At 5 and
    6.8 km up a share of 0.1 left 0.26 at most, against 0.39 at 0.2.
  - The bundled map over a cloudy place: one veiled step, then clear.
- Known limit: under a closed sky the camera still passes three stops of the
  wheel in white, 2907, 3060 and 3221 m up (from 1000 m away at 50 degrees, over
  a place at the sea), while it goes through the deck, as in a real cloud. Both
  ends are quick. The city goes at the deck's underside, a veil of 0.35 to
  0.78 more in one step, which the law does not change. It comes back
  by the next stop, 3569 m, with 0.73 less in one step in one set of
  views and 0.74 less at most on the GPU on the way out (0.76 more on the way
  in): that reads as leaving the cloud, but it is a visible step.
  - The fall's end (`clearFromM`) does not cure it. On the GPU on the way out
    at 50 degrees, 4 km gives 0.54 in the mean and 0.90 at most, 3.6 km 0.47
    and 0.74, and 4 km adds a white stop; 3.2 km was not drawn on the GPU.
    Only a steep view (70 degrees) gains: 0.30 for 0.39.
  - The clouds' march on the CPU, along whole ways out over 1500 places, agrees:
    at 3.6 km a fall of more than half in 55 % of them, 0.98 at most, and 0.41
    at most in the mean over 100 places; at 3.2 and 4 km 45 and 55 %, 0.98 and
    0.94, and 0.38 and 0.31. Seen flatter (35 degrees) or steeper (70) it is 50
    and 49 %. Above 3.6 km no place changed by more than 0.40 in a step.
  - The trial doubles the wheel's step from 4 km away, inside the deck. Single
    steps up to above it would give 0.41 in the mean and 0.49 at most on the way
    out, 0.51 and 0.68 on the way in: gentler, not gone.

## Examples

```ts
cloudCoverShareAt(900); // 1, under the clouds
cloudCoverShareAt(5000); // 0.2, looking down through them
cloudCoverShareAt(11_000); // about 0.6, on the way back
cloudCoverShareAt(20_000); // 1
```

## Tests

- `world-cloud-veil.test.ts`: 1 up to the deck's underside, which is the
  globe's; the low share where the veil was; 1 from the far end on; an unknown
  height; the law's heights in order.
- `world-cloud-veil.property.test.ts`: at any height in its range, falling only
  below and rising only above, no jump, and at most 0.25 of change (0.06 above
  the deck) between two steps of the wheel, 0.47 (0.11) where the trial doubles
  the step, beyond 4 km from the place. And the drawn opacity under a closed
  sky, by the clouds' march on the CPU: less than half of change in a step from
  3.6 km on at any place, and through the deck a fall of at most 0.45 in the
  mean over 100 places.
- `world-globe.test.ts`: the globe's clouds get the share of the frame's own
  height at the air's step; the city's own cloud shadows take it times the
  hand-over's; and over high ground it goes by the height over the sea. `globe-view-clouds.test.ts` (the globe package): the slab and the
  shell take it alike.

No test data required.
