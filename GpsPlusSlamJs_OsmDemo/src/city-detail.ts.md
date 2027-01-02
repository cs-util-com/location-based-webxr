# `city-detail.ts`

## Purpose

The choices of what the city shows beyond the map's plain areas and lines: the
ground of its towns, and the small things drawn near the camera only.

## Public API

- `CityDetail` - the choices of one page. `cityGround`:
  - `off`: the ground as the mapped land use paints it;
  - `town`: dense towns get a paved ground of their own (`denseTown` of the
    library's ground tint);
  - `pavement`: a pavement along their streets (`roads.pavements` of the city);
  - `both`, the default. The pavements add 130,000 to 250,000 triangles in a dense
    city; `town` is the choice for a device they slow down.
  - `near`: whatever is seen near by only; off with `details=off`.
  - `extras`: the names of the extras shown, from the library's one list
    (`chooseCityExtras`): `without=graves,...` leaves some out, `with=...` adds some that
    are off by default, `all` stands for every one. `graves=off` still works, as
    `without=graves`. On the page `cityDetail.extras.includes(name)` in `main.ts`.
  - `laneLines` (`lanelines=1`) and `parkTrees` (`parktrees=1`): trials, off without.
  - `grassTufts` (`grass=c`): low-poly tufts of grass and flowers near the camera, one of
    several ways that are compared; off without, and with `details=off`.
- `cityDetailAtBoot(search, warn?) -> CityDetail` - from the link.
  An unknown `cityground` or extra is ignored with one warning. `details=off` has no
  extra either, whatever else the link says.
- `cityDetailInAr(detail)`: nothing but the extras the list allows in AR.
- `DEFAULT_CITY_GROUND`, `NO_CITY_DETAIL` (all off: a request without).

## Invariants & assumptions

- Boot keys: read once, never written back, no control in the page. They are no
  state that changes, so they are not in the store.
- Sent with every build (`refresh-cycle.ts`, `main.ts`) and part of the build
  keys (`worker/city-builder.ts`).
- AR draws no ground, so it sends `cityDetailInAr`.

## Tests

`city-detail.test.ts`: the link's values, the defaults, the warnings, AR.
`worker/city-options.test.ts`: what each look asks of the library.
