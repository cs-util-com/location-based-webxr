/**
 * The sheet about the selected item or station in AR: the desktop's inspector, drawn
 * from the page's store into a sheet over the scene. The store says whether
 * it is open and for what (`creator-selection-slice.ts`); here is only
 * what the elements themselves need - how high the finger dragged it, and
 * where the page's outcome line stands meanwhile.
 *
 * @see ar-sheet.ts.md
 */
import type { ArSheet, ArSheetHost } from "../ar-gesture-host.js";
import {
  creatorSelectionActions,
  selectCreatorSelected,
  selectCreatorSheet,
} from "../creator-selection-slice.js";
import {
  createInspectorHost,
  type InspectorPress,
} from "../editor/editor-shell/inspector-host.js";
import { watchKeyboard } from "../phone-keyboard.js";
import { STATION_PREFIX } from "../station-key.js";
import type { ShellPictures } from "../editor/editor-shell/shell-pictures.js";
import { createArEditCommands } from "./ar-edit-commands.js";
import { arActAnswer, arInspectorModel } from "./ar-inspector-model.js";
import { createArPanels } from "./ar-panels.js";
import { SHEET_LIMITS, SHEET_SHARE, sheetRelease } from "./ar-sheet-size.js";
import { addSheetStyles } from "./ar-sheet-style.js";

/** Said for a button AR has no answer for. */
const NOT_IN_AR = "This cannot be changed in AR.";

/** The inspector asks for the pictures of a station's card alone, which AR
 *  does not show; a kind's own come through its panel. */
const NO_CARD_PICTURES: ShellPictures = {
  show: () => undefined,
  sweep: () => undefined,
  clear: () => undefined,
};

/** The sheet over `host.root`, closed until the store opens it. */
export function createArSheet(host: ArSheetHost): ArSheet {
  const { ctx, root, say } = host;
  const doc = root.ownerDocument;
  addSheetStyles(doc);

  const part = (tag: string, className: string): HTMLElement => {
    const element = doc.createElement(tag);
    element.className = className;
    return element;
  };
  const sheet = part("section", "ar-sheet");
  sheet.hidden = true;
  sheet.dataset["testid"] = "ar-sheet";
  const grip = part("div", "ar-sheet-grip");
  const head = part("div", "dhead");
  const body = part("div", "dbody");
  const foot = part("div", "ar-sheet-foot");
  sheet.append(grip, head, body, foot);
  // A tap on the overlay is a click AND an XR select, and a select picks
  // what stands behind the sheet. This cancels only the select.
  sheet.addEventListener("beforexrselect", (event) => {
    event.preventDefault();
  });
  root.append(sheet);

  /** What the page's store says is shown; null while the sheet is closed. */
  const shownSelection = (): string | null => {
    const state = ctx.store.getState();
    return selectCreatorSheet(state) === "open"
      ? selectCreatorSelected(state)
      : null;
  };
  const close = () => {
    ctx.store.dispatch(creatorSelectionActions.sheetClosed());
  };

  // --- the inspector -------------------------------------------------------

  const commands = createArEditCommands({
    ctx,
    log: host.log,
    report: ({ text }) => {
      say(text);
    },
    written: host.sayWritten,
    changed: host.changed,
    pictureKept: host.pictureKept,
    offerUndo: host.offerUndo,
  });
  const view = () => ({ selected: shownSelection() });
  const draw = () => {
    inspector.drawFromStore(inspector.inspectorModel(view()));
  };

  /** A press the inspector does not carry out itself. */
  const answer = ({ act }: InspectorPress) => {
    const { selected } = view();
    const model = arInspectorModel(inspector.inspectorModel(view()));
    if (model === null || selected === null) return;
    const by = arActAnswer(model, act);
    switch (by) {
      case "delete":
        host.remove(selected);
        return;
      // Carried out by the inspector and the kinds' panels before they come
      // here; what is left is the chip already in use.
      case "station":
      case "text":
      case "block":
      case "view":
      case "pictureTag":
      case "model":
      case "scene":
      case "writer":
      case "slider":
      case "frame":
        return;
      case null:
        say(NOT_IN_AR);
        return;
      default: {
        const unanswered: never = by;
        return unanswered;
      }
    }
  };

  const inspector = createInspectorHost({
    store: {
      getState: () => ({
        tourDocument: ctx.store.getState().tourDocument,
        editorView: view(),
      }),
      draftGate: ctx.store.draftGate,
    },
    inspector: { root: sheet, head, body },
    panels: createArPanels({
      document: doc,
      commands,
      loadPicture: host.loadPicture,
      say,
      changed: draw,
    }),
    pictures: NO_CARD_PICTURES,
    // X leads back to the item's card, from a station to the scene.
    select: (id) => {
      if (id === null) close();
      else ctx.store.dispatch(creatorSelectionActions.selected({ id }));
    },
    say,
    changed: draw,
    edits: commands,
    fallback: answer,
    shown: arInspectorModel,
    previewRadius: (stationId, radiusM) => {
      ctx.store.dispatch(
        creatorSelectionActions.radiusPreviewed({ stationId, radiusM }),
      );
    },
  });

  // --- open, drawn, closed -------------------------------------------------

  /** What was drawn last; null while closed. */
  let drawn: { readonly tour: unknown; readonly selected: string } | null =
    null;
  /** Takes back what an open sheet holds of the page. */
  let letGo: (() => void) | null = null;

  function open(): void {
    setShare(SHEET_SHARE);
    const back = host.outcome.map((element) => {
      const place = doc.createComment("");
      element.replaceWith(place);
      foot.append(element);
      return () => {
        place.replaceWith(element);
      };
    });
    const stopKeyboard =
      doc.defaultView === null
        ? () => undefined
        : watchKeyboard(doc.defaultView, sheet);
    const stopSight = keepInSight(body);
    letGo = () => {
      for (const put of back) put();
      stopKeyboard();
      stopSight();
    };
    inspector.startInspector();
  }

  function shut(): void {
    drawn = null;
    // AR can end under a finger on the edge, whose end then never comes.
    letGoOfEdge();
    // Writes what is still being typed, to the item it was typed for.
    inspector.stopInspector();
    inspector.emptyInspector();
    letGo?.();
    letGo = null;
  }

  function follow(): void {
    const selected = shownSelection();
    if (selected === null) {
      if (drawn !== null) shut();
      return;
    }
    const tour = ctx.store.getState().tourDocument;
    if (drawn?.tour === tour && drawn.selected === selected) return;
    const another = drawn?.selected !== selected;
    if (another) {
      const what = selected.startsWith(STATION_PREFIX)
        ? "station"
        : "selected item";
      sheet.setAttribute("aria-label", `Edit the ${what}`);
    }
    if (drawn === null) open();
    // Before the next line, which may write what is typed and so come here
    // again.
    drawn = { tour, selected };
    inspector.followStore();
    draw();
    if (another) body.scrollTop = 0;
  }

  // --- its height ----------------------------------------------------------

  let share = SHEET_SHARE;
  function setShare(to: number): void {
    share = to;
    sheet.style.setProperty("--ar-sheet-share", String(to));
  }

  let drag: {
    readonly pointer: number;
    /** How far under the sheet's edge the finger took it (px). */
    readonly hold: number;
    readonly before: number;
  } | null = null;
  function letGoOfEdge(): void {
    drag = null;
    delete sheet.dataset["dragging"];
  }
  function endDrag(event: PointerEvent, rest: (from: number) => void): void {
    if (event.pointerId !== drag?.pointer) return;
    const { before } = drag;
    letGoOfEdge();
    rest(before);
  }
  grip.addEventListener("pointerdown", (event) => {
    if (drag !== null) return;
    const { top } = sheet.getBoundingClientRect();
    drag = {
      pointer: event.pointerId,
      hold: event.clientY - top,
      before: share,
    };
    sheet.dataset["dragging"] = "";
    grip.setPointerCapture?.(event.pointerId);
  });
  grip.addEventListener("pointermove", (event) => {
    if (event.pointerId !== drag?.pointer) return;
    // The sheet stands on the lower edge of what is in sight.
    const { bottom } = sheet.getBoundingClientRect();
    if (bottom <= 0) return;
    const to = (bottom - (event.clientY - drag.hold)) / bottom;
    setShare(Math.min(SHEET_LIMITS.max, Math.max(0, to)));
  });
  grip.addEventListener("pointerup", (event) => {
    endDrag(event, () => {
      const rest = sheetRelease(share);
      if (rest === null) close();
      else setShare(rest);
    });
  });
  grip.addEventListener("pointercancel", (event) => {
    endDrag(event, setShare);
  });

  return { follow, holdsText: inspector.holdsText };
}

/** Keeps the field in use in sight inside `scroller` whenever that changes
 *  its height: a keyboard comes, the sheet folds its head away or is
 *  dragged. The call it returns stops that. */
function keepInSight(scroller: HTMLElement): () => void {
  if (typeof ResizeObserver !== "function") return () => undefined;
  const watch = new ResizeObserver(() => {
    const field = scroller.ownerDocument.activeElement;
    if (field instanceof HTMLElement && scroller.contains(field)) {
      field.scrollIntoView({ block: "nearest" });
    }
  });
  watch.observe(scroller);
  return () => {
    watch.disconnect();
  };
}
