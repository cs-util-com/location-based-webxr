/**
 * The editor's list of kinds' panels: one row per kind of the format, the
 * kind's own part of the item inspector (`kind-panel.ts`) or null for a
 * kind whose fields (`kinds/edit-kinds.ts` `fields`) say all it needs.
 * It is the editor half of a kind's row: the words, the look, the fields
 * and the add line stay in `KIND_EDIT`, which the creator pages outside
 * the editor read too and so may not reach a panel's DOM. Keyed by the
 * format's kind type, so a kind the format gains and this list lacks is a
 * compile error here.
 *
 * `createKindPanels` makes the panels once for the shell and answers for
 * the selection: every panel follows it (so one whose kind is no longer
 * selected lets its own state go, a long text's preview), the selected
 * item's kind's panel draws, and a press goes to that panel first.
 *
 * @see kind-panels.ts.md
 */
import type { TourBlockKind } from "gps-plus-slam-app-framework/ar/tour-kinds";
import { tourBlockKinds } from "gps-plus-slam-app-framework/ar/tour-kinds";
import type { TourPictureViewpoint } from "gps-plus-slam-app-framework/ar/tour-blocks";
import type { ShellEditCommands } from "../editor-shell/editor-shell.js";
import type { InspectorModel } from "../editor-shell/inspector-model.js";
import { createKeptStore } from "../long-text/kept-store.js";
import type { DraftEditGate } from "../../draft-edit-gate.js";
import { createLongTextDock } from "../long-text/long-text-dock.js";
import { longTextPanel } from "../long-text/long-text-panel.js";
import type { NarrationChange } from "../editor-session.js";
import type { ModelFocus, ModelPick } from "../editor-view.js";
import type { KindPanel, KindPanelDraw } from "./kind-panel.js";
import { createModelPanel } from "./model-panel.js";
import { createPicturePanel } from "./picture-panel.js";
import { pictureSeeThrough } from "../../kinds/picture/picture-alpha.js";
import { createShortTextPanel } from "./short-text-panel.js";
import { createVideoPanel } from "./video-panel.js";

/** What a page gives a kind's panel: its nodes, its edits and its words.
 *  An optional one a page leaves out takes its controls with it: a panel
 *  draws neither them nor a place for them. */
export interface PanelContext {
  readonly document: Document;
  /** The 3D view's box (a panel may draw over it: a long text's
   *  preview); absent: none is drawn. */
  readonly box?: HTMLElement;
  /** The inspector's dock (a panel may make it wider); absent: it keeps
   *  its width. */
  readonly inspectorRoot?: HTMLElement;
  /** The tree (a panel's drawing over the view keeps right of it). */
  readonly treeRoot: HTMLElement | null;
  readonly edits: Pick<
    ShellEditCommands,
    "block" | "view" | "model" | "voiceMaxBytes" | "pictureTag" | "poster"
  > &
    Partial<
      Pick<
        ShellEditCommands,
        "pictureViewpoint" | "narration" | "editNarration"
      >
    >;
  /** A tour file by its path. */
  readonly loadPicture: (path: string) => Promise<Blob>;
  readonly say: (text: string) => void;
  /** A panel's state changed outside a draw: draw again. */
  readonly changed: () => void;
  /** The page's edit gate, for what a panel changes before it writes. */
  readonly draftGate?: Pick<DraftEditGate, "holding" | "mayEdit">;
  /** The click the 3D view waits for on the selected model. */
  readonly pickAsked?: (pick: ModelPick | null) => void;
  /** "Pick in 3D" armed or disarmed for the selected short text. */
  readonly pointPickAsked?: (on: boolean) => void;
  /** The selected model's part in focus. */
  readonly focused?: (focus: ModelFocus | null) => void;
  /** Stand the 3D view's camera at a picture's viewpoint; false: no view
   *  open, or nothing to look from. */
  readonly lookFrom?: (selection: string) => boolean;
}

/** Said when the 3D view cannot look from a viewpoint. */
const NO_LOOK_FROM = "Open the 3D view to look from the viewpoint.";

/** A panel's "look from the viewpoint", which says so when no 3D view is
 *  open; nothing on a page without one. */
function lookFromOf(ctx: PanelContext): {
  readonly lookFrom?: (id: string) => void;
} {
  const look = ctx.lookFrom;
  if (look === undefined) return {};
  return {
    lookFrom: (id) => {
      if (!look(id)) ctx.say(NO_LOOK_FROM);
    },
  };
}

/** A long text's panel: its writer and its preview. */
function longText(ctx: PanelContext): KindPanel {
  const { narration, editNarration } = ctx.edits;
  return longTextPanel(
    createLongTextDock({
      document: ctx.document,
      ...(ctx.box === undefined ? {} : { box: ctx.box }),
      ...(ctx.inspectorRoot === undefined
        ? {}
        : { inspectorRoot: ctx.inspectorRoot }),
      treeRoot: ctx.treeRoot,
      kept: createKeptStore(),
      writeBody: (id, body) => ctx.edits.block(id, "body", body),
      writeView: (id, view) => ctx.edits.view(id, view),
      ...(narration === undefined
        ? {}
        : { readNarration: (id: string) => narration(id) }),
      ...(editNarration === undefined
        ? {}
        : {
            editNarration: (id: string, change: NarrationChange) =>
              editNarration(id, change),
          }),
      ...(ctx.edits.voiceMaxBytes === undefined
        ? {}
        : { voiceMaxBytes: ctx.edits.voiceMaxBytes }),
      loadPicture: ctx.loadPicture,
      say: ctx.say,
      ...(ctx.draftGate === undefined ? {} : { draftGate: ctx.draftGate }),
      changed: ctx.changed,
    }),
  );
}

/** A 3D model's panel: its size, view, clip, notes and sections. */
function model(ctx: PanelContext): KindPanel {
  return createModelPanel({
    editModel: (id, edit) => ctx.edits.model(id, edit),
    ...(ctx.pickAsked === undefined ? {} : { pickAsked: ctx.pickAsked }),
    ...(ctx.focused === undefined ? {} : { focused: ctx.focused }),
  });
}

/** A short text's panel: its view, role, turn and point. */
function shortText(ctx: PanelContext): KindPanel {
  const pick = ctx.pointPickAsked;
  return createShortTextPanel({
    view: (id, view) => ctx.edits.view(id, view),
    block: (id, field, value) => ctx.edits.block(id, field, value),
    changed: () => ctx.changed(),
    pointPick:
      pick === undefined
        ? null
        : (on) => {
            pick(on);
          },
  });
}

/** A picture's panel: its view, its tag, the cut-out's alpha warning, its
 *  viewpoint. */
function picture(ctx: PanelContext): KindPanel {
  const tag = ctx.edits.pictureTag;
  const viewpoint = ctx.edits.pictureViewpoint;
  return createPicturePanel({
    setView: (id, view) => ctx.edits.view(id, view),
    ...(tag === undefined
      ? {}
      : { setTag: (id: string, shown: boolean) => tag(id, shown) }),
    ...(viewpoint === undefined
      ? {}
      : {
          setViewpoint: (id: string, vp: TourPictureViewpoint | null) =>
            viewpoint(id, vp),
        }),
    seeThrough: async (path) => pictureSeeThrough(await ctx.loadPicture(path)),
    changed: ctx.changed,
    ...lookFromOf(ctx),
  });
}

/** A free video's panel: its view, how it starts, its sound, and a
 *  stand-here video's viewpoint. */
function video(ctx: PanelContext): KindPanel {
  const poster = ctx.edits.poster;
  const viewpoint = ctx.edits.pictureViewpoint;
  return createVideoPanel({
    writeView: (id, view) => ctx.edits.view(id, view),
    writeChoice: (id, field, value) => ctx.edits.block(id, field, value),
    load: ctx.loadPicture,
    ...(poster === undefined
      ? {}
      : { writePoster: (id: string, image: Blob) => poster(id, image) }),
    mayEdit: () => ctx.draftGate?.mayEdit() ?? true,
    ...(viewpoint === undefined
      ? {}
      : {
          setViewpoint: (id: string, vp: TourPictureViewpoint | null) =>
            viewpoint(id, vp),
        }),
    ...lookFromOf(ctx),
  });
}

/** A kind's panel maker, or null for a kind without one. */
export type KindPanelList = {
  readonly [K in TourBlockKind]: ((ctx: PanelContext) => KindPanel) | null;
};

/** THE list, in the format's order. */
export const KIND_PANELS = {
  shortText,
  longText,
  picture,
  video,
  audio: null,
  model,
  character: null,
} as const satisfies KindPanelList;

/** The shell's panels, answering for the selection. */
export interface KindPanels {
  /** Every panel follows `model`; the selected item's kind's draw, or
   *  null (no item selected, or its kind has no panel). */
  sync(model: InspectorModel | null): KindPanelDraw | null;
  /** A press (`data-act`) run by the selected item's kind's panel; false
   *  when it is not that panel's (or nothing is selected). */
  act(name: string, model: InspectorModel | null, selected: string): boolean;
  /** Every panel's typing written now. */
  flush(): void;
  /** The items with a text in any panel that the tour `tour` does not
   *  hold. */
  unsaved(tour: number): readonly string[];
}

/** The panels of `list` (`KIND_PANELS`), made once with `ctx`. */
export function createKindPanels(
  ctx: PanelContext,
  list: KindPanelList = KIND_PANELS,
): KindPanels {
  const made = new Map<TourBlockKind, KindPanel>();
  for (const kind of tourBlockKinds()) {
    const make = list[kind];
    if (make !== null) made.set(kind, make(ctx));
  }
  return {
    sync(selection) {
      const item = selection?.kind === "item" ? selection : null;
      // Every panel follows; only the selected kind's draw is shown.
      let drawn: KindPanelDraw | null = null;
      for (const [kind, panel] of made) {
        const selected = item?.itemKind === kind;
        const draw = panel.sync(selected ? item : null);
        if (selected) drawn = draw;
      }
      return drawn;
    },
    act(name, selection, selected) {
      if (selection?.kind !== "item") return false;
      const panel = made.get(selection.itemKind);
      return panel?.act(name, selection, selected) ?? false;
    },
    flush() {
      for (const panel of made.values()) panel.flush();
    },
    unsaved: (tour) =>
      [...made.values()].flatMap((panel) => panel.unsaved?.(tour) ?? []),
  };
}
