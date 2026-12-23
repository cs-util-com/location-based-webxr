# viewer.css

## Purpose

The splat viewer page's look, ported from its chosen prototype
(`public/prototypes/splat-viewer-r1-b-walk-it-again/viewer.css`).

## Invariants & assumptions

- Colours are the splat trainer page's: dark by default, light by the system's
  setting. The sky's and the walked line's are read from here too
  (`--sky-*`, `--good` and so on).
- `#viewer-root[data-phase]` (`empty`, `opening`, `trouble`, `view`) decides
  which part is seen; `.moving` and `.scrubbing` hide and show the controls.
- The page has a document of its own, so the rules are not scoped.
- Buttons are at least 44 px. Below 500 px of height the words stand left and
  the button under the right thumb.
- With reduced motion no bar runs; the waiting bar only breathes.

## Tests

By eye beside the prototype at 412x915, 915x412 and 1440x900.
