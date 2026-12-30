# viewer.css

## Purpose

The splat page's ground: its colours, the picture, the cover, the start page and what
stands in every state. The controls are in `../splat-live/live.css`.

## Invariants & assumptions

- Dark by default, light by the system's setting. The sky's colours are read from here
  too (`--sky-*`).
- `#viewer-root[data-phase]` (`empty`, `opening`, `trouble`, `view`) decides
  which part is seen.
- The page has a document of its own, so the rules are not scoped.
- Buttons are at least 44 px.
- With reduced motion no bar runs; the waiting bar only breathes.

## Tests

`playwright-tests/splat-open-saved.spec.js`: nothing over the picture covers another
thing on a phone, held upright or sideways, or on a computer.
