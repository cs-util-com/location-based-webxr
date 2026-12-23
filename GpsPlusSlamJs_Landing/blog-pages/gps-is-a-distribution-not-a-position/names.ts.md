# `names.ts`

**Purpose:** the words in the picture.

## Public API

- `paintNames(brush, story, isTouched)`.

## Invariants & assumptions

- A name leans away from the person, so that it does not hide them.
- No name states a real accuracy: the distances belong to the invented park.

## Example

```ts
paintNames(brush, story, false);
```

## Tests

None: drawing code, checked by eye.
