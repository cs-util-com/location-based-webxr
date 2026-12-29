/**
 * The inspector, run: drawn from the store, its typed fields committed, its
 * sliders wired and its buttons answered, on whatever page hands it what it
 * needs. The desktop's shell (`editor-shell.ts`) is one such page; it adds
 * the docks, the tree and the 3D view around it. Nothing of those is known
 * here: what a page alone has comes in as an input, and a button that only
 * the page can answer goes to its one `fallback`.
 *
 * A typed field is one edit (`inspector-edits.ts`), committed when the
 * field is left or on Enter, and only when its text changed; Escape puts
 * the tour's value back. A selection that changes with text still typed
 * commits it first, to the selection it was typed for. A text the tour did
 * not take stays in its field, marked, and is not sent again until it or
 * the tour changes.
 *
 * @see inspector-host.ts.md
 */
import type { DraftEditGate } from "../../draft-edit-gate.js";
import {
  freeItemUnsaved,
  manifestToWrite,
  type StationCharacterEdit,
  type TourDocumentState,
} from "../../tour-document.js";
import { STATION_PREFIX } from "../editor-model.js";
import type { EditorViewState } from "../editor-view.js";
import type { KindPanels } from "../kind-panels/kind-panels.js";
import {
  stepWithAnswer,
  stepWithGoto,
  stepWithoutAnswer,
  stepWithRight,
  type StoryStep,
} from "../story-step-edits.js";
import { wireExtentSlider } from "./extent-slider.js";
import { wireFieldSliders } from "./field-sliders.js";
import {
  inspectorEdit,
  type EntryAdvance,
  type InspectorEdit,
} from "./inspector-edits.js";
import { markNotSaved, oneLine } from "./inspector-fields.js";
import { inspectorFileOf } from "./inspector-file.js";
import {
  buildInspector,
  inspectorCrumb,
  type InspectorCode,
  type InspectorModel,
} from "./inspector-model.js";
import {
  fieldOfRow,
  followRow,
  keptRowOf,
  rowGoneWords,
  type KeptRow,
} from "./kept-rows.js";
import { wireRadiusSlider } from "./radius-slider.js";
import type {
  ShellEditCommands,
  TypedEditOutcome,
} from "./shell-edit-commands.js";
import {
  controlName,
  drawInspector,
  focusControl,
  inspectorDrawing,
  pressControl,
} from "./shell-inspector.js";
import type { ShellPictures } from "./shell-pictures.js";
/** A stamp per read-along texts object of the tour document: the reducer
 *  makes a new one on each change of them. */
const timingStamps = new WeakMap<object, string>();
let timingStampCount = 0;
function timingsStampOf(timings: object): string {
  let stamp = timingStamps.get(timings);
  if (stamp === undefined) {
    stamp = String(++timingStampCount);
    timingStamps.set(timings, stamp);
  }
  return stamp;
}

/** An inspector field to type in: a line (an input) or prose (a text
 *  area). */
type TypedField = HTMLInputElement | HTMLTextAreaElement;

/** How far a press may wander and still be one on the control it began on. */
const PRESS_STAYS_PX = 10;

function isTyped(target: EventTarget | null): target is TypedField {
  return (
    target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
  );
}

/** What the tour holds for the field `field` of an item, or for a text of
 *  a station that shows only those, as it is drawn; null for a field whose
 *  value only its draw tells (a station's radius, which is drawn rounded). */
function textNow(model: InspectorModel, field: string): string | null {
  if (model.kind === "stationTexts") {
    if (field === "title") return model.name;
    return field === "description" ? (model.description ?? "") : null;
  }
  if (model.kind !== "item") return null;
  if (field === "title" && model.text !== null) return model.text;
  return model.fields.find(({ name }) => name === field)?.value ?? null;
}

/** Said for a typed text whose field the tour does not have (any more). */
const NO_PLACE_FOR_TEXT =
  "What you typed was not saved: the tour has no place for it any more.";

/** Said for a typed text the page has no command to write. */
const NOT_ON_THIS_PAGE =
  "What you typed was not saved: it cannot be changed on this page.";

/** How long a story's block waits when "After a while" is chosen (s). */
const ENTRY_AUTO_S = 5;

/** A chip of how a story's block moves on, as the page's edit, or null for
 *  another act and for the chip already pressed (`characterChipEdit`). */
function entryAdvanceEdit(
  model: InspectorModel | null,
  act: string,
): { id: string; advance: EntryAdvance } | null {
  const chip = ENTRY_ADVANCE.exec(act);
  if (chip === null || model?.kind !== "storyEntry") return null;
  const [, id = "", mode] = chip;
  if (id !== model.id || mode === model.advance.mode) return null;
  if (mode === "tap") return { id, advance: { mode: "tap" } };
  return mode === "auto"
    ? { id, advance: { mode: "auto", afterS: ENTRY_AUTO_S } }
    : null;
}

/** A chip of how a story's block moves on: its block and its mode. */
const ENTRY_ADVANCE = /^entry-advance:(.+):([^:]+)$/;

/** A step's jump picker: `step-goto:<answer id>`. */
const STEP_GOTO = "step-goto:";

/** A step's Add, an answer's Remove (`step-remove:<answer id>`) or its
 *  right-answer radio (`step-right:<answer id>`) as the whole step it
 *  writes; null for another act, a selection that is no edited step,
 *  and one that changes nothing (the right one ticked again, Add at four,
 *  Remove at two). */
function stepActEdit(
  model: InspectorModel | null,
  act: string,
): StoryStep | null {
  const step = model?.kind === "storyStep" ? model.form?.step : undefined;
  if (step === undefined) return null;
  if (act === "step-add") return stepWithAnswer(step);
  if (act.startsWith("step-remove:")) {
    return stepWithoutAnswer(step, act.slice("step-remove:".length));
  }
  if (act.startsWith("step-right:") && step.kind === "quiz") {
    return stepWithRight(step, act.slice("step-right:".length));
  }
  return null;
}

/** A story character's chip (`character-view:<block>:<view>` or
 *  `character-advance:<block>:<mode>`) as his station's edit, or null for
 *  another act and for the chip already pressed (writing it would be an
 *  undo step that changed nothing). */
function characterChipEdit(
  model: InspectorModel | null,
  act: string,
): StationCharacterEdit | null {
  const chip = CHARACTER_CHIP.exec(act);
  if (chip === null || model?.kind !== "storyEntry") return null;
  const [, what, block, value] = chip as unknown as [
    string,
    "view" | "advance",
    string,
    string,
  ];
  const now = model.block.id === block ? model.block.character : undefined;
  if (now === undefined || now[what] === value) return null;
  if (what === "view") return { block, view: value };
  // Only the two advance chips are drawn: another value is no chip's.
  return value === "tap" || value === "lineEnd"
    ? { block, advance: value }
    : null;
}

/** A story character's chip: its kind, his block and the chip's value. */
const CHARACTER_CHIP = /^character-(view|advance):(.+):([^:]+)$/;

/** The page's view state, as the inspector reads it: the selection, and
 *  what a page without a 3D view or a dock leaves out. */
type InspectorHostView = Pick<EditorViewState, "selected"> &
  Partial<
    Pick<
      EditorViewState,
      | "unlockedStations"
      | "modelFocus"
      | "modelPick"
      | "pointPick"
      | "foldedDocks"
    >
  >;

/** The page's store, as the inspector reads it. */
interface InspectorHostStore {
  getState(): {
    readonly tourDocument: TourDocumentState;
    readonly editorView: InspectorHostView;
  };
  /** Whether the draft question is open: a text refused then is kept
   *  through its answer. */
  readonly draftGate: Pick<DraftEditGate, "holding">;
}

/** A press on a button of the inspector (`data-act`). */
export interface InspectorPress {
  readonly act: string;
  readonly button: HTMLElement;
  /** What it answers for: the page's selection, in a story's open card the
   *  card's step. */
  readonly selected: string | null;
  readonly inCard: boolean;
}

/** The writes of every page that has the inspector. */
type SharedEdits = Pick<
  ShellEditCommands,
  "station" | "text" | "block" | "model" | "scene"
>;
/** The writes of a page on which stories are made, places typed and
 *  viewpoints set. */
type FullEdits = Required<
  Pick<
    ShellEditCommands,
    | "groundItems"
    | "storyTitle"
    | "storyAdvance"
    | "storyStep"
    | "pictureViewpoint"
  >
>;

interface HostInputs {
  readonly store: InspectorHostStore;
  /** The element the inspector is drawn into, its head and its body. */
  readonly inspector: {
    readonly root: HTMLElement;
    readonly head: HTMLElement;
    readonly body: HTMLElement;
  };
  /** The kinds' own parts of it (`kind-panels.ts`), made by the page. */
  readonly panels: KindPanels;
  readonly pictures: ShellPictures;
  /** The page's selection. */
  readonly select: (id: string | null) => void;
  /** A passing line. */
  readonly say: (text: string) => void;
  /** Something of the inspector's own changed: the page draws again. */
  readonly changed: () => void;
  /** The name a file was brought in under, by its asset id; none: a file is
   *  named by its entry. */
  readonly fileNameOf?: (assetId: string) => string | undefined;
  /** Every button the inspector does not answer itself. */
  readonly fallback: (press: InspectorPress) => void;
}

/** What a page with a 3D view, docks and stories has besides. */
interface FullInputs {
  /** Turns the selection by `deg` clockwise; false: not taken. */
  readonly turn: (selection: string, deg: number) => boolean;
  /** The open tour's codes, in the phone's numbering; none given: none. */
  readonly codes: () => readonly InspectorCode[];
  /** The origin a place's metres are counted from; none: the tour's
   *  centre. */
  readonly origin: () => { readonly lat: number; readonly lng: number } | null;
  /** The ground (ellipsoidal m) at a place, null while it is not loaded;
   *  none given: unknown. */
  readonly groundAt: (place: {
    readonly lat: number;
    readonly lon: number;
  }) => number | null;
  /** Shows a station's radius while its slider is dragged (null: the
   *  tour's again); none: only the number follows. */
  readonly previewRadius: (stationId: string, radiusM: number | null) => void;
  /** The story cards open in place (none given: none), and whether a card
   *  goes to its step instead. */
  readonly openCardIds: () => readonly string[];
  readonly drillsNow: () => boolean;
  /** The command in progress (`data-act`); null, or none given: none. */
  readonly waiting: () => string | null;
  /** Another selection: the page lets go what it had open for the one
   *  before, ahead of the typing's commit. */
  readonly selectionLeft: () => void;
}

/** What a page gives the inspector: every write and every part, or, with
 *  `shown`, those it has. `shown` says what it shows instead, so that no
 *  control is drawn for what it cannot write. */
export type InspectorHostDeps = HostInputs &
  (
    | (FullInputs & {
        readonly edits: SharedEdits & FullEdits;
        readonly shown?: undefined;
      })
    | (Partial<FullInputs> & {
        readonly edits: SharedEdits & Partial<FullEdits>;
        /** The part of a selection's model the page shows
         *  (`ar-inspector-model.ts`); null: nothing. Such a page has no
         *  docks: no fold is drawn, and no way back to a list. */
        readonly shown: (model: InspectorModel | null) => InspectorModel | null;
      })
  );

export interface InspectorHost {
  /** What the inspector shows for a selection; null: nothing. */
  readonly inspectorModel: (ui: InspectorHostView) => InspectorModel | null;
  /** Draws `model`; one that changes nothing is skipped. */
  readonly drawFromStore: (model: InspectorModel | null) => void;
  /** The parts unfolded, as one value that changes with them. */
  readonly unfolded: () => string;
  /** The page's store changed. */
  readonly followStore: () => void;
  /** The inspector comes into use, and goes out of it. */
  readonly startInspector: () => void;
  readonly stopInspector: () => void;
  /** Nothing shown, no picture asked for. */
  readonly emptyInspector: () => void;
  /** Writes the typing not yet in the tour. */
  readonly flushTyping: () => void;
  /** Whether a field is being typed in now. */
  readonly isTyping: () => boolean;
  /** Whether a text stands in it, shown or kept, that the tour does not
   *  hold. */
  readonly holdsText: () => boolean;
}

export function createInspectorHost(deps: InspectorHostDeps): InspectorHost {
  const {
    store,
    inspector,
    panels,
    pictures,
    turn,
    changed,
    fallback,
    codes = () => [],
    origin = () => null,
    waiting = () => null,
    drillsNow = () => false,
    shown = (model) => model,
  } = deps;
  const state = () => store.getState();
  const manifest = () => manifestToWrite(state().tourDocument);

  let positionOpen = false;

  /** A station's Contents unfolded: kept from one station to the next. */
  let contentsOpen = true;
  /** The parts unfolded, as one value: a draw sees a change of it. */
  const unfolded = (): string => JSON.stringify([positionOpen, contentsOpen]);

  const inspectorModel = (ui: InspectorHostView): InspectorModel | null => {
    // Nothing to show: no tour built for it (the readout asks 5 times a
    // second).
    if (ui.selected === null) return null;
    const tour = manifest();
    const built = buildInspector({
      // What the view holds of it: the unlocked, the picked, the focused.
      ...ui,
      stations: tour?.stations ?? [],
      assets: tour?.assets ?? [],
      codes: codes(),
      origin: origin(),
      ...(deps.groundAt === undefined ? {} : { groundAt: deps.groundAt }),
      timingsStamp: timingsStampOf(state().tourDocument.timings),
      selectedFileUnsaved: freeItemUnsaved(state().tourDocument, ui.selected),
      openCards: deps.openCardIds?.() ?? [],
    });
    const file = inspectorFileOf(
      ui.selected,
      tour?.stations ?? [],
      tour?.assets ?? [],
      deps.fileNameOf,
    );
    const model =
      built?.kind === "item" && built.longText !== null
        ? {
            ...built,
            longText: {
              ...built.longText,
              tour: state().tourDocument.generation,
            },
          }
        : built;
    return shown(model === null || file === null ? model : { ...model, file });
  };

  /** A page that shows a part of the inspector has no docks. */
  const dockless = deps.shown !== undefined;
  /** Where `selected` stands, without a level the page shows nothing for
   *  (the whole tour is a list beside docks): going there would leave the
   *  creator with no inspector. */
  const crumbOf = (selected: string | null) => {
    const crumb = inspectorCrumb({
      selected,
      stations: manifest()?.stations ?? [],
      codes: codes(),
    });
    if (!dockless) return crumb;
    return crumb.filter(
      ({ select }) =>
        select === selected ||
        (select !== null &&
          inspectorModel({ ...state().editorView, selected: select }) !== null),
    );
  };

  /** The inspector drawn from the store and the ground now (a draw that
   *  changes nothing is skipped): also each readout tick, so the ground
   *  arriving shows. */
  const drawFromStore = (model: InspectorModel | null) => {
    // Only for a selection shown: nothing selected builds no tour.
    const crumb = model === null ? [] : crumbOf(state().editorView.selected);
    drawInspector(
      inspector,
      model,
      {
        folded:
          !dockless && (state().editorView.foldedDocks?.inspector ?? false),
        dockless,
        positionOpen,
        contentsOpen,
        busy: waiting(),
        drill: drillsNow(),
        // The selection alone is no way up.
        ...(crumb.length < 2 ? {} : { crumb }),
      },
      pictures,
      panels.sync(model),
    );
    showKept();
  };

  // --- the inspector's fields and commands ---------------------------------

  const radius = wireRadiusSlider({
    root: inspector.root,
    // Read on every step of a drag: the manifest's station, not a whole
    // inspector built.
    station: () => {
      const selected = state().editorView.selected;
      if (selected?.startsWith(STATION_PREFIX) !== true) return null;
      const id = selected.slice(STATION_PREFIX.length);
      const station = manifest()?.stations.find((s) => s.id === id);
      return station === undefined
        ? null
        : { id, radiusM: station.foundRadiusM };
    },
    preview: (id, radiusM) => deps.previewRadius?.(id, radiusM),
    write: (id, foundRadiusM) => {
      deps.edits.station(id, { foundRadiusM });
    },
  });
  // A block's sliders write as their number would be typed: one edit.
  const fieldSliders = wireFieldSliders({
    root: inspector.root,
    selected: () => state().editorView.selected,
    write: (box, text) => {
      box.value = text;
      commitField(box, answersFor(box).selected);
    },
  });

  const extentSlider = wireExtentSlider({
    root: inspector.root,
    // Read once, at a drag's start.
    item: () => {
      const ui = state().editorView;
      const model = inspectorModel(ui);
      return ui.selected !== null &&
        model?.kind === "item" &&
        model.extent !== null
        ? { id: ui.selected, value: model.extent.value }
        : null;
    },
    write: (id, value) => {
      deps.edits.scene({ kind: "extent", ref: { kind: "block", id }, value });
    },
  });

  /** The inspector's field that has the focus, with text typed and not
   *  yet committed; null for none. */
  const typedField = (): TypedField | null => {
    const active = document.activeElement;
    return isTyped(active) &&
      active.dataset["field"] !== undefined &&
      inspector.root.contains(active) &&
      !active.readOnly &&
      active.value !== active.defaultValue
      ? active
      : null;
  };

  /** The texts typed into the inspector's fields that the tour did not
   *  take, by `keptKey`: each stands in its field, not entered, until the
   *  tour's value is another one than it was typed over (`base`). Null
   *  while the draft question is open: a text typed just before it came up
   *  stays through the change its answer makes. */
  const kept = new Map<
    string,
    {
      readonly value: string;
      readonly base: string | null;
      /** The note's or section's row it was typed for (`kept-rows.ts`);
       *  null for a field of the item itself. */
      readonly row: KeptRow | null;
    }
  >();
  const keptKey = (selected: string | null, field: string): string =>
    JSON.stringify([state().tourDocument.generation, selected, field]);
  /** `base` as a kept text remembers it (`kept`). */
  const baseNow = (base: string): string | null =>
    store.draftGate.holding() ? null : base;
  /** The kept texts of a model's notes and sections after their rows: a
   *  field names one by its place in the list, which is another one's once a
   *  row above is deleted. One whose row is gone is said to be, and given
   *  up. */
  const followKept = () => {
    if ([...kept.values()].every(({ row }) => row === null)) return;
    const stations = manifest()?.stations ?? [];
    const texts = [...kept];
    kept.clear();
    const gone: KeptRow[] = [];
    for (const [key, text] of texts) {
      const { row } = text;
      const ofTour =
        row !== null && key === keptKey(row.selected, fieldOfRow(row));
      if (!ofTour) {
        kept.set(key, text);
        continue;
      }
      const now = followRow(stations, row);
      if (now === null) gone.push(row);
      else if (now === "elsewhere") kept.set(key, text);
      else {
        const to = keptKey(now.selected, fieldOfRow(now));
        kept.set(to, { ...text, row: now });
      }
    }
    for (const row of gone) deps.say(rowGoneWords(row));
  };
  /** The fields `showKept` has looked at: a text is put in once a draw, so
   *  one typed back to the tour's value stays so. */
  const looked = new WeakSet<Element>();
  /** The kept texts put into the fields drawn for them; never over one
   *  being typed. A field whose value is another one by now shows
   *  that. */
  const showKept = () => {
    for (const input of inspector.root.querySelectorAll("[data-field]")) {
      if (!isTyped(input) || looked.has(input)) continue;
      looked.add(input);
      if (input.value !== input.defaultValue) continue;
      const field = input.dataset["field"] ?? "";
      const key = keptKey(answersFor(input).selected, field);
      const text = kept.get(key);
      if (text === undefined) continue;
      const base = input.defaultValue;
      if (text.base !== null && text.base !== base) {
        kept.delete(key);
        continue;
      }
      kept.set(key, { ...text, base: baseNow(base) });
      input.value = text.value;
    }
    markKept();
  };
  /** Each field that shows a text the tour does not hold says so. */
  const markKept = () => {
    for (const input of inspector.root.querySelectorAll("[data-field]")) {
      if (!isTyped(input)) continue;
      const field = input.dataset["field"] ?? "";
      const text = kept.get(keptKey(answersFor(input).selected, field));
      markNotSaved(
        input,
        text !== undefined && input.value !== input.defaultValue,
      );
    }
  };
  /** Whether a text of this tour stands in a field, shown or not, that the
   *  tour does not hold. Not one of an item that is gone, nor one that the
   *  next draw gives up because the tour's value is another one by now. */
  const holdsUnsaved = (): boolean => {
    const { generation } = state().tourDocument;
    const modelOf = (selected: string) =>
      inspectorModel({ ...state().editorView, selected });
    for (const [key, { base }] of kept) {
      const [tour, selected, field] = JSON.parse(key) as [
        number,
        string,
        string,
      ];
      if (tour !== generation) continue;
      const model = modelOf(selected);
      if (model === null) continue;
      const now = textNow(model, field);
      if (base === null || now === null || oneLine(now) === oneLine(base)) {
        return true;
      }
    }
    return panels.unsaved(generation).some((id) => modelOf(id) !== null);
  };

  /** Whether a field is being typed in now, and whether a text stands in
   *  the inspector that the tour does not hold (`EditorShell`). */
  const isTyping = (): boolean => typedField() !== null;
  const holdsText = (): boolean => isTyping() || holdsUnsaved();

  /** `input`'s text written as the edit it types for `selected`: one
   *  undo step. The field shows the tour's value again first, so a draw
   *  the edit causes carries nothing over, and a value that is no number
   *  leaves the tour's value showing. A text the page refuses (over its
   *  cap) is put back in the field and kept for its next draws (`kept`), so
   *  the typing is not lost. When another item was picked, the field is
   *  taken over by that item's draw: the text is only kept then. The text
   *  put back is not sent again until it or the tour changes: Enter and
   *  then leaving the field would otherwise say the same refusal twice. */
  let lastRefused: {
    readonly typing: string;
    readonly tour: TourDocumentState;
  } | null = null;
  const commitField = (input: TypedField, selected: string | null) => {
    writeField(input, selected);
    markKept();
  };
  /** An edit this page has no command for: `shown` leaves its field out,
   *  so this is said only when the two disagree. */
  const notHere = (): TypedEditOutcome => {
    deps.say(NOT_ON_THIS_PAGE);
    return "refused";
  };
  /** `edit` written by the page's command for its kind. A kind the inspector
   *  gains does not compile before it is answered here. */
  const send = (edit: InspectorEdit): TypedEditOutcome => {
    const { edits } = deps;
    switch (edit.kind) {
      case "none":
        return "written";
      case "invalid":
        // Said, and the tour's value shows again: nothing is kept.
        deps.say(edit.reason);
        return "written";
      case "nowhere":
        deps.say(NO_PLACE_FOR_TEXT);
        return "refused";
      case "station":
        return edits.station(edit.stationId, edit.edit);
      case "text":
        return edits.text(edit.id, edit.text);
      case "block":
        return edits.block(edit.id, edit.field, edit.value);
      case "model":
        return edits.model(edit.id, edit.edit);
      case "scene":
        return edits.scene(edit.edit);
      case "story-title":
        return edits.storyTitle === undefined
          ? notHere()
          : edits.storyTitle(edit.id, edit.title);
      case "story-advance":
        return edits.storyAdvance === undefined
          ? notHere()
          : edits.storyAdvance(edit.id, edit.advance);
      case "story-step":
        return edits.storyStep === undefined
          ? notHere()
          : edits.storyStep(edit.step);
      case "turn":
        // The page answers whether it took the turn.
        if (turn === undefined) return notHere();
        return turn(edit.selection, edit.deg) ? "written" : "refused";
      case "height":
        return edits.groundItems === undefined
          ? notHere()
          : edits.groundItems([{ id: edit.id, alt: edit.alt, byHand: true }]);
      case "viewpoint":
        return edits.pictureViewpoint === undefined
          ? notHere()
          : edits.pictureViewpoint(edit.id, edit.viewpoint);
      default: {
        const unanswered: never = edit;
        return unanswered;
      }
    }
  };
  const writeField = (input: TypedField, selected: string | null) => {
    const value = input.value;
    const field = input.dataset["field"] ?? "";
    const key = keptKey(selected, field);
    if (value === input.defaultValue) {
      // Typed back to the tour's value: nothing is left to enter.
      kept.delete(key);
    }
    if (selected === null || value === input.defaultValue || input.readOnly) {
      return;
    }
    const typing = JSON.stringify([selected, field, value]);
    if (
      typing === lastRefused?.typing &&
      lastRefused.tour === state().tourDocument &&
      kept.has(key)
    ) {
      return;
    }
    lastRefused = null;
    kept.delete(key);
    input.value = input.defaultValue;
    const stations = manifest()?.stations ?? [];
    const row = keptRowOf(stations, selected, field);
    const edit = inspectorEdit({
      selected,
      stations,
      origin: origin(),
      field,
      value,
    });
    const outcome = send(edit);
    if (outcome === "refused") {
      if (answersFor(input).selected === selected) input.value = value;
      kept.set(key, { value, base: baseNow(input.defaultValue), row });
      // One refused for the draft question may be entered once it is
      // answered, on the same tour.
      if (!store.draftGate.holding()) {
        lastRefused = { typing, tour: state().tourDocument };
      }
    }
  };

  /** The selection the typing in the fields is for. */
  let lastSelected: string | null = null;
  /** The store changed. With another selection, text still typed is
   *  committed first, to the selection it was typed for. */
  const followStore = () => {
    followKept();
    const { selected } = state().editorView;
    if (selected === lastSelected) return;
    const was = lastSelected;
    lastSelected = selected;
    deps.selectionLeft?.();
    positionOpen = false;
    cancelSliders();
    const pending = typedField();
    if (pending !== null) commitField(pending, cardOf(pending) ?? was);
    panels.flush();
  };
  /** A drag of any slider ended, nothing written. */
  const cancelSliders = () => {
    radius.cancel();
    fieldSliders.cancel();
    extentSlider.cancel();
  };
  /** The typing not yet in the tour written now. */
  const flushTyping = () => {
    const pending = typedField();
    if (pending !== null) {
      commitField(pending, cardOf(pending) ?? lastSelected);
    }
    panels.flush();
  };
  /** The inspector comes into use: the selection it starts from, and the
   *  texts kept after the edits made meanwhile. */
  const startInspector = () => {
    lastSelected = state().editorView.selected;
    followKept();
  };
  /** The inspector goes out of use: no drag goes on, the typing is written
   *  and no kind's panel follows a selection. */
  const stopInspector = () => {
    cancelSliders();
    flushTyping();
    panels.sync(null);
  };
  /** The inspector emptied, its pictures no longer asked for. */
  const emptyInspector = () => {
    drawInspector(
      inspector,
      null,
      { folded: false, positionOpen: false },
      pictures,
    );
  };

  /** The step of the story card a control stands in (`data-card`);
   *  undefined outside of one. */
  const cardOf = (target: EventTarget | null): string | undefined =>
    target instanceof Element
      ? target.closest<HTMLElement>("[data-card]")?.dataset["card"]
      : undefined;
  /** The selection a control inside the inspector answers for: its
   *  story card's step, else the selection. */
  const answersFor = (target: EventTarget | null): InspectorHostView => {
    const card = cardOf(target);
    const ui = state().editorView;
    return card === undefined ? ui : { ...ui, selected: card };
  };
  /** A quiz's radios back on the tour's right answer, once its page
   *  refused another one: nothing is drawn again then. */
  const showRight = (model: InspectorModel | null) => {
    if (model?.kind !== "storyStep") return;
    const right = model.form?.answers.find((answer) => answer.right);
    for (const radio of inspector.root.querySelectorAll<HTMLInputElement>(
      'input[type="radio"]',
    )) {
      if (
        radio.name === `right-${model.id}` &&
        radio.dataset["act"] === `step-right:${right?.id ?? ""}`
      ) {
        radio.checked = true;
      }
    }
  };
  /** A button that writes one of the page's edits: a station's card
   *  picture, a story character's chip, how a story's block moves on, a
   *  step's answers. False for another button. */
  const editAct = (act: string, ui: InspectorHostView): boolean => {
    const model = inspectorModel(ui);
    if (act.startsWith("image:") && model?.kind === "station") {
      const image = act.slice("image:".length);
      if (model.imageId !== image && ui.selected !== null) {
        deps.edits.station(ui.selected.slice(STATION_PREFIX.length), { image });
      }
      return true;
    }
    const edit = characterChipEdit(model, act);
    if (edit !== null && model?.kind === "storyEntry") {
      deps.edits.station(model.stationId, { character: edit });
      return true;
    }
    const advance = entryAdvanceEdit(model, act);
    if (advance !== null && deps.edits.storyAdvance !== undefined) {
      deps.edits.storyAdvance(advance.id, advance.advance);
      return true;
    }
    const step = stepActEdit(model, act);
    if (step === null || deps.edits.storyStep === undefined) return false;
    if (deps.edits.storyStep(step) === "refused") showRight(model);
    return true;
  };
  inspector.root.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLElement>("[data-act]");
    const act = button?.dataset["act"];
    if (button === null || act === undefined) return;
    // Inside an open card every command is the card's step's.
    const ui = answersFor(event.target);
    const inCard = cardOf(event.target) !== undefined;
    const { selected } = ui;
    if (selected !== null && panels.act(act, inspectorModel(ui), selected)) {
      changed();
      return;
    }
    if (act === "close") {
      deps.select(null);
      return;
    }
    if (act === "back" || act.startsWith("nav:")) {
      // Back goes one level up (the crumb's last-but-one part); a crumb
      // part goes to its level. The whole tour is the page's list.
      const to =
        act === "back"
          ? (crumbOf(selected).at(-2)?.select ?? null)
          : act.slice("nav:".length) || null;
      if (to !== null) {
        deps.select(to);
        return;
      }
    }
    if (act === "position") {
      positionOpen = !positionOpen;
      changed();
      return;
    }
    if (act === "contents") {
      contentsOpen = !contentsOpen;
      changed();
      return;
    }
    if (editAct(act, ui)) return;
    fallback({ act, button, selected, inCard });
  });

  // A press takes the focus from the field being typed in, which commits it
  // and draws the inspector again before the button comes up: the control
  // under the finger is another element by then, or stands elsewhere, and
  // the browser sends no click. The press then counts for the control drawn
  // under the same name, unless it was moved away or the selection changed.
  let release: ((up: MouseEvent) => void) | null = null;
  inspector.root.addEventListener("mousedown", (down) => {
    // One whose end never came (a long press the browser took) is over.
    if (release !== null)
      document.removeEventListener("mouseup", release, true);
    release = null;
    if (down.button !== 0 || !(down.target instanceof Element)) return;
    const control = down.target.closest<HTMLElement>("[data-act]");
    const name = controlName(inspector.root, control);
    if (control === null || name === null) return;
    const { selected } = state().editorView;
    release = (up) => {
      const stayed =
        Math.hypot(up.clientX - down.clientX, up.clientY - down.clientY) <=
        PRESS_STAYS_PX;
      const clicked =
        up.target instanceof Node &&
        control.isConnected &&
        control.contains(up.target);
      if (stayed && !clicked && state().editorView.selected === selected) {
        pressControl(inspector.root, name);
      }
    };
    document.addEventListener("mouseup", release, {
      once: true,
      capture: true,
    });
  });

  // A field is committed when it is left (and a line on Enter). One a
  // draw takes out of the page is not "left": the browser fires its
  // focusout during the draw, which carries the typed text over to the
  // field drawn again. The commit draws the inspector at once, which takes
  // the control the focus is moving to out of the page too, and Chromium
  // then drops the focus to the page: it goes to that control as drawn
  // again, found by its name.
  let tabPressed = false;
  inspector.root.addEventListener("focusout", (event) => {
    const tabbed = tabPressed;
    tabPressed = false;
    const input = event.target;
    // Only a field drawn under its name: a long text's writer and its link
    // line keep their own text and write it themselves.
    if (
      isTyped(input) &&
      input.dataset["field"] !== undefined &&
      inspector.root.contains(input) &&
      !inspectorDrawing(inspector.root)
    ) {
      const next = controlName(inspector.root, event.relatedTarget);
      commitField(input, answersFor(input).selected);
      focusControl(inspector.root, next, tabbed);
    }
  });
  // A step's jump picker (`step-goto:<answer id>`) and its right-answer
  // radio (`step-right:<answer id>`, answered on its click): each writes
  // the whole step; the control drawn again keeps the focus.
  inspector.root.addEventListener("change", (event) => {
    const pick = event.target;
    if (!(pick instanceof HTMLSelectElement)) return;
    const act = pick.dataset["act"];
    if (act?.startsWith(STEP_GOTO) !== true) return;
    const model = inspectorModel(answersFor(pick));
    const step = model?.kind === "storyStep" ? model.form?.step : undefined;
    if (step?.kind !== "choice") return;
    const answer = act.slice(STEP_GOTO.length);
    const edited = stepWithGoto(step, answer, pick.value);
    if (edited !== null && deps.edits.storyStep?.(edited) === "refused") {
      // Nothing is drawn again: the picker goes back to the tour's way.
      const { answers = [] } =
        (model?.kind === "storyStep" ? model.form : null) ?? {};
      pick.value = answers.find((a) => a.id === answer)?.way ?? "";
    }
    focusControl(inspector.root, `[data-act="${act}"]`);
  });

  inspector.root.addEventListener("keydown", (event) => {
    const input = event.target;
    if (!isTyped(input) || input.dataset["field"] === undefined) return;
    if (event.key === "Tab") tabPressed = true;
    // Enter keeps a line; in prose (a text area) it starts a new line.
    if (
      event.key === "Enter" &&
      !event.isComposing &&
      input instanceof HTMLInputElement
    ) {
      event.preventDefault();
      commitField(input, answersFor(input).selected);
    } else if (event.key === "Escape" && input.value !== input.defaultValue) {
      // The tour's value back; the next Escape is the page's again.
      event.preventDefault();
      event.stopPropagation();
      input.value = input.defaultValue;
      kept.delete(keptKey(answersFor(input).selected, input.dataset["field"]));
      markKept();
    }
  });
  // A text typed back to the tour's is saved again at once.
  inspector.root.addEventListener("input", () => {
    if (kept.size > 0) markKept();
  });

  return {
    inspectorModel,
    drawFromStore,
    unfolded,
    followStore,
    startInspector,
    stopInspector,
    emptyInspector,
    flushTyping,
    isTyping,
    holdsText,
  };
}
