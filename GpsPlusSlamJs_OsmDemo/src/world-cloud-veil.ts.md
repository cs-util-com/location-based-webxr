# `world-cloud-veil.ts`

## Purpose

How much of their cover the globe's clouds keep at a camera height. The way out from a city goes up through the cloud deck, and a cloud
over the looked-at place hid it until the camera was far above. Inside the deck no cloud is left; while the
camera is close above it there are few, and they come back further out,
and the same on the way in. Pure numbers;
[`world-globe.ts`](./world-globe.ts.md) hands them to the globe's clouds
(`coverShare`).

## Public API

- `WORLD_CLOUD_VEIL`: the heights and the low share, each explained at its
  field.
- `cloudCoverShareAt(altitudeM)`: the share of the clouds' cover, 0 to 1, at
  a camera height over the sea. Any number is taken; NaN (an unknown height)
  gives 1.

## Invariants & assumptions

- **Heights, not distances.** The veil depends on whether the camera is above
  the deck: a flat view from 13 km away can still be under it. At a tilt of 50
  degrees the height is 0.77 of the distance to the place, so 6 and 20 km up
  are about 8 and 26 km away.
- **The deck is the globe's,** 2.8 to 3.2 km up, not the city's own at 1.8 to
  2.2 km. A test ties `baseM` and `topM` to it.
- 1 up to 2.6 km, so the clouds seen from the ground do not change; 0 inside
  the deck, 0.2 from 3.6 to 6 km, rising to 1 at 20 km. So the share only falls
  up to the deck and only rises from it. All ways go by equal factors of the
  height and are eased. A place that itself lies above 2.6 km has the thin
  clouds around it, or none.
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
  - `clearFromM`, measured while it was the end of a fall from the deck's
    underside: at 3.2 km a broken sky shows no veil at all on the way up,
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
- **No cloud inside the deck.** A cloud round the camera is one plain colour
  over the whole picture, and a camera that rests there keeps it. It is no rare
  height: a city 1650 m up opens with its camera 1250 m above it, 2900 m over
  the sea, and showed plain grey or, at dawn, plain red for as long as a cloud
  stood there. By the march on the CPU, at 2900 m and a tilt of 30 degrees, the
  place is hidden (a veil over 0.5) at 77 % of 150 places under a closed sky and
  at 42 % under a half closed one; at a share of 0.2 still at 20 and 8 %, at 0.05
  at 3 and 0 %. Tilts of 50 and 70 degrees and heights from 2900 to 3400 m give
  the same picture. So the share there is 0, not the low share.
  - The fall is short, from 2.6 km: a camera under the deck that looks down sees
    no cloud, so nobody sees it there. A flat view at the sky from 2.6 to 2.8 km
    does. A longer fall would take the clouds from the streets of cities that
    lie above 2 km.
  - On the way out the three stops of the wheel in white that a closed sky gave
    (2907, 3060 and 3221 m) are gone with it.
  - The few clouds come back from 3.2 to 3.6 km, within two or three steps of
    the wheel (0.12 of the share in one, 0.2 in a doubled one), under the camera.

## Examples

```ts
cloudCoverShareAt(900); // 1, under the clouds
cloudCoverShareAt(2900); // 0, inside their deck
cloudCoverShareAt(5000); // 0.2, looking down through them
cloudCoverShareAt(11_000); // about 0.6, on the way back
cloudCoverShareAt(20_000); // 1
```

## Tests

- `world-cloud-veil.test.ts`: 1 up to just under the deck, whose two
  sides are the globe's; 0 inside it; the low share where the veil was; 1 from the far end on; an unknown
  height; the law's heights in order.
- `world-cloud-veil.property.test.ts`: at any height in its range, falling only
  up to the deck and rising only from it, no jump, and and between two
  steps of the wheel at most 0.13 of change from the deck to 3.6 km and 0.06
  from there on (0.2 and 0.11 where the trial doubles the step, beyond 4 km from
  the place). And the drawn opacity under a closed
  sky, by the clouds' march on the CPU: less than half of change in a step from
  3.6 km on at any place, and under 0.05 at any place, tilt (20 to 85 degrees)
  and height up to the deck's top.
- `world-globe.test.ts`: the globe's clouds get the share of the frame's own
  height at the air's step; the city's own cloud shadows take it times the
  hand-over's; and over high ground it goes by the height over the sea. `globe-view-clouds.test.ts` (the globe package): the slab and the
  shell take it alike.

No test data required.
