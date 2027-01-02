# `start-elements.ts`

## Purpose

The building blocks that the start screen, its pages and the page after a recording (`end-page.ts`) share, so that all look and behave the same.

## Public API

- `el(tag, className?, text?)`: an element with text.
- `startRow(spec)`: the one kind of row. With `act` it is a button whose value lands in `data-act`, else a plain block.
- `drawRows(box, rows)`: shows rows. While they differ only in their words, the elements stay and only the words change, so that a press under way and the keyboard's focus are not lost.
- `pageFrame(root, title)`: makes `root` a second-level page (`role="dialog"`) with its head, a scrolling body, a status line and one main button.
- `pageHead(text, id)`: the head alone: Back and the title that takes the focus.
- `say(node, text)`: sets a text only when it changed, because a status line is read out again otherwise.
- `fadeEnd(scroll)`: marks a list that has more below (`has-more`).

## Invariants & assumptions

- All text goes in as `textContent`. Names of files and folders come from outside and never become markup.
- Clicks are not bound here: the screen handles `data-act` in one place.

## Example

```ts
startRow({ mark: 'tune', name: 'Settings', act: 'page:settings', arrow: true });
```

## Tests

- `start-screen-mount.test.ts`, on the page's real markup, a name with markup in it included.
