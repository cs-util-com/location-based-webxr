# `main.ts`

**Purpose:** the script of the page "A QR code as a survey point". It replaces
the still picture with the scene.

## Public API

None: the blog build bundles it as the page's module script.

- `html` gets the class `ready` while the scene can run. `style.css` shows the
  canvas, the handle and the words by it, and the still without it.

## Invariants & assumptions

- **The article is readable at every moment.** Without scripts, or when the
  scene cannot start, the still stays, the text scrolls past it as usual and
  the last section shows the code to scan. A failure logs one warning and
  throws nothing.

## Example

`pnpm run preview:blog --wiki <wiki clone>` and open the page.

## Tests

None of its own: it only starts `scene.ts`. `designed-page.test.mjs` bundles it.
