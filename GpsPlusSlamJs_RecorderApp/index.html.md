# index.html - UI Designer Reference

## Overview

Full-screen AR recording app. The user goes through the **start screen** (permissions, place for the file) → **AR session** (live camera + HUD) → **recording** (GPS/AR data capture with ref-point marking) → **session summary** (stats, map, download). The start screen also opens earlier recordings, to replay them in 3D.

The HTML defines a static skeleton; ~16 TypeScript modules in `src/ui/` populate and animate it at runtime.

---

## External Dependencies

All loaded in `<head>` — removal breaks functionality.

| Dependency   | Tag        | URL / Path                                                    | Purpose                                                                 |
| ------------ | ---------- | ------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Leaflet CSS  | `<link>`   | `https://unpkg.com/leaflet@1.9.4/dist/leaflet.css` (SRI hash) | Session summary map + replay preview map                                |
| Tailwind CSS | `<script>` | `https://cdn.tailwindcss.com`                                 | Utility-first styling (loaded as script for JIT compilation)            |
| App styles   | `<link>`   | `/styles/app.css`                                             | Behavioral CSS (z-index, pointer-events, safe-area) + log/legend colors |

### Meta Tags (contracts)

| Tag        | Value                                                                         | Why                                          |
| ---------- | ----------------------------------------------------------------------------- | -------------------------------------------- |
| `viewport` | `width=device-width, initial-scale=1.0, user-scalable=no, viewport-fit=cover` | AR requires no-zoom + full notch area on iOS |
| `charset`  | `UTF-8`                                                                       | Emoji in button labels (📍, ⛶, ✕)            |
| Favicon    | Inline SVG data URI (red circle)                                              | No external request needed                   |

The head also carries the search and link-preview tags: a title that says
what the page does for a visitor, one meta description (held to 50 to 200
characters), a canonical link to `https://gps.csutil.com/recorder/`, and
Open Graph `og:type`, `og:url`, `og:title`, `og:description`, `og:image`
(the landing's `/og-card.png` by its absolute URL) plus `twitter:card`.
`tests/repo-config/site-search-metadata.test.js` checks them for every page
the site build ships.

---

## Contractual Anchors

### Element IDs

Every ID below is referenced by TypeScript code. Removing or renaming any of them will crash the app (via `getRequiredElement` throwing) or silently break functionality (via `getElementById` returning `null`).

#### HUD Overlay

| ID                 | Tag    | Used by                           | JS interaction                                                                                                                                                                                                                                                            |
| ------------------ | ------ | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hud`              | `div`  | `app.css`                         | Overlay container (pointer-events: none)                                                                                                                                                                                                                                  |
| `hud-pill`         | `div`  | `hud-overflow-menu.ts`, `app.css` | The status pill (`.hud-pill`). The menu adds the dots to its first row (`.hud-pill-head`) and the drawer after `hud-info`; it sets `.has-more` only while the debug panel exists, toggles `.is-open`, `.is-menu`, `.compact` and sets `max-height` and `min-width` inline |
| `hud-info`         | `div`  | `hud-overflow-menu.ts`            | Wraps the status rows below; folded away (`.compact`) while the open drawer would not fit; in debug mode the summary starts under its bottom                                                                                                                              |
| `status`           | `div`  | `hud.ts`                          | Clickable - toggles log panel. `cursor: pointer` in CSS                                                                                                                                                                                                                   |
| `status-text`      | `span` | `hud.ts`                          | `.textContent` set to current status message                                                                                                                                                                                                                              |
| `gps-info`         | `div`  | `hud.ts`                          | `.hidden` toggled based on GPS availability                                                                                                                                                                                                                               |
| `gps-accuracy`     | `span` | `hud.ts`                          | `.textContent` set to accuracy meters                                                                                                                                                                                                                                     |
| `ar-info`          | `div`  | `hud.ts`                          | `.hidden` toggled based on AR tracking                                                                                                                                                                                                                                    |
| `ar-tracking`      | `span` | `hud.ts`                          | `.textContent` set to tracking state                                                                                                                                                                                                                                      |
| `sync-info`        | `div`  | `hud.ts`                          | `.hidden` toggled based on sync activity                                                                                                                                                                                                                                  |
| `sync-status`      | `span` | `hud.ts`                          | `.textContent` + color classes (`text-green-400`, `text-yellow-400`)                                                                                                                                                                                                      |
| `frame-count-info` | `div`  | `hud.ts`                          | `.hidden` toggled during recording                                                                                                                                                                                                                                        |
| `frame-count`      | `span` | `hud.ts`                          | `.textContent` set to frame counter                                                                                                                                                                                                                                       |

#### Log Panel

| ID                  | Tag      | Used by        | JS interaction                                                                      |
| ------------------- | -------- | -------------- | ----------------------------------------------------------------------------------- |
| `log-panel`         | `div`    | `log-panel.ts` | `.hidden` toggled to show/hide. CSS: `display: flex` (overrides Tailwind `.hidden`) |
| `log-panel-header`  | `div`    | —              | Static structure (safe-area padding from CSS)                                       |
| `log-panel-close`   | `button` | `log-panel.ts` | Click handler to hide panel                                                         |
| `log-panel-content` | `div`    | `log-panel.ts` | `.innerHTML` cleared; child `<div>` elements appended per log entry                 |

#### Recording Controls

| ID                    | Tag      | Used by                | JS interaction                                                                       |
| --------------------- | -------- | ---------------------- | ------------------------------------------------------------------------------------ |
| `controls`            | `div`    | `app.css`              | Overlay container (pointer-events: none, z-index: 10)                                |
| `btn-start`           | `button` | `hud.ts`               | `.hidden` toggled; click starts recording                                            |
| `btn-stop`            | `button` | `hud.ts`               | `.hidden` toggled; click stops recording. `aria-label="Stop Recording"`              |
| `recording-indicator` | `span`   | `hud.ts`               | `.hidden` toggled; pulsing red dot. `aria-label="Recording in progress"`             |
| `btn-ref-point`       | `button` | `hud.ts`               | `.hidden` toggled; click opens ref-point picker. `aria-label="Mark Reference Point"` |
| `btn-map-zoom-in`     | `button` | `hud.ts`               | Click handler for map zoom. `aria-label="Map Zoom In"`                               |
| `btn-map-zoom-out`    | `button` | `hud.ts`               | Click handler for map zoom. `aria-label="Map Zoom Out"`                              |
| `btn-map`             | `button` | `hud.ts`               | Click toggles live map overlay. `aria-label="Toggle Map"`                            |
| `map-pill`            | `div`    | `hud-overflow-menu.ts` | Groups the three map buttons; one of the controls the open HUD menu never covers     |

#### Replay Controls

| ID                        | Tag      | Used by                   | JS interaction                                                           |
| ------------------------- | -------- | ------------------------- | ------------------------------------------------------------------------ |
| `replay-controls`         | `div`    | `replay-ui.ts`, `app.css` | `.hidden` toggled. Overlay with pointer-events model                     |
| `replay-play-pill`        | `div`    | `hud-overflow-menu.ts`    | Groups play/pause and the speed presets; kept clear of the open HUD menu |
| `btn-replay-play-pause`   | `button` | `replay-ui.ts`            | Click toggles play/pause                                                 |
| `replay-progress`         | `span`   | `replay-ui.ts`            | `.textContent` set to frame progress                                     |
| `btn-camera-toggle`       | `button` | `replay-ui.ts`            | Click toggles orbit/track camera. `aria-label="Toggle Camera Mode"`      |
| `btn-map-zoom-in-replay`  | `button` | `replay-ui.ts`            | Map zoom. `aria-label="Map Zoom In"`                                     |
| `btn-map-zoom-out-replay` | `button` | `replay-ui.ts`            | Map zoom. `aria-label="Map Zoom Out"`                                    |
| `btn-map-toggle-replay`   | `button` | `replay-ui.ts`            | Map toggle. `aria-label="Toggle Map"`                                    |
| `replay-map-pill`         | `div`    | `hud-overflow-menu.ts`    | Groups the three replay map buttons; kept clear of the open HUD menu     |

#### Replay Legend

| ID              | Tag   | Used by        | JS interaction                  |
| --------------- | ----- | -------------- | ------------------------------- |
| `replay-legend` | `div` | `replay-ui.ts` | `.hidden` toggled during replay |

#### Session Summary Panel

The panel has the look of the start screen (class `start`) and the layout of [`styles/end-page.css`](styles/end-page.css.md). Order: result, actions, errors if any, measurements if any, map, folded details; the main button is pinned at the foot. The four buttons stand in `#summary-actions` and `ui/end-page.ts` fills them and moves the main one into `#summary-main`.

| ID                      | Tag       | Used by              | JS interaction                                                               |
| ----------------------- | --------- | -------------------- | ---------------------------------------------------------------------------- |
| `session-summary-panel` | `div`     | `session-summary.ts` | `.hidden` toggled. z-index: 50 overlay                                       |
| `summary-duration`      | `div`     | `session-summary.ts` | `.textContent` set (e.g., "00:02:15")                                        |
| `summary-gps-count`     | `div`     | `session-summary.ts` | `.textContent` set to GPS event count                                        |
| `summary-ref-points`    | `div`     | `session-summary.ts` | `.textContent` set to ref-point count                                        |
| `summary-images`        | `div`     | `session-summary.ts` | `.textContent` set to image count                                            |
| `summary-depth-samples` | `div`     | `session-summary.ts` | `.textContent` set to depth sample count                                     |
| `summary-failed-writes` | `dd`      | `session-summary.ts` | `.textContent` set to the number of failed writes                            |
| `summary-zip-size`      | `div`     | `session-summary.ts` | `.textContent` set to formatted file size                                    |
| `summary-zip-files`     | `div`     | `session-summary.ts` | `.textContent` set to file count                                             |
| `summary-first-gps`     | `span`    | `session-summary.ts` | `.textContent` set to first GPS coordinate                                   |
| `summary-last-gps`      | `span`    | `session-summary.ts` | `.textContent` set to last GPS coordinate                                    |
| `summary-distance`      | `span`    | `session-summary.ts` | `.textContent` set to distance traveled                                      |
| `summary-map-container` | `div`     | `summary-map.ts`     | Leaflet map initialized here; expand/collapse buttons appended dynamically   |
| `summary-errors`        | `pre`     | `session-summary.ts` | `.textContent` set to the errors and warnings                                |
| `summary-errors-block`  | `section` | `session-summary.ts` | `.hidden` without errors; never inside the details                           |
| `summary-details`       | `details` | `session-summary.ts` | Folded for each recording; opened by a declined printed code                 |
| `summary-actions`       | `div`     | `end-page.ts`        | The rows: all actions except the main one                                    |
| `summary-main`          | `div`     | `end-page.ts`        | Holds the main button                                                        |
| `summary-footnote`      | `p`       | `end-page.ts`        | The line above the main button                                               |
| `btn-show-3d`           | `button`  | `end-page.ts`        | Plays this recording in 3D                                                   |
| `btn-create-splat`      | `button`  | `end-page.ts`        | Hands this recording to the splat page                                       |
| `btn-replay-back`       | `button`  | `end-page.ts`        | In the HUD: from that 3D view back to the summary; `.hidden` else            |
| `btn-share-session`     | `button`  | `end-page.ts`        | Shares the zip, or retries the packaging (tap bound in `session-summary.ts`) |
| `btn-view-logs`         | `button`  | `session-summary.ts` | Click opens log panel                                                        |
| `btn-new-recording`     | `button`  | `end-page.ts`        | Soft reset to the start screen (tap bound in `session-summary.ts`)           |

#### Start Screen

| ID                  | Tag      | Used by                     | JS interaction                                                                |
| ------------------- | -------- | --------------------------- | ----------------------------------------------------------------------------- |
| `setup-modal`       | `div`    | `hud.ts`, `start-screen.ts` | `.hidden` toggled. z-index: 50                                                |
| `start-main`        | `main`   | `start-screen.ts`           | The list; `.is-dark`, `.is-first` toggled                                     |
| `start-about-link`  | `button` | `start-screen.ts`           | `.hidden` toggled; opens the page "About"                                     |
| `start-legal`       | `a`      | `start-screen.ts`           | `.hidden` toggled; the legal notice, for a scan for a splat                   |
| `start-title`       | `h1`     | `start-screen.ts`           | `.textContent` set                                                            |
| `start-sub`         | `p`      | `start-screen.ts`           | `.textContent` set, on a first visit only                                     |
| `start-scene`       | `svg`    | `start-screen.ts`           | The drawing                                                                   |
| `start-head-button` | `button` | `start-screen.ts`           | Folds the settled needs out and in; `aria-expanded`                           |
| `start-head`        | `h2`     | `start-screen.ts`           | `.textContent` set                                                            |
| `start-signs`       | `span`   | `start-screen.ts`           | One small sign per settled need                                               |
| `start-rows`        | `div`    | `start-screen.ts`           | One row per entry of the list, matched by key                                 |
| `start-hint`        | `p`      | `start-screen.ts`           | The line above the main button; the reason while that is off. `role="status"` |
| `start-go`          | `button` | `start-screen.ts`           | The one main button; `.textContent` and `.disabled` set                       |

A tap is read from `data-act` of the element (the acts are `StartAct` in `start-screen-model.ts`).

#### Pages of the Start Screen (inside `#start-page`)

| ID                 | Tag       | Used by                  | JS interaction                                                                                            |
| ------------------ | --------- | ------------------------ | --------------------------------------------------------------------------------------------------------- |
| `start-page`       | `div`     | `start-screen.ts`        | `.hidden` toggled                                                                                         |
| `start-about`      | `section` | `start-page-about.ts`    | Filled at start                                                                                           |
| `start-scenario`   | `section` | `start-page-scenario.ts` | Filled at start                                                                                           |
| `start-older`      | `section` | `start-page-older.ts`    | Filled at start                                                                                           |
| `settings-modal`   | `section` | `settings-modal.ts`      | Filled at start; the ids of its controls are in `settings-groups.ts` and listed in `settings-modal.ts.md` |
| `unfinished-sheet` | `section` | `unfinished-sheet.ts`    | Drawn from the store while it is open                                                                     |

Outside of `#app`: `unfinished-scrim` and `unfinished-dialog`, the questions over the incomplete recordings (`unfinished-sheet.ts`).

#### Reference Point Picker

| ID                       | Tag   | Used by                          | JS interaction                                                      |
| ------------------------ | ----- | -------------------------------- | ------------------------------------------------------------------- |
| `ref-point-picker-modal` | `div` | `main.ts`, `ref-point-picker.ts` | `.hidden` toggled; `.innerHTML` set by `createRefPointPickerHtml()` |

---

### Data Attributes

| Attribute                 | On                           | Selector in JS                                          | Module                 | Purpose                                                     |
| ------------------------- | ---------------------------- | ------------------------------------------------------- | ---------------------- | ----------------------------------------------------------- |
| `data-replay-speed="{n}"` | `<button>` (7 speed presets) | `.replay-live-speed` buttons read `dataset.replaySpeed` | `replay-ui.ts`         | Replay speed multiplier values (0.1, 0.2, 0.5, 1, 2, 5, 10) |
| `data-legend-entry`       | `<span>` (3 legend items)    | `querySelectorAll('[data-legend-entry]')`               | `replay-ui.ts` (tests) | Identifies color legend entries (GPS, Fused VIO, Alignment) |

---

### CSS Class Selectors (JS-referenced)

These class names are queried by JavaScript — they are **not** purely visual.

| Class                     | Selector in JS                                    | Module           | Purpose                                                         |
| ------------------------- | ------------------------------------------------- | ---------------- | --------------------------------------------------------------- |
| `replay-live-speed`       | `document.querySelectorAll('.replay-live-speed')` | `replay-ui.ts`   | Identifies all replay speed preset buttons for event delegation |
| `log-entry`               | — (added programmatically)                        | `log-panel.ts`   | Applied to every log entry `<div>`                              |
| `log-entry-debug`         | `.log-entry-debug`                                | `log-panel.ts`   | Log severity class (styled in `app.css`)                        |
| `log-entry-info`          | `.log-entry-info`                                 | `log-panel.ts`   | Log severity class                                              |
| `log-entry-warn`          | `.log-entry-warn`                                 | `log-panel.ts`   | Log severity class                                              |
| `log-entry-error`         | `.log-entry-error`                                | `log-panel.ts`   | Log severity class                                              |
| `legend-color-raw-gps`    | —                                                 | `app.css`        | Legend dot color (styled in CSS, class in HTML)                 |
| `legend-color-fused-path` | —                                                 | `app.css`        | Legend dot color                                                |
| `hidden`                  | `.classList.add/remove/toggle('hidden')`          | Multiple modules | Visibility control (must resolve to `display: none`)            |

---

### Tailwind Classes Programmatically Added by JS

These Tailwind utility classes are added/removed by TypeScript at runtime. A redesign must include them in the Tailwind configuration or replace with equivalent behavior.

| Class             | Module           | When/why                                                      |
| ----------------- | ---------------- | ------------------------------------------------------------- |
| `text-green-400`  | `hud.ts`         | Sync success                                                  |
| `text-yellow-400` | `hud.ts`         | Sync pending                                                  |
| `text-red-400`    | `hud.ts`         | Error status                                                  |
| `relative`        | `summary-map.ts` | Added to map container for expand/collapse button positioning |

---

### ARIA Contracts

`aria-live="polite"` on all five `perm-*-status` spans — the JS sets `.textContent` on these and screen readers announce changes. Must be preserved.

`aria-label` on all interactive buttons (see Element IDs table above) — the JS does not set these dynamically, but they are accessibility contracts the designer should preserve.

---

### DOM Structure Constraints

| Constraint                                                     | Module                | Reason                                                                   |
| -------------------------------------------------------------- | --------------------- | ------------------------------------------------------------------------ |
| `#summary-errors-block` must be outside `#summary-details`     | `session-summary.ts`  | Errors are never folded away                                             |
| `#summary-map-container` must exist as a container for Leaflet | `summary-map.ts`      | Leaflet initialized inside; expand/collapse buttons appended as children |
| `#ref-point-picker-modal` must be an empty shell               | `ref-point-picker.ts` | Content injected via `.innerHTML` at runtime                             |
| `#app` is the root container                                   | `replay-handlers.ts`  | Used as Three.js renderer parent via `getElementById('app')`             |
| `#hud > *` children must be interactive                        | `app.css`             | `pointer-events: none` on `#hud`, `auto` on children                     |
| `#controls > *` and `#replay-controls > *` same pattern        | `app.css`             | Pointer-events passthrough model                                         |

---

### CSS Behavioral Contracts

These CSS rules in `styles/app.css` are **functional**, not just visual. JS relies on them.

| Rule                                                                                  | Contract                                                                               |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `#hud { pointer-events: none; z-index: 10 }` + `#hud > * { pointer-events: auto }`    | Allows taps to pass through to AR canvas while HUD children remain interactive         |
| `#controls, #replay-controls { pointer-events: none; z-index: 10 }` + children `auto` | Same passthrough model for control overlays                                            |
| `#log-panel { z-index: 60; display: flex }`                                           | Log panel overlays everything except modals. Must override `.hidden { display: none }` |
| `#setup-modal, #session-summary-panel { z-index: 50 }`                                | Modals appear above canvas/HUD but below log panel                                     |
| `#app { position: relative }`                                                         | Establishes positioning context for all `position: absolute` overlays                  |
| `html, body { overflow: hidden }`                                                     | Prevents scrollbars on full-screen AR canvas                                           |
| `#hud { padding-top: calc(1rem + env(safe-area-inset-top)) }`                         | Mobile notch avoidance                                                                 |
| `#status { cursor: pointer }`                                                         | Indicates status bar is clickable (opens log panel)                                    |

---

### Hidden/Visibility Toggling

Elements that get `.hidden` toggled at runtime:

| Element                    | Shown when                              | Module                         |
| -------------------------- | --------------------------------------- | ------------------------------ |
| `gps-info`                 | GPS data available during recording     | `hud.ts`                       |
| `ar-info`                  | AR tracking active                      | `hud.ts`                       |
| `sync-info`                | Sync in progress                        | `hud.ts`                       |
| `frame-count-info`         | Recording active                        | `hud.ts`                       |
| `log-panel`                | User taps status bar                    | `log-panel.ts`                 |
| `btn-start`                | AR ready, not yet recording             | `hud.ts`                       |
| `btn-stop`                 | Recording in progress                   | `hud.ts`                       |
| `recording-indicator`      | Recording in progress                   | `hud.ts`                       |
| `btn-ref-point`            | Recording in progress                   | `hud.ts`                       |
| `replay-controls`          | Replay active                           | `replay-ui.ts`                 |
| `replay-legend`            | Replay active                           | `replay-ui.ts`                 |
| `session-summary-panel`    | After recording stops                   | `session-summary.ts`           |
| `setup-modal`              | Hidden during AR/recording/replay       | `hud.ts`, `replay-handlers.ts` |
| `start-page`, its sections | A page of the start screen is open      | `start-screen.ts`              |
| `ref-point-picker-modal`   | Mark Point button clicked               | `ref-point-picker.ts`          |
| `btn-replay-back`          | The 3D view was opened from the summary | `end-page.ts`                  |

---

## Legal link

The page "About" ends with the link to the legal notice; a scan for a splat, which has no such page, links it itself (`#start-legal`):
(`/legal/`, `data-testid="legal-link"`), the site-wide page that also
describes this app's error reports (the framework's `utils/sentry-options.ts.md`). Required of
every app by `tests/repo-config/legal-page.test.js`. The settings hold,
in the group "Data on this phone", the site's switch for error reports (`data-report-switch`, filled by
`src/monitor-start.ts`); it acts at once, without Save.

## Dynamically Created DOM

These elements do **not** exist in the static HTML — they are created by TypeScript at runtime. The designer cannot style them via HTML alone.

| Component                | Module                                | What's created                                                                                                                                                                                                                                 | Where attached                                                    |
| ------------------------ | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Toast container          | `toast.ts`                            | `<div id="toast-container">` carrying the message text, **only while a message is showing**, attached on show and removed on hide                                                                                                              | `#app` (the AR DOM-overlay root), falling back to `document.body` |
| Confirm dialog           | `confirm-dialog.ts`                   | Backdrop `<div>` + dialog `<div>` with `<p>` + buttons                                                                                                                                                                                         | `document.body`                                                   |
| Ref-point picker content | `ref-point-picker.ts`                 | Full form HTML (input, dropdown, buttons) via `createRefPointPickerHtml()`                                                                                                                                                                     | `#ref-point-picker-modal` (innerHTML)                             |
| Summary map controls     | `summary-map.ts`                      | Expand (⛶) and collapse (✕) buttons with `data-testid`                                                                                                                                                                                         | `#summary-map-container`                                          |
| Log entries              | `log-panel.ts`                        | `<div class="log-entry log-entry-{level}">`                                                                                                                                                                                                    | `#log-panel-content`                                              |
| Download links           | `session-summary.ts`, `zip-export.ts` | Temporary `<a>` elements (click + remove)                                                                                                                                                                                                      | `document.body`                                                   |
| HUD menu                 | `hud-overflow-menu.ts`                | The dots `<button id="btn-hud-more">` (with `aria-expanded`, hidden without the debug panel) after a divider; the drawer `#hud-menu-drawer` with its caption `#hud-menu-caption` and one button in `#hud-menu` (`data-item="alignment-debug"`) | `.hud-pill-head` (dots), after `#hud-info` (drawer)               |
| Alignment debug panel    | `hud-debug-wheel.ts`                  | `<div id="debug-wheel-panel" role="dialog">` (with `?debug=1`) ending in a Done button `#debug-wheel-close`; opened from the HUD menu                                                                                                          | the AR DOM-overlay root                                           |

---

## UI Sections (current layout)

### HUD Overlay (`#hud`)

- **Appearance**: Semi-transparent black box in top-left with status text, GPS accuracy, AR tracking, sync status, frame count.
- **Visible**: Always (during AR/recording/replay). Hidden during setup.
- **Owner**: `hud.ts`

### Log Panel (`#log-panel`)

- **Appearance**: Top 40% of screen, dark background, scrollable log entries color-coded by severity.
- **Visible**: When user taps status bar. z-index 60 (above everything).
- **Owner**: `log-panel.ts`

### Recording Controls (`#controls`)

- **Appearance**: Bottom of screen. Start button (green), stop button (red with pulsing dot), ref-point button, map controls pill.
- **Visible**: During AR ready and recording states.
- **Owner**: `hud.ts`

### Replay Controls (`#replay-controls`)

- **Appearance**: Bottom of screen. Play/pause, 7 speed preset buttons, camera toggle, map controls.
- **Visible**: During replay playback.
- **Owner**: `replay-ui.ts`

### Replay Legend (`#replay-legend`)

- **Appearance**: Small pill showing 3 color indicators (GPS = yellow, Fused VIO = cyan, Alignment = red).
- **Visible**: During replay.
- **Owner**: `replay-ui.ts`

### Session Summary (`#session-summary-panel`)

- **Appearance**: A full page in the look of the start screen: length, duration and photos, the actions as rows, then errors, measurements, map and folded details, with the main button pinned at the foot. From 600 px of width on, the actions stand on the right.
- **Visible**: After recording stops; hidden but kept while the recording is shown in 3D.
- **Owner**: `session-summary.ts`, `end-page.ts`, `summary-map.ts`

### Start Screen (`#setup-modal`)

- **Appearance**: A title and a drawing, below them one list of rows and one main button; beside each other in landscape. Light and dark follow the device.
- **Visible**: On page load and after soft reset.
- **Owner**: `start-screen.ts`, from the rows in `start-screen-model.ts`; the look is in `styles/start-screen.css`

### Reference Point Picker (`#ref-point-picker-modal`)

- **Appearance**: Modal overlay with input field, landmark dropdown, confirm/cancel buttons.
- **Visible**: When user clicks Mark Point during recording.
- **Owner**: `ref-point-picker.ts` (content generated dynamically)

### Settings (`#settings-modal`)

- **Appearance**: A page of the start screen with one group open at a time, each with a summary of its values.
- **Visible**: When the user taps the row "Settings".
- **Owner**: `settings-modal.ts`, `settings-groups.ts`

---

## State Machine & Visibility

```
┌─────────┐   Enter AR   ┌──────────┐   Start   ┌───────────┐   Stop   ┌─────────┐
│  SETUP  │ ────────────> │ AR_READY │ ────────> │ RECORDING │ ───────> │ SUMMARY │
└─────────┘               └──────────┘           └───────────┘          └─────────┘
     ^                         │                      │                      │
     │          Back           │       Back (confirm)  │      New Recording  │
     └─────────────────────────┘<─────────────────────┘<─────────────────────┘

                               ┌──────────┐
     SETUP (replay section) ──>│  REPLAY  │──> SETUP (on complete)
                               └──────────┘
```

| Screen        | Visible elements                                                                                 | Hidden elements                                                                |
| ------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| **SETUP**     | `setup-modal`                                                                                    | `hud`, `controls`, `replay-controls`, `replay-legend`, `session-summary-panel` |
| **AR_READY**  | `hud`, `controls` (`btn-start` visible)                                                          | `setup-modal`, `btn-stop`, `recording-indicator`, `btn-ref-point`              |
| **RECORDING** | `hud` (all info blocks), `controls` (`btn-stop`, `recording-indicator`, `btn-ref-point` visible) | `setup-modal`, `btn-start`                                                     |
| **SUMMARY**   | `session-summary-panel`                                                                          | `setup-modal`, `controls`, `hud` info blocks                                   |
| **REPLAY**    | `replay-controls`, `replay-legend`, `hud` (with `btn-replay-back` when opened from the summary)  | `setup-modal`, `controls`, `session-summary-panel`                             |

---

## Tests

- Unit tests for each UI module are colocated: `src/ui/*.test.ts`
- Tests reconstruct the HTML skeleton via `innerHTML` in `beforeEach` — they serve as executable documentation of which IDs and data attributes each module requires
- Key test files: `hud.test.ts`, `session-summary.test.ts`, `end-page.test.ts`, `replay-ui.test.ts`, `log-panel.test.ts`, `settings-modal.test.ts`, `ref-point-picker.test.ts`, `toast.test.ts`, `start-screen-mount.test.ts`, `confirm-dialog.test.ts`, `summary-map.test.ts`
