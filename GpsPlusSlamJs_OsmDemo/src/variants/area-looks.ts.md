# `area-looks.ts` and `area-walls.ts`

**Purpose:** ways to show a game area, `areas=1` to `areas=17`: a table of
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

In the rest the single tiles stay readable:

11. the web, strong at the area's edge and fainter inside, in a glow
12. plates with a slanting edge, light towards the sun and dark away from it;
    at night all sides glow alike
13. each tile its own ring with a gap, its glow falling to the tile's middle
14. each tile as full as its own score is good
15. a faint web in which a few tiles light up slowly, near the camera only
16. the web near the camera, only the area's outline far away
17. real low plates with sides and a gap between them

**Public API:** `areaLookObject(look, area, colour, light?)` gives one
mesh with `userData.regionId`, so a click finds the area as before. RangeError
for a look that is not in the table. `light.sunDirection` is a live uniform (noon
when absent), `light.keepMoving` asks for the next frame. `areaShape(look)` (what
stands up from the ground) is a file of its own because the worker reads it and
must not load three.js.

**Invariants**

- A click between two plates (look 17) finds the area too: it is tried against
  `area.sheet`, the closed sheet of the shipped look, which is not drawn.
- One draw call per area, as the shipped look, and no texture.
- Unlit, in the colour of the area's score (`area-colours.ts`), which is not
  the flat map's.
- A line between tiles has a dark side at least a pixel wide, or it is lost on
  sand.
- No line is thinner than about a pixel, and a pattern fades before it
  flickers in the distance.
- Looks 8 and 15 ask for a frame every 100 ms, only while an area is on screen and
  within 160 m (look 8) or 200 m (look 15) of the camera.
- Lies 0.2 m higher than the shipped sheet, or the streets would cut its lines.

**Tests:** `area-looks.test.ts` for what is around the shaders; a shader itself is
judged in a picture.
