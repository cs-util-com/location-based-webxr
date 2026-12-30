# `light-trials.ts`

**Purpose:** trials of light, surfaces, seasons and night behind
`?try=<name>[:<strength>],...`. A prototype to compare pictures with: no tests,
and nothing is patched, drawn or allocated without the key.

- `corners`: less sky light in lanes, at the foot of walls and under eaves.
- `bounce`: the sunlit ground throws light up at walls.
- `worn`: stains on plaster, courses of brick, rows of roof tiles, sheets on
  flat roofs, mended asphalt. Invented, seeded by the place.
- `glass`: windows mirror the sky and the houses across. Needs `windows=glass`.
- `season`: leaf trees turn, stand bare and flower by date and latitude.
- `snow`: over the snow line of the climate for the date; `snow:2` lays it in a
  town, as a weather report would.
- `wet`: rain, wet streets, puddles that mirror houses and lamps. Only for
  comparing: a page may draw it only when a weather report says rain.
- `lamps`: pools of light under street lamps, also on walls. Needs `streetlight=1`.
- `flood`: houses of worship, castles and palaces lit from below. Needs `windows=`.
- `leaves`: leaves in clumps, darker below, lit through against the sun.
- `moon`: the moon in its place and phase, with its light.

**Public API:** `lightTrialsAtBoot(search)` (undefined without the key, unknown
names are dropped), `LightTrials` with `set`, `follow` once before each frame,
`matchGlobe`, `onTile` and `dispose`.

**Files:** `light-trials-plan.ts` (two pictures of 1024 x 1024 of the town from
above, redrawn when the city changes or the view moved 160 m), `light-trials-glsl.ts`
(the shader text), `light-trials-sky.ts` (moon and rain), `light-trials-year.ts`
(season, snow line, moon; pure).

**Limits:** two more textures in every lit program; not counted against the 16 a
phone may have. Half a kilometre around the view has the plan, beyond it
`corners`, `bounce` and `lamps` do nothing. Not in AR.
