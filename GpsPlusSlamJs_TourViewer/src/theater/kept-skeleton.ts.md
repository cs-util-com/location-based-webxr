# kept-skeleton.ts

## Purpose

The skeletons that this device keeps, one for each figure. The only place that knows where and how they are written.

## Public API

- `keptSkeleton(figure, storage?) -> Skeleton | null`, `keepSkeleton(figure, skeleton | null, storage?) -> boolean`: `null` forgets it; `false` when this browser keeps nothing.
- `savedFigure(libraryId) -> string`: the name here of a character of the library, `saved:<id>`. The library uses it to hand a skeleton out and to drop it (`characters/character-library.ts`); `figure-source.ts` of the skeleton page writes the same name by itself, and a test holds the two together.
- `versioned(skeleton) -> object`, `versionedIn(value) -> Skeleton | null`: the format as a value, for a file that is JSON itself (`characters/character-exchange.ts`).
- `skeletonText(skeleton)`, `readSkeleton(text) -> Skeleton | null`: the same format as text.
- `SkeletonStorage`: the part of the browser's storage that is needed.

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

`kept-skeleton.property.test.ts`; the way through a character's file in `characters/character-import.test.ts`.
