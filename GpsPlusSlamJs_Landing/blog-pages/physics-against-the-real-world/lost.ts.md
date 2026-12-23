# `lost.ts`

**Purpose:** shows the balls the first scene lost, beside the text about it.

## Public API

- `Lost(root)`: **throws** when the figure lacks a part. `add()` counts one.

## Invariants & assumptions

- The heap is brought up to date when it comes on screen.
- With less motion the balls lie there at once and a click does nothing.

## Example

```ts
const lost = new Lost(part(document, "#lost"));
lost.add();
```

## Tests

`heap.test.ts` covers the heap.
