/**
 * The long text's part of the editor's inspector, put together: the
 * writer (`long-text-writer.ts`) the inspector shows while a long text is
 * selected, the preview (`long-text-preview.ts`) over the 3D view (none
 * on a phone, which has no room for it), the inspector's "Wider" width
 * and the preview's own open state. Its panel (`long-text-panel.ts`, the
 * long text's row of the inspector's kind panels) asks it for the
 * writer's node on each draw (`sync`) and hands it the inspector's head
 * buttons it owns (`act`).
 *
 * @see long-text-dock.ts.md
 */
import type { InspectorLongText } from "../editor-shell/inspector-model.js";
import { phoneWidth } from "../editor-shell/phone-layout.js";
import type { TypedEditOutcome } from "../editor-shell/editor-shell.js";
import type { NarrationSectionDeps } from "../narration/narration-section.js";
import type { KeptStore } from "./kept-store.js";
import {
  createLongTextPreview,
  type LongTextPreview,
} from "./long-text-preview.js";
import {
  createLongTextWriter,
  type LongTextWriter,
} from "./long-text-writer.js";
import { viewLabel } from "./view-picker.js";

export interface LongTextDockDeps {
  readonly document: Document;
  /** The 3D view's box (the preview is drawn over it); absent: no
   *  preview and no button for one. */
  readonly box?: HTMLElement;
  /** The inspector's dock (it is made wider, and the preview keeps left
   *  of it); absent: neither, and no button for them. */
  readonly inspectorRoot?: HTMLElement;
  /** The tree (the preview keeps right of it). */
  readonly treeRoot: HTMLElement | null;
  readonly kept: KeptStore;
  readonly writeBody: (blockId: string, body: string) => TypedEditOutcome;
  readonly writeView: (blockId: string, view: string) => TypedEditOutcome;
  /** The text's narration, read and changed (the Narration section);
   *  one of the two absent: no section, and none offered. */
  readonly readNarration?: NarrationSectionDeps["read"];
  readonly editNarration?: NarrationSectionDeps["edit"];
  /** The largest voice file taken (the page's autosave cap). */
  readonly voiceMaxBytes?: number;
  /** A tour file by its path. */
  readonly loadPicture: (path: string) => Promise<Blob>;
  readonly say: (text: string) => void;
  /** The dock's state changed outside a draw (the preview's own buttons). */
  readonly changed: () => void;
}

/** The head buttons' states; null: the page has no room for that one. */
export interface LongTextDockState {
  readonly preview: boolean | null;
  readonly wide: boolean | null;
}

export interface LongTextDock {
  /** Follows the inspector's long text (null: none); the writer's node to
   *  show, or null. */
  sync(model: InspectorLongText | null): HTMLElement | null;
  state(): LongTextDockState;
  /** Runs a head button's act; false when it is not the long text's. */
  act(name: string): boolean;
  /** Text typed and not yet written goes into the tour now. */
  flush(): void;
}

export function createLongTextDock(deps: LongTextDockDeps): LongTextDock {
  let model: InspectorLongText | null = null;
  /** What the writer was last given (the shell draws 5 times a second). */
  let lastKey = "null";
  let preview: LongTextPreview | null = null;
  let previewOpen = true;
  let wide = false;
  const { box, inspectorRoot, readNarration, editNarration } = deps;
  const narrated = readNarration !== undefined && editNarration !== undefined;
  /** Where the preview is drawn; null on a page without the room. */
  const room =
    box === undefined || inspectorRoot === undefined
      ? null
      : { box, inspector: inspectorRoot };
  let assets: readonly InspectorLongText["pictures"][number][] = [];

  const loadAsset = (id: string): Promise<Blob> => {
    const picture = assets.find((p) => p.id === id);
    return picture === undefined
      ? Promise.reject(new Error(`no tour file ${id}`))
      : deps.loadPicture(picture.path);
  };

  const content = (m: InspectorLongText, body: string) => ({
    over: m.over,
    title: m.title,
    body,
  });

  const ensurePreview = (at: NonNullable<typeof room>): LongTextPreview => {
    if (preview === null) {
      preview = createLongTextPreview({
        document: deps.document,
        box: at.box,
        inspector: at.inspector,
        tree: deps.treeRoot,
        loadAsset,
        say: deps.say,
        onOpen: (open) => {
          previewOpen = open;
          deps.changed();
        },
      });
    }
    return preview;
  };

  const writer: LongTextWriter = createLongTextWriter({
    document: deps.document,
    kept: deps.kept,
    writeBody: deps.writeBody,
    writeView: deps.writeView,
    ...(!narrated
      ? {}
      : {
          narration: {
            read: readNarration,
            edit: editNarration,
            ...(deps.voiceMaxBytes === undefined
              ? {}
              : { voiceMaxBytes: deps.voiceMaxBytes }),
          },
        }),
    loadPicture: deps.loadPicture,
    say: deps.say,
    onText: (body) => {
      if (model !== null) preview?.show(content(model, body));
    },
    onShow: (from, to, body) => {
      preview?.flash(from, to, body);
    },
  });

  /** Without a narration the writer still draws its section, and offers one
   *  under a pressed Captions: both are taken out here. */
  const dropNarration = () => {
    if (narrated) return;
    for (const part of writer.node.querySelectorAll(
      '.lw-nsec, [data-lw="add-narration"]',
    )) {
      part.remove();
    }
  };
  dropNarration();
  // After the writer's own listeners, which draw the offer.
  writer.node.addEventListener("click", dropNarration);
  writer.node.addEventListener("keydown", dropNarration);

  const onPhone = () =>
    phoneWidth((deps.document.defaultView ?? globalThis).innerWidth);

  const dropPreview = () => {
    preview?.destroy();
    preview = null;
  };

  const relayout = () => {
    inspectorRoot?.classList.toggle("lw", model !== null);
    inspectorRoot?.classList.toggle("lw-wide", model !== null && wide);
    preview?.layout();
    // The inspector's width eases; the phone follows once it has.
    const win = deps.document.defaultView ?? globalThis;
    win.setTimeout(() => preview?.layout(), 200);
  };

  return {
    sync(next) {
      const phone = onPhone();
      // A phone turned wide or back changes what is shown, not the model.
      const key = `${String(phone)} ${JSON.stringify(next)}`;
      if (key === lastKey) return next === null ? null : writer.node;
      lastKey = key;
      const was = model;
      model = next;
      writer.update(next);
      dropNarration();
      if (next === null) {
        if (was !== null) {
          dropPreview();
          relayout();
        }
        return null;
      }
      assets = next.pictures;
      if (phone || room === null) {
        dropPreview();
        if (was === null) relayout();
        return writer.node;
      }
      const opened = preview === null;
      const p = ensurePreview(room);
      if (opened) {
        p.setOpen(previewOpen);
        relayout();
      }
      p.setView(viewLabel(next.view));
      p.show(
        content(next, writer.area.value),
        opened || was?.blockId !== next.blockId,
      );
      return writer.node;
    },
    state() {
      return {
        preview: room === null ? null : previewOpen,
        wide: inspectorRoot === undefined ? null : wide,
      };
    },
    act(name) {
      if (name === "lt-preview" && room !== null) {
        previewOpen = !previewOpen;
        preview?.setOpen(previewOpen);
        return true;
      }
      if (name === "lt-wide" && inspectorRoot !== undefined) {
        wide = !wide;
        relayout();
        return true;
      }
      return false;
    },
    flush() {
      writer.flush();
    },
  };
}
