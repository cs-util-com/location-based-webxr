# ar-inspector-model.ts

## Purpose

What the inspector shows in AR, pure: the part of the desktop's inspector
model (`../editor/editor-shell/inspector-model.ts` `buildInspector`) that a
creator standing in the scene edits, and what answers each of its buttons
and fields. It is a list of what is shown, never of what is left out.

`ar-sheet.ts` draws it.

## Public API

- `arInspectorModel(model): ArInspectorModel | null`
  - an item: `ItemInspector` with `placedElsewhere`, holding its texts, its
    view, its size or width, a cut-out picture's tag, a model's notes,
    sections and clip, a long text's text; no position, heading, ground,
    folder or file;
  - a station: `StationTextsInspector`, its name, description and radius;
  - null for no selection, a story, its blocks and steps, a folder, a code.
- `arActAnswer(model, act): ArAnswer | null` - what answers the button
  `act` (`data-act`): a command of `ar-edit-commands.ts` by its name,
  `delete` (the page's own Delete of the item), `frame` (Back, fold,
  close), `slider` (it moves the number beside it, whose field is typed);
  null for a button that is not on the list.
- `arWriterAnswer(model, name)` - the same for a button of the long text's
  writer (`data-lw`): `view`, or `writer` for one that changes the text
  being typed (written as the body) or only shows something; null for a
  button that is not on the list and for any item but a long text.
- `arFieldAnswer(model, field)` - the command that writes the field `field`
  (`data-field`); null for one that is not on the list.

None of them throws.

## Invariants & assumptions

- **What is new stays out or is noticed.** Every field, choice, choice
  value, view and button is named per kind (`AR_KINDS`, `WRITER`), a button
  with its value (`picture-view:plane`). A field, a choice or a value the
  inspector gains is not in AR's model until it is added here. A view, or a
  button a panel or the writer draws by itself, is drawn all the same: the
  answer for it is null, and the property test turns red. A kind the format
  gains is a compile error.
- **What is on the list is taken** by its command in `ar-edit-commands.ts`
  for that kind. Delete is the one exception: it has no command there; the
  page deletes the item through its tour document.
- An item's place is never typed: it is set by hand in AR.
- `viewpoint` and `hasNarration` are passed on although neither is drawn
  or edited. The viewpoint says which views are offered: a picture or a
  video without one is offered no view seen from one
  (`../editor/kind-panels/viewpoint-part.ts` `viewsOffered`); one that has
  it may be switched between all its views, and keeps it as it is. The
  narration's flag only words the line under a long text's views; it opens
  no view.
- A long text's `tour` (which open of a tour it is of) is passed on as the
  page set it, so its writer keeps apart what was typed for two open tours.
- A video's clip and poster are null, so its panel draws no preview and
  reads no file.
- Imports only types, so it loads nothing.

## Examples

```ts
const model = arInspectorModel(
  buildInspector({ selected, stations, assets, codes }),
);
if (model !== null) arActAnswer(model, "delete"); // "delete"
```

## Tests

- `ar-inspector-model.property.test.ts` - every kind in every view and a
  station, over generated items, drawn by the real inspector with the AR
  panels: each drawn button and field is on the list, and pressed or typed
  it reaches its command, which does not refuse it and moves neither the
  item, its viewpoint nor a station; the writer's buttons too, those that
  come up on a press among them; no control without a name is left out of
  that; the item could move to a story and a station and has a file, and
  neither shows; a station draws its three fields alone; a story,
  its parts, a folder, a code and no selection give null.
