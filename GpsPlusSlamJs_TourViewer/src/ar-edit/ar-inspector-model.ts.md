# ar-inspector-model.ts

## Purpose

What the inspector shows in AR, pure: the part of the desktop's inspector
model (`../editor/editor-shell/inspector-model.ts` `buildInspector`) that a
creator standing in the scene edits, and what answers each of its buttons
and fields. It is a list of what is shown, never of what is left out.

No page wires it yet.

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
- `arFieldAnswer(model, field)` - the command that writes the field `field`
  (`data-field`); null for one that is not on the list.

None of them throws.

## Invariants & assumptions

- **What is new stays out.** Each value is copied by its name and each
  field, choice and button is named per kind (`AR_KINDS`), so what the
  inspector gains later is not drawn in AR, or turns the property test red,
  until it is added here. A kind the format gains is a compile error.
- **What is on the list is taken** by its command in `ar-edit-commands.ts`
  for that kind. Delete is the one exception: it has no command there; the
  page deletes the item through its tour document.
- An item's place is never typed: it is set by hand in AR.
- `viewpoint` and `hasNarration` are passed on although neither is drawn
  or edited: they say which views can be chosen. A picture or a video
  without a viewpoint is offered no view seen from one
  (`../editor/kind-panels/viewpoint-part.ts` `viewsOffered`).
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
  it reaches its command, which does not refuse it; no control without a
  name is left out of that; a station draws its three fields alone; a story,
  its parts and no selection give null.
