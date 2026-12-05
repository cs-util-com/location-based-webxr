# Globe atmosphere: the current model, a closer look, and what it costs

A comparison of the Globe's air with a physically based look seen from orbit: a thin blue rim on the
lit limb, a soft twilight band, a lit side hazed bluer toward the limb, and above all mountains that
catch a low sun near the terminator. The prototype page `atmosphere-scattering/` in the TourViewer's
prototypes (served at `/tour/prototypes/atmosphere-scattering/`) draws both looks side by side at the
same view and sun. Nothing in the production atmosphere changed.

## What the current atmosphere models

- **Model:** Hillaire's 2020 scheme in the framework
  ([`visualization/atmosphere/`](../../GpsPlusSlamJs_AppFramework/src/visualization/atmosphere/)):
  - a transmittance table (Bruneton's mapping, 40 quadratic steps);
  - a multiple-scattering table (Psi = L2 / (1 - f_ms), 16 x 16 directions, 20 steps), so the light
    is single scattering per sample plus an isotropic estimate of all higher orders;
  - a sky-view table for the view from the ground.
- **Parameters** (`EARTH_ATMOSPHERE`):
  - ground radius 6360 km, top 6460 km;
  - Rayleigh 5.802, 13.558, 33.1 per 1000 km, scale height 8 km;
  - Mie from a 60 km visibility, albedo 0.9, scale height 1.2 km, g 0.8;
  - an ozone layer centred at 25 km;
  - ground albedo 0.3 inside the multiple-scattering table.
- **From space** the Globe runs its own pass
  ([`globe-atmosphere.ts`](../src/globe-atmosphere.ts), [sidecar](../src/globe-atmosphere.ts.md)):
  - a full-screen pass after the Earth that marches each view ray through the shell, 12 samples (8 on a
    touch screen), packed toward the ray's lowest point;
  - every sample reads the two tables, so the air is lit per sample, not taken from a precomputed
    view table;
  - the shell is drawn 6 times thicker than the real 100 km, with a Chapman grazing weight that keeps
    the total colour of a ray close to the real one;
  - the air's light is graded and encoded on its own and added over the already graded Earth, which
    keeps one grey share of itself (the mean of the three channels' transmittance).
- **The ground** ([`globe-surface-material.ts.md`](../src/globe-surface-material.ts.md)):
  - satellite imagery on a smooth ellipsoid, lit by a white directional sun of intensity 5 with a
    Lambert term, graded with ACES at exposure 0.47;
  - city lights faded in across the terminator;
  - terrain relief exists only near the ground (the terrain carrier); **from orbit the land is a flat
    ellipsoid, so mountains look the same at any sun.**

## How it differs from the reference look

- **The rim is wide, not thin.** The 6 times shell spreads the limb into a broad blue and pink band
  above the horizon; the reference has a thin bright line that fades fast into black.
- **The haze is grey, not blue-shifted.** The Earth behind the air keeps one grey share of itself, so
  the day side does not turn bluer toward the limb, and a distant red sunset ground is not reddened
  further by the air in front of it.
- **The ground light ignores the air.** The sun on the ground stays white and full strength down to the
  terminator; real sunlight that crossed the low air is reddened and dimmed, and the sky's own blue
  light keeps the twilight band softly lit after the sun has set. The current look has a hard Lambert
  edge instead of a band.
- **No relief response from orbit.** This is the largest gap: near the terminator no slope catches the
  sun and no peak throws a shadow.
- **What both share:** the scattering model, the phase functions and the parameters. The difference
  is in how the result is put together, not in the physics of the air. The prototype rebuilds the
  tables on the CPU, coarser than the framework's (multiple scattering 32 x 32 from 8 x 8 directions
  against 128 x 32 from 16 x 16); both of its looks use the same ones.

## The closer look in the prototype

- **Air:** the real shell (a knob widens it), the same 8 or 12 samples, applied per colour channel to
  the ground before the grade (the ground times the transmittance, plus the air's light), so haze turns
  the day side bluer toward the limb and the rim stays thin.
- **Sunlight on the ground:** the sun's transmittance from the table at the ground's own height, so
  peaks keep a reddened sun after the valleys lost it, plus sky light from a small table of the sky's
  irradiance by sun angle (built once from the same tables, 64 entries).
- **Relief**, from Terrarium elevation tiles (zoom 3 for the world, zoom 6 around the Alps):
  - slopes from central differences on the heights, which tilt the normal (the "relief scale" knob, 1
    is the real height, up to 10 times);
  - cast shadows by a march toward the sun along the ground (16 steps by default, quadratic spacing,
    the curvature of the Earth included, a penumbra as wide as the sun's disc), run only where the sun
    is between about -3.4 and 20 degrees above the local horizon and only on land.
- **Left out:** the air glowing around lit slopes in the shadowed air of the valleys (light shafts in
  the air) needs a shadowed march through the air for every pixel near the terminator; from orbit at
  the real height the effect is a fraction of a pixel, and it is the most expensive part of the
  reference, so it was not built.

## What it costs

The numbers come from a Playwright script (not committed) that drives the page's own Measure
function in Chromium. They are milliseconds of GPU time per frame from the GPU timer, the median of 7
interleaved batches, with the parts added one at a time:

- the ground alone;
- the current air;
- the closer ground light (sun through the air, sky light), still without air;
- the closer air;
- the relief slopes;
- the relief shadows.

The sweep covered:

- 3 views: oblique from 420 km, straight down from 700 km, the whole Earth from 35 786 km;
- sun elevations of 20, 8, 4, 1 and -2 degrees over the Alps;
- a 412 x 915 phone viewport at pixel ratios 1, 2 and 2.625 with 8 air samples;
- a 1280 x 800 desktop viewport with 12 samples;
- CPU throttling at 1x and 4x.

- **Real GPU (a laptop's integrated Intel Iris Xe)**, at pixel ratios 1, 2 and 2.625:
  - ground alone: 0.5 to 0.6 ms, 2.0 to 2.3 ms, 3.5 to 4.0 ms;
  - **current air:** +0.02 to 0.04 ms, +0.09 to 0.18 ms, +0.18 to 0.29 ms;
  - **closer ground light:** up to +0.03 ms, +0.02 to 0.10 ms, +0.06 to 0.26 ms;
  - **closer air** on top of it: within 0.01 ms of nothing at every ratio;
  - the two air lines are not the same quantity. The current look grades and encodes its air on its
    own and adds it over the graded ground, so its line also holds a second full-screen grade; the
    closer look grades once, and its line holds the march alone. Both march the same 8 or 12 samples
    per ray. How much of the current air's +0.18 to 0.29 ms is that second grade was not measured, so
    these lines do not show that one march is cheaper than the other;
  - together the closer ground light and air cost no more than the current air in any view, sun and
    ratio, and 0.1 to 0.2 ms less from orbit and the whole Earth at ratio 2.625. This compares whole
    looks (the current look against the closer one without relief), so it holds however the split
    above falls;
  - **relief slopes:** +0.02 to 0.05 ms, +0.05 to 0.20 ms, +0.10 to 0.38 ms;
  - **relief shadows** (16 steps): +0.02 to 0.53 ms, +0.09 to 2.10 ms, +0.13 to 3.61 ms;
  - the shadow cost follows how much of the screen lies near the terminator. A CPU estimate counts the
    sea too, so these shares are upper bounds: up to 9 to 12 % of the screen from the whole-Earth view,
    up to 55 to 58 % in the oblique view, and all of it straight down over the Alps at a sun of 8 or 4
    degrees, where the screen is land.
- **Slow GPU stand-in (SwiftShader, the CPU running the shaders, 412 x 915 at ratio 1):**
  - ground alone 41 to 93 ms;
  - current air +28 to 74 ms;
  - closer ground light up to +5 ms;
  - closer air +18 to 80 ms;
  - slopes +7 to 70 ms;
  - shadows +4 to 265 ms.
  - The absolute values say nothing about a phone. The ratios show how the parts weigh where arithmetic
    is the bottleneck, as on many phone GPUs:
    - the air is no longer free;
    - straight down, the closer air costs 2 to 9 ms more than the current one;
    - from orbit and the whole Earth it costs 9 to 31 ms less. Part of that gap is plausibly the current
      look's second grade, run on the CPU over the whole screen, rather than its march (not measured);
      straight down the same bias works against the closer air, so the 2 to 9 ms there is a lower bound;
    - the shadow march is the one part that can cost more than the whole air.
- **Knobs**, measured straight down at a sun of 4 degrees on the real GPU at ratio 2.625:
  - shadow steps 8, 16 and 32 cost +1.8, +3.5 and +6.7 ms, close to linear in the steps;
  - relief scale 4 instead of 1: a little cheaper (+3.0 ms), because more steps end early in a shadow;
  - "shadows below" at 8 degrees instead of 20 changes nothing here, because at a sun of 4 degrees the
    whole screen is below either limit; it saves only where the view also shows a higher sun.
  - In the oblique view the closer air with the shell 6 times thick costs +0.09 ms against the real
    shell's +0.00: the thin shell is where its saving comes from.
- **Frame times** (no frame over 50 ms, so that a hitch stays within three display frames at 60 Hz).
  These are the page's own frames over 2.5 s per look at a sun of 4 degrees, in every view and pixel
  ratio, at 1x and 4x CPU throttling:
  - real GPU: both looks hold the 60 Hz display (median 16.7 ms). In this sweep the worst frame was
    16.8 ms everywhere. An earlier sweep of the same page had single hitches of 33.3 ms in the current
    look and of 33.4 and 49.9 ms in the closer one, the last from the whole-Earth view, where the two
    looks cost the same within 0.2 ms. No frame went over 50 ms;
  - SwiftShader: both looks miss the target, with single draws of 69 to 163 ms for the current look and
    82 to 480 ms for the closer one, as expected from software rendering.
- **What CPU throttling does not show:** it slows the page's JavaScript, not the GPU. Both looks are one
  draw call with a few uniforms, so throttling changed nothing measurable. A phone's frame time is set
  by its GPU, which this setup cannot emulate. The page's Measure and Copy log buttons are there to get
  the real numbers from a phone.

## The verdict, and where it would reverse

- **The closer sky is free on a desktop-class GPU, and about even on an arithmetic-bound one.** On the
  laptop GPU the closer ground light and air together cost no more than the current pass in every view,
  sun and pixel ratio measured. This rests on the whole looks, not on the air lines, which
  differ by a second grade. On SwiftShader they cost less from orbit and the whole Earth, and up to
  about 10 % more of the air's cost straight down. It would turn costly only with a shell much thicker
  than the real one.
- **The relief slopes are cheap:** one more texture read per pixel, 2 to 10 % of the ground's own cost
  on the real GPU.
- **The relief shadows are the expensive part,** and the only one that can break a phone's budget.
  Their cost is close to proportional to the steps and to the share of the screen near the terminator.
  - Straight down over the Alps at a low sun, at a phone's full pixel ratio, 16 steps nearly doubled
    the frame on the laptop GPU (+3.6 ms on 3.9 ms).
  - A mid-range phone GPU is several times slower than this laptop GPU (an estimate, not measured
    here). At a factor of 6 that is about 22 ms for the shadows alone, so this view at full resolution
    would miss the 50 ms target together with the rest of the Globe.
  - From the whole-Earth view, where the terminator band is a sliver, the shadows cost about as much as
    the slopes.
- **Unverified until measured on a phone:** the factor between this laptop GPU and a mid-range phone,
  and whether a phone's GPU timer is available (the Measure button then falls back to the wall clock).
- **Cheaper shadows, if they are wanted:**
  - a horizon map: for each height texel, the elevation of the horizon in a few directions toward the
    sun, computed once per sun azimuth on the CPU or in a small render pass. It turns the march into one
    texture read, the cost of the slopes;
  - or a march at half resolution with 8 steps.
