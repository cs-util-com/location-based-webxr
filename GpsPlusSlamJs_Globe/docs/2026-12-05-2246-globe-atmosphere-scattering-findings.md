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
- **What both share:** the scattering tables, the phase functions and the parameters. The difference
  is in how the result is put together, not in the physics of the air.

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

Measured with the page's Measure function in Playwright's Chromium (all numbers in
milliseconds of GPU time per frame from the GPU timer, median of 7 interleaved batches; the parts are
added one at a time). The sweep covered 3 views (oblique from 420 km, straight down from 700 km, the
whole Earth from 35 786 km), sun elevations of 20, 8, 4, 1 and -2 degrees over the Alps, a 412 x 915
phone viewport at pixel ratios 1, 2 and 2.625 with 8 air samples, a 1280 x 800 desktop viewport with
12, and CPU throttling 1x and 4x.

- **Real GPU (a laptop's integrated Intel Iris Xe):**
  - ground alone: 0.5 ms at pixel ratio 1, 2.1 to 2.5 ms at 2, 3.6 to 5.1 ms at 2.625;
  - **current air:** +0.02 to 0.04 ms, +0.10 to 0.31 ms, +0.05 to 0.69 ms at those ratios;
  - **closer air** (no relief): +0.01 to 0.03 ms, +0.04 to 0.19 ms, up to +0.46 ms; never more than
    the current air beyond the noise of the measurement (about 0.1 ms), and less in the oblique view,
    because the real shell covers fewer pixels than the 6 times one;
  - **relief slopes:** up to +0.06 ms, +0.03 to 0.29 ms, up to +0.51 ms;
  - **relief shadows** (16 steps): +0.03 to 0.55 ms, +0.05 to 2.11 ms, +0.10 to 4.42 ms. The cost
    follows the share of the screen near the terminator: 8 to 12 % of the screen from the whole-Earth
    view, 55 % in the oblique view, all of it straight down over the Alps at a sun of 8 or 4 degrees.
- **Slow GPU stand-in (SwiftShader, the CPU running the shaders, 412 x 915 at ratio 1):** ground alone
  51 to 102 ms, current air +26 to 90 ms, closer air +25 to 91 ms, slopes +12 to 67 ms, shadows up to
  +294 ms with the whole screen marched. The absolute values say nothing about a phone; the ratios show
  how the parts weigh where arithmetic is the bottleneck: the shadow march is the one part that can
  cost more than the whole air.
- **Knobs, straight down at a sun of 4 degrees, ratio 2.625 on the real GPU:**
  - shadow steps 8, 16, 32: +2.5, +4.0, +9.0 ms (linear in the steps);
  - relief scale 4 instead of 1: no change in cost;
  - "shadows below" 8 degrees instead of 20: no change here, because at a sun of 4 degrees the whole
    screen is below either limit; it saves only where the view also shows a higher sun;
  - in the oblique view, the closer air with the shell 6 times thick costs as much as the current air
    (+0.46 against +0.34 ms): its advantage comes from the thin shell alone.
- **Frame times, the task's target (no frame over 50 ms):** the page's own frames over 2.5 s per look
  at a sun of 4 degrees, in every view and pixel ratio, at 1x and 4x CPU throttling:
  - real GPU: both looks hold the 60 Hz display (median 16.7 ms); the worst frame was 16.8 ms in most
    runs, single hitches of 33.3 ms in the current look (twice) and 33.4 ms in the closer look (once),
    and one of 49.9 ms in the closer look (whole Earth, ratio 2.625, 4x throttle), a view where the two
    looks cost the same within 0.2 ms; no frame went over 50 ms;
  - SwiftShader: both looks miss the target (single draws of 77 to 191 ms for the current look, 95 to
    541 ms for the closer one), as expected from software rendering.
- **What CPU throttling does not show:** it slows the page's JavaScript, not the GPU. Both looks are one
  draw call with a few uniforms, so throttling changed nothing measurable. A phone's frame time is set
  by its GPU, which this setup cannot emulate; the page's Measure and Copy log buttons are there to get
  the real numbers from a phone.

## The verdict, and where it would reverse

- **The closer sky is free.** It costs no more than the current pass in every view, sun and pixel ratio
  measured, on both the real GPU and SwiftShader. It would reverse only with a shell much thicker than
  the real one (at 6 times thick it costs the same as the current pass).
- **The relief slopes are cheap:** one more texture read per pixel, 2 to 11 % of the ground's own cost
  on the real GPU.
- **The relief shadows are the expensive part,** and the only one that can break a phone's budget.
  Their cost is proportional to the steps and to the share of the screen near the terminator. Straight
  down over the Alps at a low sun, at a phone's full pixel ratio, 16 steps nearly doubled the frame on
  the laptop GPU (+4.4 ms on 5.1 ms). A mid-range phone GPU is several times slower than this laptop
  GPU (an estimate, not measured here): at a factor of 6 that is about 25 ms for the shadows alone, so
  this view at full resolution would miss the 50 ms target together with the rest of the Globe. From
  the whole-Earth view, where the terminator band is a sliver, the shadows cost the same as the
  slopes.
- **Unverified until measured on a phone:** the factor between this laptop GPU and a mid-range phone,
  and whether a phone's GPU timer is available (the Measure button then falls back to the wall clock).
- **Cheaper shadows if they are wanted:** a horizon map (for each height texel the elevation of the
  horizon in a few directions toward the sun, computed once per sun azimuth on the CPU or in a small
  render pass) turns the march into one texture read, the cost of the slopes; or march at half
  resolution with 8 steps.
