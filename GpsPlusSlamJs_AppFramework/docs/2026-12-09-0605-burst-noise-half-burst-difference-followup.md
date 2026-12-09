# Follow-up: read the burst noise from the difference of two half-burst merges

## Context

`GpsPlusSlamJs_AppFramework/src/ar/experimental-burst-photo/burst-quality.ts`
reads the noise as the standard deviation left after a plane fit on the
flattest quarter of the 16 x 16 blocks. On a scene with plain areas that
is the noise. On a scene textured everywhere (foliage, gravel, fabric) the
flattest blocks still hold texture, and both readings include it:

- the single frame's reading holds noise plus texture;
- the merge's reading holds the merge's noise plus the texture it kept.

The reduction then mixes noise removal with texture loss: a merge that
blurs fine texture reads as a larger reduction than its noise alone gives.
The lab page says so and asks for some plain surface, but a tester cannot
always pick the scene.

## Proposed change

- Split the registered burst into two halves (alternate frames, so both
  halves see the same motion) and merge each with the same rule.
- The two half merges hold the same scene, so their difference cancels it
  and leaves noise only. For independent noise the difference has
  `sqrt(2)` times the noise of one half merge, and a full merge has about
  `1 / sqrt(2)` of that, so the full merge's noise is about half the
  difference's standard deviation (the trimmed mean bends this slightly;
  calibrate the factor on the synthetic disc scene).
- Read the single frame's noise the same way, from the difference of two
  registered frames, divided by `sqrt(2)`.
- Measure on every block, not only the flattest, with a robust spread
  (median absolute deviation) so a misregistered edge does not count.

## Cost and risk

- Two more merges cost about two thirds of the merge stage again (each
  half merges half the frames). On a phone that adds seconds; run it only
  when the plain-area reading finds too few flat blocks, or in the export
  only.
- A misregistration that differs between the halves shows as noise. That
  is a fair penalty for a merge, but it should be reported apart from the
  sensor noise.

## Tests to pin it

- The disc scene with known noise: the half-burst reading within 15 % of
  the truth, like the plane fit.
- The wave texture (no flat area) with known noise: the half-burst reading
  within 15 %, where the plane fit reads high.
- A merge that blurs the texture by sigma 1: the half-burst reduction does
  not rise above the noise-only reduction.
