# skeleton.ts

## Purpose

The rough skeleton of a flat figure: its fifteen points, what belongs to an arm or a leg, and the rules of a change.

## Public API

- `POINTS`, `LIMBS`, `LIMB_POINTS`, `SIDES`: the names. R and L are the figure's own sides: its right hand is on the picture's left.
- `Skeleton`: `points` (parts of the picture's height, x from its middle, y from its top), `limbs` (`swings`, `front`) and `sure` (0 made up, 1 put there by a person).
- `withPoint(skeleton, name, to, aspect) -> Skeleton`, `withLimb(skeleton, limb, change) -> Skeleton`: a changed copy.
- `isUnsure(skeleton, name)`, `limbOf(name)`.
- `skeletonIn(value) -> Skeleton | null`: checks what comes from a storage or a file. `null` when any point, setting or certainty is missing or no number in range. Nothing throws.

## Invariants & assumptions

- The hips take both hip joints along by the same way, also joints that were set by hand. A joint moves alone.
- No point leaves the picture. What moves together keeps its distances, so the one nearest to an edge stops all of them.
- Of two legs one is before the other: to set the one sets both.
- Coordinates are kept to a millionth of the height, far below a pixel at the largest zoom of the page.

## Example

```ts
const moved = withPoint(skeleton, "hips", [0.02, 0.6], 0.5);
```

## Tests

`skeleton.test.ts`; the checks of `skeletonIn` in `kept-skeleton.property.test.ts`.
