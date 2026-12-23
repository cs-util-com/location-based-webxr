# bottom-panel.ts

## Purpose

The 3D view's bottom panel: four panes - Problems, History, Map loading
and Performance - each a docked panel of its own (`dock-host.ts`), and the
bottom bar's named toggles that show and hide them, each with a badge only
while there is something to see. Its rules are `bottom-panel-model.ts`;
this draws them and takes the clicks and the keys.

## Public API

- `createBottomPanel(deps)` -> `BottomPanel`. `deps`:
  - `home` (`#shell-panes`, out of sight): where the panes are made and
    wait until they dock; `toggles` (`#shell-toggles`): both the page's
    empty boxes, filled here;
  - `choose(selection)` - a problem's row clicked, or Enter or Space on
    it (the shell selects and flies to it);
  - `fix(selection, fix)` - a problem's fix link clicked (`ProblemFix`,
    `tour-problems.ts`; the shell selects, writes `fix.edit()` as one undo
    step and says `fix.done`, or for a `split` fix runs "Move to a new
    station");
  - `map` (`PanelMap`) - the shown view's street map: `tiles(limit)`,
    `retry()` (an `OsmRetryAsk`: how many failed tiles it asked for
    again, or why none, and the retry number that answers it),
    `lastRetry()` (what became of the last retry's tiles, with its number);
  - `stepTime(step)` - when a history step was made (ms), or undefined;
  - `now()` - the clock (default `Date.now`);
  - `step(which)` - one undo or redo (a History row takes several);
  - `storage` - where the last tab is kept, or null.
- `BottomPanel`:
  - `problems(groups, selected)` - the tour's problems (`tour-problems.ts`)
    and the selection, marked on its row;
  - `history({ past, future, position, savedAt })` - the edit history;
  - `tick(readout)` - the view's readout (`Editor3dReadout`): the Map
    loading (`mapLoad`) and Performance tabs and their badges, the History
    rows' ages and a retry under way;
  - `key(event)` - true when it took the key: Ctrl+J (open or close, the
    last tab), Ctrl+Shift+M (the problems), Escape with the focus inside
    it (closes it, the focus back on its toggle);
  - `state()` - `{ open, tab }`, for checks;
  - `hide()` - the view hides: closes it and forgets the frames.
  - `dock(dock)` - docked (`PanelDock`: `show(tab)`, `hide(tab)`, the
    shell's bridge to `dock-host.ts`): every open, close and tab change
    (the toggles, Ctrl+J, Ctrl+Shift+M, Escape) goes through `dock`, each
    pane's tools row standing above it. Panes dragged into other groups
    show side by side, so a toggle is pressed while ITS pane shows and a
    click hides only that pane. Before it is called the panel only
    remembers what was asked for, its toggle pressed, and shows it at
    once here; `dock(null)`: the panes are home again.
  - `docked({ shown })` - docked, the panes in sight now (in the tabs'
    order), whatever the docking's own controls did: each one is drawn
    and kept live (the tiles, frame times and history tick), the current
    tab being the one just come into sight; none shown is closed. No call
    back into `dock`.
  - `fail()` - the panes will never dock (the docking did not load or
    broke): the toggles are disabled, none pressed, their counts kept and
    their titles saying why; Ctrl+J and Ctrl+Shift+M are still taken (the
    browser's own must not run) and open nothing. For the page's life.
- `PanelMap` (internal, not exported) - the `map` dependency's shape.
- `PANEL_STORAGE_KEY` - `"editor-bottom-panel"`, its kept JSON `{ tab }`.

## Invariants & assumptions

- **The tools** of a pane stand in a row above it: Problems the Errors,
  Warnings and Notes filters, each with its count; History Undo and Redo,
  disabled without a step; Map loading "Retry failed" and its status line.
- **The panes:** Problems groups by station (a group folds), an empty
  state, and "N hidden by the filters above." when the filters hide all.
  A problem's row is a focusable `div.prow` (Enter or Space selects; a
  button could not hold the fix link) with its fix link, `button.lnk.fix`,
  where the problem has one. The rows' clicks and keys are heard on each
  pane, which sits in its docked panel.
  History is a timeline, newest on top, "now"
  and "saved" tags, and each step's age ("just now", "N min ago",
  `minutesAgo`) kept current on the tick; the base row ("Opened the tour")
  has no time. Map loading: a sum row (loaded, loading, waiting from the
  tile rows; failed and given up from `mapLoad`; the source and its finest
  zoom), the map server's wait as one live banner (`role="status"`, kept
  and updated in place: its words are never re-announced, only its bar
  and countdown change), a loaded state, and the tile table (Status, Tile
  `z/x/y`, Layer, Note, Time; the first 40 of the overlay's rows, failed
  first). Performance a sparkline of the frame intervals (guides at
  60 fps, 30 fps and 50 ms; slow frames dotted), drawn only when the
  canvas has a size, and the numbers: frames (average, worst, slow in
  5 s), scene (draw calls, triangles), view (top or 3D, tilt and heading).
- **Retry:** a click asks `map.retry()`. None failed: "Nothing to retry";
  the map off: "Not retried: the street map is off right now" (nothing
  was asked, so nothing is watched). A throw: "Could not retry: ..." and the chip stays usable. Else the chip
  is disabled with `aria-busy` and "Retrying N tiles..." until
  `map.lastRetry()`, of the ask's own retry number or later (the
  overlay keeps the previous outcome until the next retry runs, so an
  older one is never read as this ask's), shows every retried tile loaded ("N tiles loaded") or
  failed again ("N tiles failed again", or both counts), or 30 s pass
  ("Still loading - the map keeps asking for them"). The status line has
  `role="status"`.
- **Focus kept:** every redraw while the focus is inside the panel
  (`keepingFocus`) finds the focused control again by its data attribute
  (`fix`, `select`, `fold`, `row`, `filter`, `step`, `retry`) and focuses
  the new one; when it is gone or disabled the focus goes to the shown
  pane, never to the page's body. This holds when the shell redraws the
  problems from inside `choose` (the selection marked).
- **Intended, kept as they are:** Escape closes the panel only with the
  focus inside it (elsewhere Escape is the view's: it deselects); while
  the 3D view does not show the bottom bar keeps its empty strip (the
  toggles are the view's).
- **Defensive:** the kept values are read through `savedTab`; storage
  that throws (a private window) is caught both ways and the panel opens
  on the problems. A
  retry that throws is said, never left busy.
- **No awaited work but the retry:** every other action (a tab, a filter,
  a row, Undo, a fix) is synchronous, so no in-progress state is drawn
  for it.
- Text, never markup, from the tour (titles and step names set as text);
  the icons are fixed SVG paths of this file.

## Examples

```ts
const panel = createBottomPanel({
  home,
  toggles,
  choose,
  fix,
  map: { tiles, retry, lastRetry },
  stepTime: (step) => times.get(step),
  step,
  storage: localStorage,
});
panel.problems(tourProblems(stations), selected);
panel.tick(view.readout());
```

## Tests

`bottom-panel.test.ts` (jsdom): the named toggles with no badge at rest;
show, switch and hide, and a pane asked for before the panes dock; Ctrl+J, Ctrl+Shift+M and Escape only from inside (the focus
returned); the problems' badge, rows (the selected marked, a click or
Enter choosing), the fix link, the focus kept when the problems redraw
inside the choice and kept inside when its control is gone, filters,
folds and empty state; History's rows taking exactly their steps, their
ages kept current, the focus kept on the step taken, Undo and Redo
enabled only with a step; Map loading's badge order, the one live
banner, the tile table and counts, Retry busy until loaded, failed
again, an outcome from before the ask ignored, the map off said,
nothing to retry, a throw and the 30 s watch; Performance's badge
and numbers; the kept tab, storage that throws, `hide()`, and panes
dragged apart. The
wiring is `editor-shell.test.ts`'s; the layout at three sizes, the
push-up, the landscape start and the keyboard walk are
`editor3d-shell.spec.js`'s.
