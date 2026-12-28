# ar-panels.ts

## Purpose

The kinds' panels of the inspector as AR draws them: the desktop's own
(`../editor/kind-panels/kind-panels.ts`) made without the inputs a phone in
AR has not. A panel draws nothing for an input it is not given, so there is
one set of panels and no second one for AR.

`ar-sheet.ts` uses them.

## Public API

- `createArPanels(deps): KindPanels` - made once per page; `sync`, `act`
  `flush` and `unsaved` as `createKindPanels` has them. Short text, long text,
  picture, video and model have a panel; a sound and a character are their
  fields alone.
- `ArPanelsDeps`
  - `document`, `loadPicture`, `say`, `changed` - as `PanelContext` has
    them;
  - `commands` - `block`, `view`, `model` and `pictureTag` of
    `ar-edit-commands.ts`. A refusal is said by the commands' own report.

## Invariants & assumptions

- Left out: the click awaited in a 3D view (`pickAsked`,
  `pointPickAsked`), the part in focus, the camera stood at a viewpoint,
  the viewpoint's edit, the narration, a video's poster, the box a preview
  is drawn over and the dock a panel widens.
- The draft gate (`draftGate`) is left out too: it is the desktop's lock,
  which stops an edit before it is typed and shows the question. In AR the
  question is out of sight, so the commands refuse the edit and say why; the
  long text stays in its field, marked as not saved.
- Its list of kinds is its own: a kind that gains a panel on the desktop
  has none in AR until it is added here.
- Draws the model `ar-inspector-model.ts` returns, never the desktop's.
- Loads nothing of `../editor3d/`, of the editor kit, of the desktop's lock
  (`../editor/edit-lock.ts`) or of its docked layout.

## Examples

```ts
const panels = createArPanels({
  document,
  commands,
  loadPicture,
  say,
  changed: drawAgain,
});
drawInspector(dock, model, state, pictures, panels.sync(model));
```

## Tests

- `ar-inspector-model.property.test.ts` - drawn and pressed for every kind
  and view, over the real commands; no narration, no picking, no viewpoint.
- `ar-edit-imports.test.ts` - what the modules of this folder load.
- `../editor/kind-panels/kind-panels.test.ts` - each input given and
  missing.
