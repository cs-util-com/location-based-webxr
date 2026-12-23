# kind-panels.ts

## Purpose

The editor half of a kind's row. `KIND_PANELS` lists, per kind of the format, its inspector panel factory, or null for a kind whose fields say everything it needs. `createKindPanels` makes them once for the shell.

## Public API

- `PanelContext`: what a page gives a panel.
  - Always: `document`, `treeRoot` (null: no tree), `loadPicture`, `say`, `changed`, and of `edits` (from `ShellEditCommands`) `block`, `view` and `model`.
  - Optional. The editor gives all of them; on a page that leaves one out, a panel draws neither its control nor a place for it, and does not take its act:
    - `box` and `inspectorRoot`: without both a long text has no preview, without `inspectorRoot` no width button.
    - `edits.narration` and `edits.editNarration`: without both a long text has no narration part and offers none (`edits.voiceMaxBytes`: the largest voice file).
    - `pickAsked`: without it a model's notes and sections have no place button and none can be added.
    - `focused`: without it their numbers are no buttons.
    - `pointPickAsked`: without it a short text has no "Pick in 3D".
    - `lookFrom`: without it a picture and a video have no "Look from the viewpoint".
    - `edits.pictureTag`: a cut-out's tag switch.
    - `edits.pictureViewpoint`: the viewpoint section, and the views that would need a first viewpoint (`viewpoint-part.ts` `viewsOffered`).
    - `edits.poster`: a video's "Use current frame".
- `KIND_PANELS`: `{ shortText, longText, picture, video, audio: null, model, character: null }` (the picture's panel: `picture-panel.ts`, its tag edit `edits.pictureTag` and its viewpoint edit `edits.pictureViewpoint` when the page gives them, its alpha check through `loadPicture`; the video's: `video-panel.ts`, with the same viewpoint edit and look-from for its stand-here view), which `satisfies` a mapped type over `TourBlockKind`. A kind the format gains and this list lacks is a compile error.
- `createKindPanels(ctx, list = KIND_PANELS): KindPanels` (`list` is for a test's fake panels):
  - `sync(model)`: every panel follows the selection, and it returns the selected item's kind's draw, or null - never another panel's, even one that draws.
  - `act(name, model, selected)`: runs a press in the selected item's kind's panel. It is false when that panel does not take it, or nothing is selected.
  - `flush()`: every panel's pending typing.
  - `unsaved(tour)`: the items with a text in any panel that the tour does not hold.

## Invariants & assumptions

- The other half of a row (words, look, fields, add line) is `kinds/edit-kinds.ts` `KIND_EDIT`. It cannot hold the panels, because the creator pages outside the editor read it and top-level modules may not import editor code.
- Every panel is synced on every draw, not only the selected one, so a panel whose kind lost the selection lets its state go (a long text's preview closes).
- A press goes only to the selected item's kind's panel, so two kinds may use the same act name.

## Examples

```ts
const panels = createKindPanels({
  document,
  box,
  inspectorRoot,
  treeRoot,
  edits,
  loadPicture,
  say,
  changed: draw,
  pickAsked,
  focused,
});
drawInspector(dock, model, state, pictures, panels.sync(model));
if (panels.act(act, model, selected)) draw();
```

## Tests

`kind-panels.test.ts`: the list's keys equal `tourBlockKinds()`, each optional input given and missing, routing and placement in the dock. Through the shell: `../editor-shell/editor-shell.test.ts` (model acts, the long text's preview and save while typing).

## Short text

`shortText` has a panel (`short-text-panel.ts`): the view, role and turn chips, writing through the shell's view and block edits.

## Points to

`PanelContext.pointPickAsked(on)` arms or disarms "Pick in 3D"; the short text panel gets it as `pointPick` (null when the page gives none). The shell dispatches `editorView.pointPickAsked`.

## `lookFrom`

- `PanelContext.lookFrom(selection)` asks the open 3D view to look from a picture's viewpoint; when it answers false (no 3D view open) the picture panel's button says "Open the 3D view to look from the viewpoint." instead.
