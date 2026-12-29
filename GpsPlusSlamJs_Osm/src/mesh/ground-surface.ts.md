# `ground-surface.ts`

**Purpose:** four bytes for each texel of the ground tint, only with the option
`surface`: the class value, the direction of the area's longest edge
(1..255 for 0..180 degrees, 0 for none), how worn it is (beside paths, and the
paving at a house's walls), and a seed of the area or of the nearest house.

A trial: no tests yet. It costs four bytes a texel on top of the tint.
