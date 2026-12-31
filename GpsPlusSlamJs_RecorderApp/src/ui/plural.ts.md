# `plural.ts`

## Purpose

A count with its noun, as the start screen and its pages write it.

## Public API

- `plural(count, one)`: the count and the noun, with an "s" unless the count is 1.

## Invariants & assumptions

- For English nouns that take an "s" only.

## Example

```ts
plural(2, 'recording'); // "2 recordings"
```

## Tests

- `plural.test.ts`.
