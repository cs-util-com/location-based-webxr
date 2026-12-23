# ar-panels.ts

## Purpose

The kinds' panels of the inspector as AR draws them: the desktop's own
(`../editor/kind-panels/kind-panels.ts`) made without the inputs a phone in
AR has not. A panel draws nothing for an input it is not given, so there is
one set of panels and no second one for AR.

No page wires it yet.

## Public API

- `createArPanels(deps): KindPanels` - made once per page; `sync`, `act`
  and `flush` as `createKindPanels` has them. Short text, long text,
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
- Its list of kinds is its own: a kind that gains a panel on the desktop
  has none in AR until it is added here.
- Draws the model `ar-inspector-model.ts` returns, never the desktop's.
- Reaches nothing of `../editor3d/` and nothing of the editor kit.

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
- `../editor/kind-panels/kind-panels.test.ts` - each input given and
  missing.
