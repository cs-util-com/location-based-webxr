# styles/app.css — Sidecar

## Purpose

The structural layout, the overlay stacking, the log panel and the legend colours of the recorder. The start screen has its own sheet, [start-screen.css](start-screen.css.md).

## Public API (CSS selectors)

### Behavioral contracts (JS depends on these)

| Selector                                                                | Purpose                                                                                                                                                      | JS module                |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------ |
| `html, body`                                                            | Full-screen canvas sizing, no scroll                                                                                                                         | -                        |
| `#app`                                                                  | Relative positioning root, `overflow: hidden`                                                                                                                | -                        |
| `#app > canvas`                                                         | Abs-positioned canvas (Three.js), out of doc flow                                                                                                            | `webxr-session.ts`       |
| `#hud`                                                                  | Absolute overlay, `pointer-events: none`, z-index 10                                                                                                         | `hud.ts`                 |
| `#hud > *`                                                              | Re-enables `pointer-events: auto` for interactive children                                                                                                   | `hud.ts`                 |
| `#log-panel`                                                            | Absolute overlay, z-index 60, flex column                                                                                                                    | `log-panel.ts`           |
| `#log-panel.hidden`                                                     | Overrides flex display to `display: none`                                                                                                                    | `log-panel.ts`           |
| `#hud > #survey-points-note`                                            | The note about survey points below the pill: takes no taps (named by its id to outweigh `#hud > *`), hidden by `[hidden]`                                    | `survey-points-note.ts`  |
| `#controls, #replay-controls`                                           | Bottom-anchored overlays, `pointer-events: none`, z-index 10                                                                                                 | `hud.ts`, `replay-ui.ts` |
| `#controls button, #replay-controls button`                             | Re-enables `pointer-events: auto` on the buttons only, so the empty middle of a full-width row never takes a tap meant for the HUD pill above it             | `hud-overflow-menu.ts`   |
| `.hud-pill`, `.hud-pill.has-more`                                       | The status pill: one column, clipped, rounded; `.has-more` (set by the menu while the debug panel exists) shows the dots and gives them room                 | `hud-overflow-menu.ts`   |
| `.hud-pill.is-open`, `.is-menu`                                         | The open pill (darker, shadow); `.is-menu` unfolds the drawer                                                                                                | `hud-overflow-menu.ts`   |
| `.controls-grid` and the places of its children                         | The recording row: the hint, then Stop, Measure, Mark Point and the map pill in one line; on a narrow screen Measure wraps to the line above                 | `index.html`             |
| `.hud-pill.compact .hud-info`                                           | Folds the info rows away while the open drawer would not fit above the bottom controls                                                                       | `hud-overflow-menu.ts`   |
| `.hud-drawer`                                                           | The menu drawer: unfolds by `grid-template-rows` 0fr to 1fr over 220 ms; `contain: inline-size` so it never widens the pill                                  | `hud-overflow-menu.ts`   |
| `#app:has(> #session-summary-panel:not(.hidden)) > #hud:has(.has-more)` | In debug mode lifts the HUD to z-index 55 over the page after a recording (50), so its menu stays usable there. Else that page covers the HUD and its status | `hud-overflow-menu.ts`   |
| `#app:has(.hud-pill.has-more) > #session-summary-panel` (`padding-top`) | In debug mode starts that page under the folded pill: `var(--hud-pill-bottom)` (set on `<html>` by the menu) plus 12 px                                      | `hud-overflow-menu.ts`   |
| `.replay-back`                                                          | "Back" from a recording in 3D to the page after it; on top of the HUD, only in that view                                                                     | `main.ts`                |

### Visual rules (class names are JS contracts, colors are safe to restyle)

| Selector                                         | Purpose                                                        | JS module      |
| ------------------------------------------------ | -------------------------------------------------------------- | -------------- |
| `.log-entry`, `.log-entry-debug/info/warn/error` | Log entry severity colors                                      | `log-panel.ts` |
| `.legend-color-raw-gps`                          | Yellow (`#ffff00`) legend swatch matching `VIS_COLORS.RAW_GPS` | — (HTML only)  |
| `.legend-color-fused-path`                       | Cyan (`#00ffff`) legend swatch matching `VIS_COLORS.FUSED_VIO` | — (HTML only)  |

## Invariants & assumptions

- `#app` has `overflow: hidden` to prevent internal scroll offset that causes pointer-event/hitbox mismatch in WebXR DOM overlay mode.
- `#app > canvas` targets the Three.js-created `<canvas>` and makes it absolutely positioned (out of document flow). Without this, the canvas in the normal flow can cause scroll-offset-based hitbox misalignment.
- Safe-area inset support (`env(safe-area-inset-top)`, `viewport-fit=cover`) was **removed** to fix hitbox offset issues in WebXR DOM overlay. See follow-up task to reimplement properly.
- z-index stacking: toast (100, takes no taps) > debug panel (65) > log-panel (60) > HUD over the summary in debug mode (55) > session-summary-panel (z-50 via Tailwind) > HUD/controls (10).
- `pointer-events: none` on `#hud`, `#controls`, `#replay-controls` lets touch/click pass through to the AR canvas; the HUD's children opt back in with `pointer-events: auto`, and in the two bottom rows only the buttons do.
- `--hud-pill-bottom` is measured by `hud-overflow-menu.ts` from the folded pill's info rows (not from the pill while its drawer animates), so the summary card never moves when the menu closes.
- `env(safe-area-inset-top)` was removed from `#hud` and `#log-panel-header` to fix hitbox offset. Content may overlap system status bar on notched devices until safe-area support is properly reimplemented.
- `#log-panel.hidden { display: none }` is required because the default display is `flex` — Tailwind's `.hidden` utility alone would not override it.

## Tests

- [src/test-utils/html-fixtures.test.ts](../src/test-utils/html-fixtures.test.ts) — loads `app.css` via `loadAppCss()` and validates z-index, tap targets, and safe-area invariants.
