# `mesh/enu.ts`

## Purpose

WGS84 degrees to local East-North-Up metres, anchored at one origin.

## Public API

- `enuFrameAt(origin): EnuFrame` — `toEnu`, `toLatLng`, `origin`
- `NOMINAL_METRES_PER_DEG_LAT` (39,940,652.7422 / 360, about 110,946.26) and
  `NOMINAL_METRES_PER_DEG_LNG_EQUATOR` (40,075,016.6856 / 360, about
  111,319.49): fixed lengths for grids and tile searches only (the tree grid, a
  map tile's pixel), up to 0.7 % off. They are not the frame's ruler, and they
  never change: another value would move every invented tree.
- `nominalFrameAt(origin): EnuFrame` - a frame with those fixed lengths, for
  laying out invented orchards and tree rows only (not in the barrel).
- `ringToEnu(ring, frame): EnuPoint[]`
- `inShortPieces(line, frame): LatLng[]` - `line` with points added so that no
  piece is longer than `BRIDGE_PIECE_M` (12 m): what lies on a bridge follows a
  deck that bends between its own points.
- `signedArea2(ring): number` — **positive means counter-clockwise**
- `isCounterClockwise(ring): boolean`

## Invariants & assumptions

- **All mesh geometry is built in metres, never in degrees.** A degree of
  longitude is ~111 km at the equator and ~71 km at 50.8° N — a ~36 % anisotropy
  that shears buildings. Web Mercator does not fix it: its scale factor there is
  ~1.58, so unprojected Mercator metres are 58 % too long. Both errors are
  smooth and plausible, which is what makes them expensive to find.
- **The frame is anchored, not free.** The longitude scale depends on latitude,
  so recomputing `cos(lat)` per point would make two points at different
  latitudes use different scales and silently curve straight walls.
- **`signedArea2` is the plain shoelace sum.** The trapezoid variant computes the
  same magnitude with the OPPOSITE sign, and mixing the two makes a triangulator
  clip reflex vertices. Not hypothetical: it shipped in the first draft of
  `triangulate.ts` and turned a 300 m² result into 750 m². The differential test
  against `earcut` is what found it — convex shapes hid it completely.
- **One ruler with the AR core.** `gps-plus-slam-js`'s
  `calcRelativeCoordsInMeters` places the phone in AR while this frame places
  the city; they must agree, or every building stands off the phone by the
  difference. Both use the ellipsoid's metres per degree at the origin, this
  frame through `metresPerDegreeAt` (`spatial/metres-per-degree.ts`). OsmDemo's
  `one-ruler.test.ts` compares the two conversions themselves. The frame is
  therefore true to the earth at its origin, and the globe places a city built
  in it without a correction.
- Accuracy is ~0.05 % over a 3 km scene, far below OSM's own footprint error.
- The origin should be near the content, or float32 vertex buffers lose
  precision where it matters.

## Examples

```ts
const frame = enuFrameAt(userPosition);
const ring = ringToEnu(feature.geometry, frame);
```

## Tests

`buildings.test.ts` — the metre conversion and its latitude scaling, the round
trip, and a square footprint staying square in metres where it differs by ~36 %
in degrees. `one-ruler.test.ts` (OsmDemo) — the frame and the library's
conversion give the same metres.
