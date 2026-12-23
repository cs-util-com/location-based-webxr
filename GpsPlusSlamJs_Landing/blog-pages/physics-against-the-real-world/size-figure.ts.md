# `size-figure.ts`

**Purpose:** a throw at the lamp with cubes of five sizes.

## Public API

- `Size(root)`: **throws** when the figure lacks a part.

## Invariants & assumptions

- A room is computed the first time its size is asked for, then kept.
- It goes from the second to the third size by itself once, unless the reader
  touches it first.
- The bar is the share of the finest room's number of cubes.

## Example

```ts
new Size(part(document, "#size"));
```

## Tests

`sizes.test.ts` covers the rooms and what is said about them.
