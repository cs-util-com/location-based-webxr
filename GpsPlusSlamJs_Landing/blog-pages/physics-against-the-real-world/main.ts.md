# `main.ts`

**Purpose:** the script of the page "Physics against the real world". It loads
the scenes after the text and the stills, and falls back to the stills.

## Public API

None: the blog build bundles it as the page's module script.

- `html` gets the class `ready` once drawing is possible, and `flat` instead
  when there is no WebGL2, a scene cannot be built, `rooms.ts` does not load or
  the browser takes the drawing context away. `style.css` shows canvases and
  controls or the stills by these.

## Invariants & assumptions

- **The article is readable at every moment.** Without scripts and with `flat`
  the page is the text with its stills. A failure logs one warning and throws
  nothing.
- three.js is only in the chunk that `rooms.ts` starts, so it never delays the
  text. The bundler drops the notice of three.js; its licence is served as
  `third-party-licenses/three-LICENSE.txt`, which the page's build writes
  (`scripts/third-party-licences.mjs` at the repository root).

- A finger that scrolls past a slider never moves it: `guardSlidersIn(document)`
  runs here, once for the page.

## Example

`pnpm run preview:blog --wiki <wiki clone>` and open the page.

## Tests

None of its own: it only starts `rooms.ts`. `designed-page.test.mjs` bundles it.
