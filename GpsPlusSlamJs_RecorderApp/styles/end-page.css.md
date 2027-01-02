# `styles/end-page.css`

## Purpose

The layout of the page after a recording (`#session-summary-panel`, class `end-page`). Colours, rows, buttons and the map's frame are those of `start-screen.css`, which is linked before it and applies because the panel also has the class `start`.

## Contracts

- **The actions never scroll away.** In one column the order is result, rows, the scrolling rest, the pinned button. From 600 px of width on, the actions and the button stand on the right of the result.
- **Low and narrow** (below 600 px wide and 560 px high) the whole page scrolls and only the button stays; both ways on are still in view at 320 x 400.
- `.is-away` hides the page by `visibility` only: it keeps its layout, scroll position and map while the recording is shown in 3D.
- `.end-map-full` (the button) and `.is-full` (the map over the whole page, layer 60 inside the page) are the class names `ui/summary-map.ts` sets.
- `aria-busy` on a row turns the ring around its icon.
- `!important` on the side margins outweighs the margin reset of `.start`.
- The distance to the HUD's menu in debug mode is in `app.css`.

## Tests

- `playwright-tests/end-page.spec.js`: both ways on in view at four window sizes.
- `playwright-tests/hud-menu-layout.spec.js`: the page below the HUD's menu in debug mode.
