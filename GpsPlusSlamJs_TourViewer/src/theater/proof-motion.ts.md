# proof-motion.ts

## Purpose

What a figure does to show that its picture and its head fit together: it nods twice and says something. A neck in the wrong place is seen only then.

## Public API

- `proofAt(t) -> { pitch, mouth, talk, isSpeaking, isOver }` - `t` seconds after it was asked for. Never throws; before 0 and after the end the figure is at rest.

## Invariants & assumptions

- It depends on the second alone.
- The voice is made up and cannot be heard. Whoever has drawn mouths moves them (`mouth`), any other stretches and nods (`talk`, `talk-motion.ts`): the figure takes what it has.

## Example

```ts
const { pitch, mouth, talk } = proofAt(nowS - askedS);
```

## Tests

- `proof-motion.test.ts` - two nods, then a voice, and rest before and after.
