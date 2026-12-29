# kept-skeleton.ts

## Purpose

The skeletons that this device keeps, one for each figure. The only place that knows where and how they are written.

## Public API

- `keptSkeleton(figure, storage?) -> Skeleton | null`, `keepSkeleton(figure, skeleton | null, storage?) -> boolean`: `null` forgets it; `false` when this browser keeps nothing.
- `skeletonText(skeleton)`, `readSkeleton(text) -> Skeleton | null`: the same format as text.

## Invariants & assumptions

- The format has a `version`. Another one, broken text, or anything missing gives `null`: half a skeleton is never used.
- A text without `held` is still of this version and opens: it is from before anything could be held. One with a broken `held` gives `null`.
- `figure` is any text that names a figure for good, such as `saved:<id>`.
- Nothing throws, also with a storage that is full or forbidden.

## Example

```ts
keepSkeleton("builtin:king", skeleton);
const again = keptSkeleton("builtin:king");
```

## Tests

`kept-skeleton.property.test.ts`.
