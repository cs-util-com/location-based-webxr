/**
 * The kinds' panels as AR draws them: the desktop's own
 * (`editor/kind-panels/kind-panels.ts`), made without the inputs AR has
 * not - no click awaited in a 3D view, no viewpoint, no narration, no
 * poster, no preview over a view, no wider dock and no desktop lock. A
 * panel draws nothing for an input it is not given. Which model they draw is
 * `ar-inspector-model.ts`'s.
 *
 * @see ar-panels.ts.md
 */
import {
  createKindPanels,
  KIND_PANELS,
  type KindPanelList,
  type KindPanels,
  type PanelContext,
} from "../editor/kind-panels/kind-panels.js";
import type { ArEditCommands } from "./ar-edit-commands.js";

/** The kinds with a panel in AR: named here, so a kind that gains one on
 *  the desktop has none in AR until it is added. */
const AR_KIND_PANELS: KindPanelList = {
  shortText: KIND_PANELS.shortText,
  longText: KIND_PANELS.longText,
  picture: KIND_PANELS.picture,
  video: KIND_PANELS.video,
  audio: null,
  model: KIND_PANELS.model,
  character: null,
};

export interface ArPanelsDeps extends Pick<
  PanelContext,
  "document" | "loadPicture" | "say" | "changed"
> {
  readonly commands: Pick<
    ArEditCommands,
    "block" | "view" | "model" | "pictureTag"
  >;
}

/** The panels of the AR page, made once. */
export function createArPanels(deps: ArPanelsDeps): KindPanels {
  const { commands } = deps;
  return createKindPanels(
    {
      document: deps.document,
      treeRoot: null,
      edits: {
        block: commands.block,
        view: commands.view,
        model: commands.model,
        pictureTag: commands.pictureTag,
      },
      loadPicture: deps.loadPicture,
      say: deps.say,
      changed: deps.changed,
    },
    AR_KIND_PANELS,
  );
}
