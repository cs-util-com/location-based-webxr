# globe-fair-clouds.ts

## Purpose

The clouds' start offset for a page about one place. The clock's own seed
(`cloudLonOffsetRad`, 0.375 degrees a second) turns the cloud map once in 16
minutes, so a link's minute picked its sky at random: a view over central
Europe had no cloud at 12:30 (map cover 0.02), some at 13:00 (0.24) and a
closed deck at 15:00 (0.69). This picks a part of the map with scattered
clouds instead.

## Public API

- `fairCloudOffsetRad({ lat, lng }, sceneMs)`: radians east in [0, 2 pi), for
  `createGlobeView`'s `cloudSeedRad`. One value through the place's solar day,
  another of the row's four on the next. RangeError for a latitude, longitude
  or instant that is not finite.
- `FAIR_CLOUD_LNGS`: 36 rows of 5 degrees of latitude from the south pole up,
  four longitudes of the map each.

## How the table was made

From `assets/equirect/clouds-1024.webp`: for each row and each second
longitude, the mean cover in the four quadrants around it (five pixels, about
200 km at the equator, at three latitudes of the row) and right over it. The
four with the least distance from 0.3 (quadrants) and 0.27 (overhead), with
gaps between the clouds (standard deviation from 0.12), at least 12 degrees
apart. Made for that picture: another cloud map needs another table.

## Invariants and assumptions

- The fixed map is no day's weather, so moving it says nothing false. With
  `liveClouds` the offset is 0 and this is not used.
- The seed is asked once, at the view's first frame. A page that moves to
  another place keeps the offset, and has that place's part of the map then.
- Near the poles (rows above 80 degrees) fair parts are rare; the cover there
  goes up to about 0.8.

## Example

```ts
createGlobeView({
  cloudSeedRad: (ms) => fairCloudOffsetRad(place, ms) /* ... */,
});
```

## Tests

`globe-fair-clouds.test.ts`: one sky from morning to evening, the change at the
place's midnight, a fair longitude over every place, the refusals.
`globe-view.test.ts`: the view starts its clouds at the seed.
