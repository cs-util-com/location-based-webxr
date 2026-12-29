# Lessons learned: gps-plus-slam-globe

- **An untextured generated globe still needs an overlay.** 3d-tiles-renderer
  0.5.3's `GeneratedSurfacePlugin` takes its tiling scheme from an overlay;
  with `applyOverlayTexture: false` it fetches no image, so the ellipsoid is
  drawn with no network at all (measured: every request to 127.0.0.1).
- **An overlay's projection is resolved only when it initialises.** Before
  that, `overlay.projection.scheme` reads `"none"`, so a test pins the
  options the module passes, not the overlay's own field.
- **The plugin has no `name`,** so `getPluginByName` cannot find it; the
  renderer's `plugins` list does.
- **A dark limb looks like a misshapen globe.** The night side merges with a
  black background; a reference sphere showed the geometry was round.
- **A black view is the night side before it is a hole.** With the sun fixed
  over the Atlantic, views towards 150-180°E are black. The first centring
  failure at (0, 179.9) looked like a missing surface; a pixel grid across
  several longitudes showed the terminator instead.
- **A ray crossing a tile edge of constant latitude exactly can miss the
  tiles.** Observed: every centre ray on the equator found no tile, and at
  a tile corner the far side of the Earth ((45, 0) read back as
  (-45, 180)); edges of constant longitude were hit, and 0.01° off an edge
  always hit. Whether the tiles' shared vertices differ or three's triangle
  test is simply not watertight is NOT established, so this says nothing
  about visible cracks. The lab aims its centre ray 1e-5 of the half-frame
  off both axes (about 50 m, 0.0008°) and treats a far-side hit as none.
- **A failed tile stays failed in three places.** 3d-tiles-renderer 0.5.3
  never asks again for a tile whose load failed. `resetFailedTiles()` throws
  on children not processed yet and leaves the tiles in the LRU cache, which
  then refuses them; the terrain plugin's grid cache keeps the rejected
  download; and with the update-on-change plugin nothing happens until
  `needs-update`. All three have to be undone, and only a browser run with
  the host blocked showed the last two (`globe-relief-retry.ts`).
- **A light inside `tiles.group` lights nothing.** The library's `TilesGroup`
  refreshes its children's world matrices only when its own world matrix
  changes; at identity it never does, so a `DirectionalLight` added there
  keeps the matrix it was made with, sits on its target and has no
  direction. The first lit render was an all-black globe with no error. The
  surface's `group` now holds the tile group and the sun side by side.
- **A 180° seam test can pass by construction.** Centred exactly on 180°,
  the wrap falls on a 2x2 pixel-quad boundary, so no derivative ever spans
  it and the image is identical with and without the seam fix. The view
  must put the line inside a quad, and assert it: 179.95° first seemed to, but
  at 9.45 px per degree it lands the line on a quad boundary and "worked" only
  through a 0.03 px centring residual. The view is 1 px west (179.894°), and the
  test checks the line's quad per row. Pooled over rows, a real cloud edge on
  the line hid the seam too; the check is per row.
- **"Nearly black" is not "a hole" once exposure changes.** Under the tone
  mapping deep sea reads (0,0,9); a hole shows the black sky exactly.
- **Level 4 weighs more than its sample said.** z4 was first estimated at
  about 1.9 MiB from 48 random tiles (3.7 KiB each); the whole level measured
  2.42 MB (512 tiles, about 4.6 KiB each), so the committed assets came to
  4,451,405 bytes against a budget of 4.5 MB: about 1 % headroom. Sampling
  error explains it: the sizes are skewed (median 3.2, mean 4.6, standard
  deviation 4.4 KiB, 0.65-19.4 KiB), so a 48-tile mean has a standard error of
  0.63 KiB and 3.7 was 1.5 of them low. A size estimate from a sample needs
  its spread reported with it. `globe-sources.test.ts` holds the total.
- **A drift test at a whole-hour pin can see nothing.** At 0.5 °/s a full
  turn takes 720 s, and every whole hour of epoch time is a whole number of
  turns, so `cloudLonOffsetRad` at `2026-03-20T11:00:00Z` is exactly 0: the
  same clouds as with the drift off. The first drift smoke compared those
  two and measured a difference of 0.00. A pixel check of a drift needs an
  instant (or a rate) where the offset is known to be non-zero, logged.
- **An exposure does not travel between tone curves or scenes.** A
  prototype's `aces(col * 0.47)` (Narkowicz, plain gamma) is not three's
  `ACESFilmicToneMapping` at 0.47 (Hill fit with matrices, exposure divided
  by 0.6): three's is darker in the shadows, and the real globe's radiance
  is not the prototype's either. At 0.47 the real clouds came out grey at
  60 km. Compare a look on the real globe, never by copying the number.
- **The measurement step decides whether a speed jump is seen.** A
  one-sided difference over h reads the mean velocity over h, so a jump
  shorter than h is averaged away and an acceleration reads as a jump of
  a x h. A replan 0.1 ms before the end of a replanned flight's ramp jumped
  by 6.8 % over a 2 us step and 0.7 % over the property's 0.25 ms step; a
  replan early in a ramp from rest read as a 1290 % jump over 0.25 ms and
  1.8 % over 2 us, where nothing jumped. The code had the same blind spot:
  the join matched velocities as means over 1 ms and carried half a step of
  the acceleration (2.2 %). A velocity check names its step, sweeps it
  down to microseconds, keeps it within the flight it reads, and keeps it
  small against that flight's time left and the time since the camera was
  last at rest, the moment the speed grows from (not since any replan: a
  step shrunk to 1e-6 ms lets the positions' float64 resolution hide a
  real jump). A velocity the code matches is a second-order difference.
- **three's `compileAsync` does not survive a lost context.** In 0.185.1
  its poll reads `properties.get(material).currentProgram.isReady()` every
  10 ms with no guard, and a restore replaces the properties table
  (`initGLContext`), so a loss and restore during the poll throws a
  `TypeError` in a timer and the promise never settles; while the context
  stays lost the poll never ends. A fake renderer that only resolves
  `compileAsync` hides both: the test fake copies three's poll and a
  table that a restore replaces. The live clouds wait with their own loop
  that stops at `webglcontextlost`.
- **Position rounding carries across replans.** Sweep the step and check
  the displacement behind a suspected velocity jump: a fixed 7.8 nm over
  steps from 1e-7 to 0.01 ms is an apparent jump proportional to the
  inverse step. Read the velocity on each side from one flight alone and
  bound the gap between the flights by itself; an allowance that counts the
  flights still failed on legal inputs. Sweep evenly spread numbers too:
  `fc.double` favours tiny ones and hid those inputs.
- **An exposure that follows the light needs a sun that the air dims.** Level
  ground loses at a low sun what the exposure gains, so it looks right with a
  white sun; slopes that face the sun turn white. Check a light at a low sun on
  slopes, with the sun just set, and before the relief has loaded: the globe's
  own tiles then have no sky fill, and a page matched to them stood out.
- **Two builds can only be compared with the clouds held still.** Their drift
  follows the wall clock: one build differed from itself by up to 194 of 255.
