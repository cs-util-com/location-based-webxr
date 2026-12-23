# viewer.css

## Purpose

The splat viewer page's look.

## Invariants & assumptions

- Colours are the splat trainer page's: dark by default, light by the system's
  setting. The sky's and the walked line's are read from here too
  (`--sky-*`, `--good` and so on).
- `#viewer-root[data-phase]` (`empty`, `opening`, `trouble`, `view`) decides
  which part is seen; `.moving` and `.scrubbing` hide and show the controls.
- The marks of the stretches lie on the scale of the line, with a gap of 5 px, or
  less where they are short: 60 of them fit on a phone 412 px wide.
- The page has a document of its own, so the rules are not scoped.
- Buttons are at least 44 px. Below 500 px of height the words stand left and
  the button under the right thumb.
- With reduced motion no bar runs; the waiting bar only breathes.

## Tests

`playwright-tests/splat-viewer.spec.js`: 60 stretches at 412 px, each where a tap
finds it. The rest by eye at 412x915, 915x412 and 1440x900.
