# A skinned sphere under a scaled anchor chain - followup

Status: open. Filed 2026-12-04.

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
