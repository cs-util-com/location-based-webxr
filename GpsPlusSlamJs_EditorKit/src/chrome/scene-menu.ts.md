# scene-menu.ts

## Purpose

The 3D view's context menus: a right click (a long press on a touch
screen) on the scene, or on a row that names something in it, opens a
menu where the pointer was, of the app's items. Each opening says what
every item does now: a command, or why it cannot act. The Tour Viewer
has two: the ground menu ("New station here", "Paste here") and the
object menu (Copy, Cut, Paste, Duplicate, Delete) for a pressed object
or a tree row. The 3D view's input reports the press and what is under
it (the Tour Viewer's `editor3d-input.ts`, `groundMenu` and
`objectMenu`); its shell opens the menus.

## Public API

- `createSceneMenu({ box, menu, items, label, returnFocus })` ->
  `SceneMenu`:
  - `box` - the view's box, the menu's positioned parent;
  - `menu` / `items` - the menu and its items, the app's elements and
    words (the Tour Viewer's `#scene-menu` and `#object-menu` in
    `edit.html`); the kit adds only each item's `.why` line;
  - `label` - the menu's accessible name;
  - `returnFocus` - where the focus goes back after Escape or a choice,
    unless an opening names another.
- `SceneMenu.openAt(point, offers, returnFocus?)` - open at `point` (px
  from the view's top left) with one `SceneMenuOffer` per item, in the
  items' order: `{ run, title? }` (the command, and a title saying what
  it would do) or `{ why }` (the reason it cannot act). `returnFocus` is
  asked when the menu closes (a draw may have replaced the element it
  names); null or none: the menu's own. `close()` closes it from the
  app, the focus back as after Escape when the menu held it (else the
  focus stays where it is); `isOpen()`.
- `GroundPlace` - a spot on the ground (`{ lat, lon, alt }`, the
  ground's ellipsoidal height): what a ground menu's commands act at.

## Invariants & assumptions

- A menu by the WAI-ARIA pattern: `role="menu"` named `label`, its items
  `menuitem`s (`tabindex="-1"`); the first item takes the focus on
  opening. The arrows walk the items, disabled ones included (a screen
  reader says they are there), wrapping; Home and End jump to the ends;
  those keys go no further.
- The menu stays 8 px inside the view's box at every edge.
- An item with no command at this opening is disabled the menu pattern's
  way (`aria-disabled`, `setItemDisabled`), its click does nothing and the
  menu stays open. Its reason shows in a visible line of its own (`.why`,
  part of its accessible name: a title never shows on a touch screen) and
  as its title. An item past the offers given is disabled with no line:
  a command from an earlier opening never stays clickable.
- A choice closes the menu (the focus back) before it runs the app's
  command, once.
- Escape closes it with the focus back and goes no further (the page's
  own Escape would deselect); Tab closes it and lets the focus move on; a
  press outside it closes it (a capture listener while open), and so does
  a wheel over the view (a zoom: the spot offered is no longer under it),
  but not one over the menu itself: a menu taller than a short view
  scrolls (the app's CSS caps its height), and that wheel is its scroll.
  Every other camera move starts with a press on the view, which is
  outside the menu. Its keys never reach the scene: `key-target.ts`'s
  `inMenu`.
- A contextmenu event on the menu (a right click on it, or the event of
  the key that opened it, which lands on the focused item) has its
  default prevented: the browser's own menu never opens over the app's,
  and an app needs no time window to swallow that event.

## Examples

```ts
const ground = createSceneMenu({
  box,
  menu,
  items: [newStation, pasteHere],
  label: "The ground here",
  returnFocus: canvas,
});
ground.openAt({ x: 120, y: 80 }, [
  { run: () => deps.stations.add(place, "here") },
  { why: "Nothing to paste - copy something first" },
]);
```

## Tests

- `scene-menu.test.ts` (jsdom, stubbed boxes): the roles and the name;
  the place and the focus on opening; the edges; a choice runs its
  command once, after closing; a disabled item says why in visible text
  and in its title, does nothing, and loses both when offered again; an
  item past the offers; the arrows, Home and End; a wheel over the view,
  and one over the menu that leaves it open; Escape; the
  focus back where the opening asked; `close()` taking the focus back
  only when the menu held it; Tab and a press outside; a press
  inside; a contextmenu on an item kept from the browser's menu, the
  menu still open; an app's own label.
- `scene-menu.property.test.ts` (fast-check): inside the view wherever it
  opens; exactly the offered items enabled, a line exactly on those with
  a reason, exactly the clicked item's command run; n ArrowDowns land on
  item n modulo the count.
- End to end (the Tour Viewer's): `playwright-tests/editor3d-tree.spec.js`.
