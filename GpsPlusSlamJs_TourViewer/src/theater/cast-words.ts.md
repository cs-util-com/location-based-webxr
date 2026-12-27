# cast-words.ts

## Purpose

What the steps of putting a cast together are called, and when two names are the same.

## Public API

- `isCastStep(step)` - whether it is about who plays.
- `undoWords(scene, step)` - it within a sentence: "adding Ada"; empty for any other step.
- `namedLike(a, b)` - whether two names are one to whoever reads them.

## Invariants & assumptions

- A new kind of step about who plays needs its words here, or the page does not undo it.

## Example

```ts
`Undo ${undoWords(scene, step)}`; // "Undo the height of Ada"
```

## Tests

- `cast-editor.test.ts`; `page-view.test.ts` - the same words in AR.
