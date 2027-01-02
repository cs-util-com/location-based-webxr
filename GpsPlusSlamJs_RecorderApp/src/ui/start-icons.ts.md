# `start-icons.ts`

## Purpose

The line icons of the start screen and of the page after a recording, and the drawing of the start screen, as constant SVG.

## Public API

- `startIcon(name, className?)`: one icon, hidden from screen readers.
- `StartIcon`: the names.
- `drawStartScene(svg, mode)`: the walk between houses for a recording, or the object that is walked around for a scan.

## Invariants & assumptions

- The only `innerHTML` of these pages is here, and nothing that a user or a file supplies reaches it.
- `svg` has its `viewBox` from `index.html`.

## Example

```ts
button.append(startIcon('back'));
```

## Tests

- `start-screen-mount.test.ts` draws both.
