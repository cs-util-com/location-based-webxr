# `city-extras.ts`

## Purpose

The one list of the extra details a city can show, and the choice a page makes from it.

## Public API

- `CITY_EXTRAS`: each extra by its name. `isUsual`: shown when the link says nothing.
  `isInAr`: also built in AR (absent: no).
- `CityExtraName`, `CityExtras`: a name, and a plain array of them in the order of the list.
- `chooseCityExtras({ with, without }, warn?) -> CityExtras`: the usual ones, plus those of
  `with`, less those of `without`. `all` counts first, then single names; a name in both is
  left out. Upper case and blanks do not matter. An unknown name is ignored with one warning
  for each key; nothing throws.
- `cityExtrasInAr(extras)`: those that are also built in AR.

## Adding an extra

One line in the list, and one where it is built, both in the order of the alphabet.

```ts
// city-extras.ts
"parked-cars": { isUsual: true },

// near-extras.ts, for what is seen near the camera only
"parked-cars": (to, features, options) => addParkedCars(to.models, features, options),
```

- **In the city itself** (walls, roofs, roads, ground): `options.extras?.includes(name)` in
  `city.ts`. No extra does so yet.
- **On the page** (a shader, a sky): `cityDetail.extras.includes(name)` in OsmDemo's
  `main.ts`.
- **Nothing else:** the link keys, the worker's messages, the build keys and AR follow from
  the list. Small models that stand in many places go into `to.models` and are drawn by what
  is there (`near-models.ts.md`), lines and single things into `to.out`
  (`near-details.ts.md`).

## Invariants & assumptions

- **Absent means none** in `buildCity` and `buildCityDetails`: a library that added an extra
  by itself would change every city of every app. The page asks for the usual ones.
- The order is the list's, never the link's: the array is part of the build keys.
- What is seen near the camera only is not built in AR, whatever `isInAr` says: it stands on
  the drawn ground.
- Names are lower case letters, digits and hyphens, and none is `all`.

## Tests

`city-extras.test.ts`: names and order, the usual ones, `with` and `without`, unknown names,
AR. `city-extras.property.test.ts`: one answer for any order of the names.
