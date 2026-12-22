# shell-icons.ts

## Purpose

The 3D view's shell icons: small line drawings on a 16-unit grid, drawn
in the current text colour, as SVG elements. It sits at the top of `src/`,
not in the editor and not in the editor kit: the pages visitors and phone
creators open may load it, and an inspector drawn there shows the same
icons.

## Public API

- `ShellIcon` - the icon names (`video`, `audio`, `character`, `story`,
  `storyOpen`, `choice`, `quiz`, `pin`, `photo`, `text` (a long text's
  page of lines), `model`, `frame`, `top`,
  `undo`, `redo`, `help`, `qr`, `down`, `right`, `up`, `close`,
  `station`, `pencil`, `check`, `lock`, `unlock`, `walk`, `eye`, `folder`,
  and for the tree's editing `plus`, `earlier`, `later`, `trash`, `split`,
  `dup`, `cut` (scissors), `paste` (a clipboard), `align`, `crosshair` (the prototype's; a position, so the bar's Copy position is not drawn as a copy) and `grip` (a card's six dots), `ban` (a circle struck through: a drag cannot land here), `foldall` (two chevrons: fold every station),
  and for the inspector's Put on the ground `ground` (the prototype's),
  `left` (the fourth chevron), and for the docked panels' tabs and
  rails `details`, `problems`, `history`, `tiles` (the map loading
  pane) and `perf`, and for a docked group's buttons on a phone
  `float` (float it over the 3D view) and `dock` (dock it back), the
  docking prototype's).
- `shellIcon(name)` - a new `svg.i` element, `aria-hidden` (the control it
  sits in carries the words).
- `placeShellIcons(root)` - every `<i data-icon="name">` under `root`
  replaced by its icon (the page's static buttons in `edit.html`); an
  unknown name is left as it is, and so is a name of
  `Object.prototype` such as `toString` (`Object.hasOwn`, not `in`).

- The long text's writer adds `ul`, `ol`, `indent`, `outdent`, `link`,
  `note`, `wide` and the three views `reading`, `silent`, `captions`.

## Invariants & assumptions

- No imports: any page may load it.
- Constant markup only: nothing from a tour reaches an icon.
- Original simple paths, the studio prototype's.
- `lock` and `unlock`: the station pose lock's two states (inline SVG, as every icon here).

## Examples

```ts
button.append(shellIcon("undo"));
placeShellIcons(document.getElementById("topbar")!);
```

## Tests

`shell-icons.test.ts` (jsdom): each named icon put in place, an unknown
name and `toString` left; an icon drawn in the text colour and hidden
from screen readers. `playwright-tests/editor3d-shell.spec.js` shows the
studio's buttons.

The icons are drawn by `shell-inspector.test.ts`'s lock test.
