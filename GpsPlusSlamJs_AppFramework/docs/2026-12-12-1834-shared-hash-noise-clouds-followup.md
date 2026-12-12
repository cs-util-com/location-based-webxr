# Follow-up: move the cloud noises onto the shared hash noise

## Context

`src/visualization/hash-noise.ts` now holds the framework's one
integer-hash value noise: the GLSL chunk, its CPU twin, a periodic form and
the per-octave anti-aliasing fade. The water polish and the painted ground
compile it.

The cloud code keeps its own noises:

- `atmosphere/cloud-live-noise.ts` builds a hashed lattice on the CPU
  (`hash(i, j, salt)` with `Math.imul`) and samples it as a texture, with
  its own swept fade (`aaStartRatio` 0.5, `aaEndRatio` 4).
- `atmosphere/cloud-hex.ts` has a second `Math.imul` hash for its cells.

The fade constants are the same numbers in both places; a test in
`hash-noise.test.ts` holds `HASH_NOISE_FADE` equal to the clouds' values, so
a change to one side fails until the other follows.

## Why not now

The clouds sample a baked lattice texture, not the hash in the shader, and
their salts and lattice sizes are tuned against looks already rated. Moving
them changes pixels, so it needs its own before-and-after look check; the
painted ground did not need it.

## Proposed change

- Make `CLOUD_LIVE_NOISE.aaStartRatio` and `aaEndRatio` read
  `HASH_NOISE_FADE`, and the cloud fade call `octaveFade`, so the rule has
  one home (no pixel change; the numbers are equal).
- Decide per cloud noise whether the baked lattice stays (a texture fetch
  can be cheaper than four hashes on a phone) or moves to
  `hashNoisePeriodicGlsl`. Measure on a phone before moving.
- If a cloud hash moves, keep its old values for one release behind a
  switch and compare frames, as the water polish's noise text test did for
  its move.
