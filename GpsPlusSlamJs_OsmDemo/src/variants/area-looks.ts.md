# `area-looks.ts` and `area-walls.ts`

**Purpose:** ten ways to show a game area, `areas=1` to `areas=10`: a table of
shader lines over the tiles of `area-tiles.ts`.

1. the edge of the whole area
2. the edges of the tiles, a web of hexagons
3. the edge, the tiles faint inside
4. the edge and a dot per tile
5. the edge and slanting stripes
6. a glow from the edge inward
7. a low wall of light along the edge
8. the edge and a slow wave inward, near the camera only
9. a thin wash and the edge
10. tiles that shrink from the edge inward

**Public API:** `areaLookObject(look, area, colour, keepMoving?)` gives one
mesh with `userData.regionId`, so a click finds the area as before. RangeError
for a look that is not in the table. `areaWallM(look)` is a file of its own
because the worker reads it and must not load three.js.

**Invariants**

- One draw call per area, as the shipped look, and no texture.
- Unlit, in the hue of the area's score at full strength: the same hue as on
  the 2D map, but not its brightness.
- No line is thinner than about a pixel, and a pattern fades before it
  flickers in the distance.
- Look 8 asks for a frame every 100 ms, only while an area is on screen and
  within 160 m of the camera.
- Lies 0.2 m higher than the shipped sheet, or the streets would cut its lines.

**Tests:** none of its own: a shader is judged in a picture.
