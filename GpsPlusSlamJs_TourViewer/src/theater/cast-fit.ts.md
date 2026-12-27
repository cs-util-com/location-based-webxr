# cast-fit.ts

## Purpose

How large the figures of a play are drawn side by side: all to one scale, as large as they fit.

## Public API

- `scaleOf(all, room) -> number` - pixels for a metre. `all`: how tall each picture is in metres, and its width as a part of that. `room`: what there is in px, the gap beside each figure and the least width of one. Never throws; 0 where there is no height.

## Invariants & assumptions

- **One scale for all**: whoever is twice as tall is drawn twice as tall.
- No figure is higher than the stage.
- When they do not fit side by side all get smaller, until the tallest is 45 % of the stage, or 96 px where that is more. From there on the stage is wider than the page, and scrolls.
- A small figure alone does not fill the stage: that is drawn as for one of 1.36 m.

## Example

```ts
const k = scaleOf(figures, { wide: 360, high: 400, gap: 8, least: 48 });
image.style.height = `${k * figure.tallM}px`;
```

## Tests

- `cast-fit.test.ts` - one, a small one, as many as fit and more, and that none is higher than the stage.
