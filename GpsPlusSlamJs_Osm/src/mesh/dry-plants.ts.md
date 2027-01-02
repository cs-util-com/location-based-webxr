# `dry-plants.ts`

**Purpose:** bushes, dry grass, stones, agaves and cacti on the open ground of
dry country, where a damp one has lawn. By climate (`region/climate.ts`), never
by city.

## Public API

- `addDryPlants(models, features, { frame, box, groundHeightM? })`: puts the
  plants into a `NearModelBuilder`. Nothing at all in damp country.
- `dryPlantsOf(features, options) -> DryPlant[]`: the kind, place and number of
  each, without a height.
- `dryCountryAt(at) -> { density, mix }`: how thickly anything grows at a place
  and how often each kind.

No error modes: a height that is not a number reads as 0.

## Rules

- **How dry:** nothing below a dryness of 0.28, full from 0.6 on, even between.
- **Which plants:** cacti in the Americas only (`buildingRegionSharesAt`), the
  tall ones and the barrels only where winters are mild (they thin out from 35.5
  to 38.5 degrees of latitude). A few prickly pears and agaves round the
  Mediterranean. Elsewhere bushes, grass and stones. The great deserts of the old
  world are barer and stonier.
- **Where:** on what the city paints as open ground, scrub, meadow, sand and, far
  thinner, among houses. Asked of the paint itself (`buildGroundTint`), so that
  none stands on what looks paved. Parks, mapped lawns, golf courses, fields and
  woods get none.
- **Clear of** houses (1.8 m), roads (3.5 m beyond the edge), rails, streams,
  runways and barriers, on a raster of 1.5 m.
- **In thickets** with bare ground between, and grass and stones at the foot of
  the larger plants.

## Invariants & assumptions

- The same from every frame, box and visit: places come from a grid over the
  whole Earth, 8 m a square, and all about a plant from its square.
- At most 800 m east, west, north and south of the middle of the box.
- Climate and region are asked once for each hundredth of a degree.
- In the same place at the border of two climates both kinds of country mix: the
  density and the shares are smooth, the pick is each plant's own.
- A mapped tree or bench is not looked at: a tuft can stand at its foot.

## Cost

A dense city (Manhattan, Shinjuku) set into a desert: about 40,000 copies in
1.5 MB and about 0.1 s in the worker. In damp country under a millisecond. Drawn:
two draws, at most 1,000 plants of up to 64 and 600 tufts and stones of up to 32
triangles, about 55,000 together.

## Tests

`dry-plants.test.ts`: dry and damp places, cacti by continent and winter, watered
and paved ground, clearance (property), the reach, the same from two frames,
thickets, and the models.
