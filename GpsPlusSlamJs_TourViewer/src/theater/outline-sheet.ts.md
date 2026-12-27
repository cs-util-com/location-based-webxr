# outline-sheet.ts

## Purpose

What somebody is drawn as whose own picture is missing or broken: a plain outline with the name on it. Another character in its place would play a part that is not its own.

## Public API

- `paintOutline(name, layout?) -> FigureSheet` - one picture without mouths, 512 x 1024. Head and body meet where `layout` has the neck, so that the figure that uses it is bent at the right place and is as tall as the missing one. Throws when the browser gives no canvas to draw on.

## Invariants & assumptions

- The name has the largest letters, 72 to 20 dots high, in which it fits the body in three lines. A single word that is too long for that even in the smallest runs over the edge.
- `layout.neckX` is not drawn: the neck of an outline is in its middle, and the layout that is given back says so.

## Example

```ts
const sheet = paintOutline("Grandma", { crownTop: 0.1, neck: 0.3 });
```

## Tests

- `outline-sheet.test.ts` - where head and body are for any crown and neck, and the letters of short, long and empty names. How it looks is judged by eye.
