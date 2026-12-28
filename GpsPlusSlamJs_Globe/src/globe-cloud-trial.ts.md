# globe-cloud-trial.ts

## Purpose

Four trial looks for the globe's volume clouds, each off by default and each
its own switch, so that today's clouds and a trial can be compared from the
same camera. The far clouds (the cloud map as a flat layer, above about
1,050 km) are not touched.

- **`tall`**: clouds as rounded, billowed heaps up to about 2 km high in
  place of a sheet 400 m thick. The other two light trials have little to
  show without it.
- **`sunSide`**: the clouds between a lit point and the sun shade it. The
  shell's own light looks only up its own column.
- **`scatter`**: the light in a cloud fades slowly with the depth, and hollows
  are darker than crowns.
- **`ice`**: the high layer as drawn-out streaks on one curved sheet, in place
  of its ray march. Fewer reads than today.

The ideas were compared in the open-source renderer
[Cloud Atlas](https://github.com/Michalogene/cloud-atlas) (MIT). No code of it
is used here.

## Switches

- OsmDemo and the tour editor: `?cloudtry=` with names and commas, as
  `cloudtry=tall,sunside,scatter` or `cloudtry=ice`.
- The globe lab's hash: `cloudTall`, `cloudSunSide`, `cloudScatter`,
  `cloudIce`, each 0 to 1, with `cloudShellVolume=1` (and `cloudHigh=1` for
  the ice).

## Public API

- `CloudTrial`: `{ sunSide, scatter, tall, ice }`, each 0 (off) to 1.
  `CLOUD_TRIAL_OFF`: all 0.
- `requireCloudTrial(trial)`: the trial, or a RangeError for a share that is
  not a number in 0..1.
- `cloudTrialFromNames(names)`: the trial a link names; unknown names are left
  out, null gives all off.
- `cloudTrialShapesShell(trial)`: whether it changes the shell's clouds (all
  but `ice`). The slab then draws only from `CLOUD_TRIAL_SLAB.ceilingKm` (10 km)
  down, whole at 5 km, since the slab knows no trial.
- `cloudTallRiseM(excess, billow)`, `cloudSunSideLight(depth)`,
  `cloudScatterLight(depth, cosToSun, hollow)`: CPU twins of the GLSL.
  RangeError outside their ranges.
- `CLOUD_TRIAL_TALL_GLSL`, `CLOUD_TRIAL_LIGHT_GLSL`, `CLOUD_ICE_GLSL`: chunks
  of the shell's fragment shader, which use its uniforms and `shellNode`.
  `CLOUD_ICE_BAKE_GLSL`: the program that draws the streaks' texture once.
- `CLOUD_TRIAL_LIGHT`, `CLOUD_TRIAL_TALL`, `CLOUD_ICE`: the constants, chosen
  by eye in software-drawn pictures.

## Invariants and assumptions

- With every trial at 0 the shell's march takes the same branches and reads as
  without this file.
- `tall` adds nothing where the noise is under the cover's threshold, so the
  cover stays what the cloud map says. It raises the deck by its rise and
  marches 12 steps; a flank between two steps is closed in on by up to 3
  reads, and up to 3 more steps walk the rest of the ray.
- While `tall` is on, the step's length no longer blurs the noise: reads at
  different step lengths would see different columns, which drew dotted rims.
- The light reads are made where a ray enters a cloud, at most twice a ray, not
  at every step: 3 columns toward the sun, 1 for the hollows.
- The streaks repeat after 16 of the lattice's cells and a wider read after 64;
  both divide the lattice's 1,024, so nothing tears where its offset wraps.
- The streaks are 512 x 512 texels with 40 steps each, drawn the first time
  the ice is on. That one frame is not measured on a phone.

## Known limits

- Below 10 km the slab takes over, and the heaps flatten into today's sheet by
  5 km.
- The ice casts no shadow on the ground (the march it replaces does).
- No frame time was measured on a phone.

## Tests

- `globe-cloud-trial.test.ts`: the switches, the bounds and the shape of the
  three formulas, the streaks' period.
- `globe-cloud-shell-volume-pass.test.ts`: the trials reach the march's
  uniforms, the high layer is kept free of them, and without a trial every one
  is 0.
- `globe-cloud-step.test.ts`: the slab's lower ceiling with a trial of the
  shell, and none with the ice.
