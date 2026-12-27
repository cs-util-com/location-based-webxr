# `main.ts`

**Purpose:** the script of the page "Why outdoor WebXR drifts". It prepares the
article, starts the scene and passes on what the reader scrolls, drags and
presses. All decisions live in the modules beside it.

## Public API

None: the blog build bundles it as the page's module script.

- `html` gets the class `ready` with the first picture, `flat` when there is no
  WebGL2, the shaders do not compile or the browser takes the drawing context
  away, `touched` after the reader's first action; `data-now` names the scene.
  `style.css` shows the stage or the stills by these.

## Invariants & assumptions

- **The article is readable at every moment.** Without scripts and with `flat`
  the page is the text with stills; a renderer that fails only logs a warning.
- An element that `page.html` lacks is an error at once, with its id. The wiki
  cannot cause that: its text never names an element the script needs.
- A vertical swipe over the scene scrolls the page (`touch-action: pan-y`); only
  sideways drags turn the phone.
- The click that ends a held walk is not taken for a command.
- Arrow keys on the scene turn the phone, Space or Enter held on the button
  walk. A click without a press, as from voice control, walks to the end.
  Without motion the button acts on a click instead.

## Example

`pnpm run preview:blog --wiki <wiki clone>` and open the page.

## Tests

None of its own: it only connects the page with modules that have tests.
`scripts/blog/build-blog.test.mjs` covers the bundling of page folders.
