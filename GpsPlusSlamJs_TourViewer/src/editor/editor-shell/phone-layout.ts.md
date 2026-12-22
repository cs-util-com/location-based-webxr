# phone-layout.ts

## Purpose

When the editor treats its window as a phone's: the width at which a tap
on a folder keeps the list, a long text has no preview and the details'
back arrow leads to the list, and the sizes at which a story's step cards
go into their step rather than open in place. How the panels are laid out
on a phone is `dock-layout.ts`'s.

## Public API

- `PHONE_WIDTH_PX` - 700; at this width and under a window is a phone's
  held upright. The same number stands in the `width <= 700px` rules of
  `editor-shell.css` and in `dock-save.ts`'s `dockFormFactor`.
- `phoneWidth(widthPx)` - whether that is so.
- `cardsDrill(widthPx, heightPx)` - whether a story's step cards go into
  their step on a press rather than open in place: a phone width
  (`phoneWidth`) or a height of `CARDS_DRILL_SHORT_PX` (500) or less, a
  phone on its side (and a desktop window that short). Swept in the tests
  over phone sizes on their side and short and ordinary desktop windows.
- `steadyHeight()` -> `(widthPx, heightPx) => px`: the page's height as
  `cardsDrill` reads it, blind to a keyboard: the tallest height seen at the
  current width (a keyboard shrinks the height only; turning a phone changes
  the width, which starts over). A non-finite height is ignored. A desktop
  window made shorter at the same width is read at its tallest until its
  width changes.

## Invariants & assumptions

- Pure but for the height `steadyHeight` remembers; no DOM.

## Examples

```ts
const pageHeight = steadyHeight();
cardsDrill(innerWidth, pageHeight(innerWidth, innerHeight));
```

## Tests

`phone-layout.test.ts`: the width, the cards' sweep, the steady height.
`phone-layout.property.test.ts` (fast-check): `steadyHeight` never reports
less than a finite height seen since the width last changed, and equals the
new height at a width change.
