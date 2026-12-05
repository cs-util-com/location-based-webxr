# A skinned sphere under a scaled anchor chain - followup

Status: done (radius fix); centre fix not taken, see Outcome. Filed 2026-12-04.

## What happens

- `skinnedWorldSphere` takes its box centre along the anchor's (or merge
  root's) axes and converts the radius into the anchor's frame with
  `inverseStretch`, the `maxStretch` of the inverse anchor matrix.
- `maxStretch` is a Gershgorin bound on the Gram matrix of the matrix's
  linear part. For the inverse of a turned chain, `A^-1 R^T`, that Gram
  matrix is `R (A^-T A^-1) R^T`: it turns with the world, and the bound is
  the same for every turn only when `A` is a similarity.
- So with non-uniform scale or shear in the anchor chain, a rigid move of
  everything above it changes `inverseStretch`, the box's ball radii, the
  chosen centre, and the radius in the anchor frame
  (`scratchRadius *= anchorFrame.inverseStretch`). Example: a parent scaled
  (1, 2, 1) with the world turned so that the short inverse axis lies along
  (1, 1, 1) / sqrt(3) gives a bound of about 1.118 instead of 1.
- The sphere still bounds the part (no false "out"); only the claim that
  a rigid move keeps the answer does not hold for such a chain. The
  sidecar and the function's doc now say so.

## Suggested fix

- Centre: drop `* frame.inverseStretch` from the box's ball radii. Bone
  world stretches are already turn-invariant (the Gram matrix of `R B` is
  `B^T B`), so the box and its centre would not depend on the turn. Any
  centre gives a valid bound, so this is safe.
- Radius: bound the inverse frame's stretch by a turn-invariant quantity.
  A matrix and its transpose share their spectral norm, so a Gershgorin
  bound on the Gram matrix of the rows, `(A^-1 R^T)(A^-1 R^T)^T = A^-1 A^-T`,
  is the same for every turn `R`.
- Test first: a rigid-move case under a parent with non-uniform scale,
  turned as in the example, that fails before the fix.

## Outcome

- Radius: done. `inverseFrameStretch` bounds an inverse world matrix from
  the Gram matrix of its rows, the same for every turn above the chain. The
  column bound was used in more places than the skinned sphere, and all of
  them now take the row bound: the anchor frame (world-scaled sprites and
  skinned parts), the parent frame (constant-size sprites), a merge root's
  frame and the cap merge. Each path has a test in
  `anchor-visibility.property.test.ts` that bisects where a part leaves the
  view under a parent scaled (1, 2, 1), before and after a world turn; all
  six moved before the change (by 0.03 to 2.5 m), none moves now. The
  rigid-move property now also draws chains with non-uniform scale and
  shear.
- Centre: not taken. With the row bound the box's ball radii no longer turn
  with the world, so dropping the factor changes no invariance; it only
  changes how tight the sphere is. Measured with the leaving edge seen from
  200 m, 200 random skinned parts per chain: under a uniformly scaled chain
  dropping it made the sphere looser (up to 32.5 % at scale 10, 8.3 % at
  scale 2, 2 % at 0.5, never tighter by more than 1.4 %), under random
  non-uniform scale (0.3 to 3 per axis) the ratio ranged 0.841 to 1.026
  (mean 0.996). Without the factor bone positions (scaled into the frame)
  and ball radii (not scaled) are out of proportion, which a uniform scale
  shows plainly. The factor stays, with a comment saying why.
