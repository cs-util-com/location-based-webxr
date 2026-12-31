# skeleton.ts

## Purpose

The rough skeleton of a flat figure: its fifteen points, what its hands hold, what belongs to an arm or a leg, and the rules of a change.

## Public API

- `POINTS`, `LIMBS`, `LIMB_POINTS`, `SIDES`: the names. R and L are the figure's own sides: its right hand is on the picture's left.
- `Skeleton`: `points` (parts of the picture's height, x from its middle, y from its top), `limbs` (`swings`, `front`, and `isHeldStill` for one that a person said is held still) and `sure` (0 made up, 1 put there by a person).
- `withPoint(skeleton, name, to, aspect) -> Skeleton`, `withLimb(skeleton, limb, change) -> Skeleton`: a changed copy.
- `held` of a `Skeleton`: for each hand a `Held` with three points, `end`, `tip` and `side`. A hand that is left out holds nothing; without `held` the skeleton is from before anything could be held.
- `withHeld(skeleton, side, thing | null)`, `stickOf(end, tip)`, `plainHeld(skeleton, side)`: a thing in a hand, one that is no wider than a stick, and what is put into a hand when the picture shows nothing.
- `spotsOf(skeleton)`: every point that can be moved and where it is, the three of each held thing included (`HELD_POINTS`). `withPoint` moves them as well.
- `outOf(held, spot)`: how far a place is outside of a thing, 0 or less within. `HELD_THICK` is half of what a stick is thick.
- `withSpots(skeleton, moved)`: a copy with every spot, those of held things included, where `moved` puts it. Nothing is kept inside of the picture.
- `isUnsure(skeleton, name)`, `limbOf(name)`, `handOf(limb)`.
- `skeletonIn(value) -> Skeleton | null`: checks what comes from a storage or a file. `null` when any point, setting or certainty is missing or no number in range. Nothing throws.

## Invariants & assumptions

- The hips take both hip joints along by the same way, also joints that were set by hand. A joint moves alone.
- A held thing is all that lies between its three points, and 0.014 of the height around that. Three points and not a line with a width: around the blade of an axe such a line takes half of the leg and touches what the other hand holds. On a stick the third point lies on the line.
- `isHeldStill` is optional: a skeleton without it is from before it was known, or nobody said anything. `withLimb` sets it and takes it away with `swings`, for that is a person's word; a guess and `withHeld` never set it.
- An arm that begins to hold something is held still in a walk. The points of a thing do not move along with the hand point: they belong to the picture.
- No point leaves the picture. What moves together keeps its distances, so the one nearest to an edge stops all of them.
- Of two legs one is before the other: to set the one sets both.
- Nothing of three.js is loaded: the character maker reads skeletons, too, and has no other use for it.
- Coordinates are kept to a millionth of the height, far below a pixel at the largest zoom of the page.

## Example

```ts
const moved = withPoint(skeleton, "hips", [0.02, 0.6], 0.5);
```

## Tests

`skeleton.test.ts`; the checks of `skeletonIn` in `kept-skeleton.property.test.ts`.
