# dock-place.ts

## Purpose

The place the docked panels will take, kept free around the 3D view while
the docking library loads: the view, its map controls and what else lies
over it already stand where they will stand docked, so nothing but the
panels appears when the library arrives; a load that takes long is said
there in a quiet line. Where the library did not load,
or could not lay the panels out, the place holds a notice that says so,
with a button that reloads the page. There is no second layout to fall
back on.

## Public API

- `PANELS_FAILED` - the notice's words.
- `PANELS_LOADING`, `PANELS_SLOW_MS` - the slow load's words, and how long
  the panels may take before they are said (3 s).
- `dockPlace(input)` -> `DockPlace` (`{ top, right, bottom, left }`, px):
  what the panels take at each edge of the layout. Pure. The layout kept
  for the window's form factor (`dock-save.ts`) at the size it was kept at,
  its hidden groups taking no room and the details' column at the right
  edge a rail where the page has it folded, or at the width it opens at
  where it was kept at rest (`SavedFold.resting`) and will open; else the default layout's
  (`dock-layout.ts`): a desk's list at the left and its column at the
  right, a phone's one group below the view (upright) or beside it
  (sideways), each a rail (`dock-rail.ts`) where the page has it folded.
- `createDockPlace({ box, storage, reload })` -> `DockPlaceHolder`:
  - `wait(folded)` - writes the place on `box` (`#view3d`) as
    `--s-place-top`, `-right`, `-bottom` and `-left`, for the window as it
    is now (called again on a resize and on a fold); after a failure only
    the notice's own part is kept free. `PANELS_SLOW_MS` after the first
    call with neither `fail` nor `clear`, the slow load's line
    (`.dock-loading`, `role="status"`) says `PANELS_LOADING`;
  - `fail()` - shows the notice (`.dock-failed`, `role="alert"`), once;
  - `clear()` - the panels docked or the view closed: the variables, the
    notice and the slow load's line go.

## Invariants & assumptions

- `editor-shell.css` reads the variables with 0 as the default, so docked
  (they are unset) the same rules place the view's controls in its panel.
- The notice stands in the list's column at a desk, in the phone's group
  below or beside the view.
- A layout kept at another window size is fitted by `dock-host.ts` once it
  is loaded; its place here is the default's, so a creator who arranged the
  panels and then opens another size of window sees the view move once.
- The slow load's line stands at the notice's side, over the view's edge
  where the place there is only a rail. Its element is there, empty, from
  the start of the wait, so a screen reader hears the words come.
- Storage that throws or holds an unreadable layout gives the default's
  place.
- The area is measured in an element of its own laid out as the docked
  layout is (below the accent line); it takes no pointer, only the notice
  does.

## Examples

```ts
const place = createDockPlace({ box, storage: localStorage, reload });
place.wait({ list: false, details: false });
load().then(dock).then(place.clear, place.fail);
```

## Tests

`dock-place.test.ts`: the default's edges per form factor, folded and not;
a kept layout's, with a hidden bottom group, with the details' column a
rail, with one kept at rest and about to open, and kept at another size; the
variables written and taken back; storage that throws or holds nonsense;
the slow load's line, counted from the first wait, and gone once the panels
came or failed; the notice once, its words, its place and its button.
`editor-shell.test.ts` ("panels that cannot be docked"): the shell's wiring.
`playwright-tests/editor3d-docking.spec.js`: the notice inside the window
at three sizes, the reload keeping typed and changed work, and the canvas
and the map controls unmoved when the panels dock.
