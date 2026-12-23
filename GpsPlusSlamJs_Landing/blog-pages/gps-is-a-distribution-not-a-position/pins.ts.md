# `pins.ts`

**Purpose:** the pins, which stand for everything GPS says.

## Public API

- `createPins(brush): PlacePin`: a function that places a pin at `p`, with its
  height in metres and its head and stem in pixels.
- `toneOf(k)`: a clearer red for a higher pin of the field.

## Invariants & assumptions

- **Each size of pin is painted once** onto a sheet and then copied, which keeps
  some hundreds of them smooth on a phone. Sizes are rounded so that few are
  needed; a full sheet starts again.
- A pin with a see-through stem (`thin` below 1) is painted directly.

## Example

```ts
const pin = createPins(brush);
pin(p, { h: 2, head: 4, stem: 1.5 }, { tone: 2 });
```

## Tests

None: drawing code, checked by eye.
