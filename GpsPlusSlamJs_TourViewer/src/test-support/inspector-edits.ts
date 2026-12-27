/**
 * Test-only: the inspector's edits as data, driven through the AR page's
 * commands (`ar-edit/ar-edit-commands.ts`) and through the desktop
 * editor's session, each on its own store over the same tour
 * (`inspectorTour`). Used by the parity contract
 * (`tour-document-parity.test.ts`).
 */
import {
  TOUR_BLOCK_TEXT_RULES,
  TOUR_MODEL_ANIMATION_RULES,
  TOUR_MODEL_NOTE_RULES,
  TOUR_MODEL_SECTION_RULES,
  type TourBlockKind,
  type TourTextRule,
} from "gps-plus-slam-app-framework/ar/tour-blocks";
import {
  TOUR_DESCRIPTION_MAX_CHARS,
  TOUR_TITLE_MAX_CHARS,
} from "gps-plus-slam-app-framework/ar/tour-details";
import { serializeTourManifest } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { packFilesAsZip } from "gps-plus-slam-app-framework/storage";

import {
  createArEditCommands,
  type ArEditReport,
} from "../ar-edit/ar-edit-commands.js";
import type { DraftGateMode } from "../draft-edit-gate.js";
import { createEditorSession } from "../editor/editor-session.js";
import type { ModelEdit } from "../editor/model-edits.js";
import type { FieldSpec } from "../kinds/edit-kinds.js";
import {
  STATION_RADIUS_MAX_M,
  STATION_RADIUS_MIN_M,
} from "../station-geometry.js";
import {
  selectTourDocument,
  type StationEdit,
  type TourDocumentState,
} from "../tour-document.js";
import { selectTourDraft, tourDraftActions } from "../tour-draft-slice.js";
import { openTourFile, type TourSession } from "../tour-session.js";
import { createTourViewerSession } from "../tour-viewer-session.js";
import { editorStore } from "./editor-store.js";
import { inspectorTour } from "./inspector-tour.js";

/** One edit of the inspector, by the command that takes it. */
export type InspectorEdit =
  | { readonly command: "text"; readonly id: string; readonly text: string }
  | {
      readonly command: "block";
      readonly id: string;
      readonly field: string;
      readonly value: string;
    }
  | { readonly command: "view"; readonly id: string; readonly view: string }
  | {
      readonly command: "pictureTag";
      readonly id: string;
      readonly shown: boolean;
    }
  | {
      readonly command: "model";
      readonly id: string;
      readonly edit: ModelEdit;
    }
  | { readonly command: "scene"; readonly id: string; readonly value: number }
  | {
      readonly command: "station";
      readonly id: string;
      readonly edit: StationEdit;
    };

/** What a page made of an edit: `reason` is what the creator reads. */
interface EditOutcome {
  readonly kind: "written" | "unchanged" | "refused";
  readonly reason?: string;
}

/** One page: an edit, and the tour document it leaves. */
interface InspectorPage {
  make(edit: InspectorEdit): EditOutcome;
  document(): TourDocumentState;
  /** A draft of the tour is found: its question is open. */
  ask(): void;
  /** The question is answered with "Delete it". */
  answer(): void;
}

/** The tour with an id of its own: a page's open mints a random one for a
 *  tour without. */
const TOUR = { ...inspectorTour(), tourId: "0123456789abcdef".repeat(2) };

/** The tour's file as the desktop's session holds it: no edit here reads
 *  it, so one serves every page. */
export async function inspectorFile(): Promise<TourSession> {
  const zip = await packFilesAsZip([
    { path: "tour.json", data: serializeTourManifest(TOUR) },
  ]);
  return openTourFile(new File([zip], "tour.zip", { type: "application/zip" }));
}

/** `state` without the count of opens, which is the page's: the phone's
 *  store opens once more, with no tour. */
function comparable(state: TourDocumentState): TourDocumentState {
  return { ...state, generation: 0 };
}

/** The draft question of the page of `store`, asked and answered as the
 *  page does it. `mode` is what becomes of its edits meanwhile. */
function question(
  store: ReturnType<typeof editorStore>,
  mode: DraftGateMode,
): Pick<InspectorPage, "ask" | "answer"> {
  const generation = () => selectTourDraft(store.getState()).generation;
  return {
    ask() {
      store.dispatch(tourDraftActions.readStarted());
      store.draftGate.hold(() => undefined, mode);
      store.dispatch(
        tourDraftActions.found({ generation: generation(), text: "Found" }),
      );
    },
    answer() {
      store.dispatch(
        tourDraftActions.deleteStarted({ generation: generation() }),
      );
      store.dispatch(
        tourDraftActions.deleteEnded({
          generation: generation(),
          landed: true,
        }),
      );
      store.draftGate.release();
    },
  };
}

function arPage(): InspectorPage {
  const store = editorStore();
  const ctx = createTourViewerSession(store);
  ctx.tourDocument.open(TOUR);
  let reports: ArEditReport[] = [];
  const commands = createArEditCommands({
    ctx,
    log: () => undefined,
    report: (report) => {
      reports.push(report);
    },
    written: (writes) => writes,
    changed: () => undefined,
    pictureKept: () => Promise.resolve(true),
  });
  const run = (edit: InspectorEdit): unknown => {
    switch (edit.command) {
      case "text":
        return commands.text(edit.id, edit.text);
      case "block":
        return commands.block(edit.id, edit.field, edit.value);
      case "view":
        return commands.view(edit.id, edit.view);
      case "pictureTag":
        return commands.pictureTag(edit.id, edit.shown);
      case "model":
        return commands.model(edit.id, edit.edit);
      case "station":
        return commands.station(edit.id, edit.edit);
      case "scene":
        return commands.scene({
          kind: "extent",
          ref: { kind: "block", id: edit.id },
          value: edit.value,
        });
    }
  };
  return {
    make(edit) {
      reports = [];
      run(edit);
      // What the edit came to is said at once; its backup's end comes later.
      const said = reports[0];
      if (said === undefined) throw new Error("the AR page said nothing");
      if (said.kind === "refused") {
        return { kind: "refused", reason: said.text };
      }
      return { kind: said.kind === "unchanged" ? "unchanged" : "written" };
    },
    document: () => comparable(ctx.tourDocument.state()),
    ...question(store, "wait"),
  };
}

function desktopPage(file: TourSession): InspectorPage {
  const store = editorStore();
  const session = createEditorSession({
    session: file,
    manifest: TOUR,
    levels: new Map(),
    store,
  });
  const run = (edit: InspectorEdit) => {
    switch (edit.command) {
      case "text":
        return session.editText(edit.id, edit.text);
      case "block":
        return session.editBlockField(edit.id, edit.field, edit.value);
      case "view":
        return session.editBlockView(edit.id, edit.view);
      case "pictureTag":
        return session.editPictureTag(edit.id, edit.shown);
      // The tour's models were not placed in this session, so their view is
      // the creator's here (`explicitView`), as it is in AR.
      case "model":
        return session.editModel(edit.id, edit.edit);
      case "station":
        return session.editStation(edit.id, edit.edit);
      case "scene":
        return session.setExtent(edit.id, edit.value);
    }
  };
  return {
    make(edit) {
      const out = run(edit);
      if (out.kind === "refused") {
        return { kind: "refused", reason: out.reason };
      }
      return { kind: out.kind === "unchanged" ? "unchanged" : "written" };
    },
    document: () => comparable(selectTourDocument(store.getState())),
    ...question(store, "refuse"),
  };
}

/** Both pages over the same tour. */
export function inspectorPages(file: TourSession): {
  readonly ar: InspectorPage;
  readonly desktop: InspectorPage;
} {
  return { ar: arPage(), desktop: desktopPage(file) };
}

/** Texts at the edges of the cap `max`: one that fits, none, blank, at the
 *  cap and over it (in characters, and in UTF-16 units), and one whose
 *  accents are written as letters of their own (not NFC), beside the same
 *  text in NFC. */
export function textsAt(max: number): string[] {
  return [
    "A new text",
    "x".repeat(max),
    "x".repeat(max + 1),
    "\u{1F600}".repeat(max),
    "Cafe\u0301 ",
    "Caf\u00e9",
    "e\u0301".repeat(max),
    "   ",
    "",
  ];
}

/** The cap of the text `field` of `kind`. */
export function capOf(kind: TourBlockKind, field: string): number {
  const rules = TOUR_BLOCK_TEXT_RULES[kind] as Readonly<
    Record<string, TourTextRule | undefined>
  >;
  const rule = rules[field];
  if (rule === undefined) throw new Error(`no cap for ${kind}.${field}`);
  return rule.max;
}

/** What to type into the field `spec` of `kind`: values it takes, its
 *  edges and values it refuses. */
export function valuesOf(kind: TourBlockKind, spec: FieldSpec): string[] {
  if (spec.number !== undefined) {
    const { min, max } = spec.number;
    return [
      String((min + max) / 2),
      String(min),
      String(max),
      String(min - 1),
      String(max + 1),
      "a lot",
      "",
    ];
  }
  if (spec.flag !== undefined) return ["true", "true", ""];
  if (spec.colour !== undefined) return ["#AABBCC", "#aabbcc", "red", ""];
  if (spec.typed === "point")
    return ["1 2 3", "1 2,5 3", "100001 0 0", "1", ""];
  if (spec.typed === "tag") return ["pt-BR", "not a tag", ""];
  if (spec.choice !== undefined) {
    return [...spec.choice.values.map((v) => v.value), "none of them", ""];
  }
  return textsAt(capOf(kind, spec.name));
}

/** The kinds of the tour's story blocks: `story-<kind>`, all of them. */
export const STORY_KINDS = [
  "shortText",
  "longText",
  "audio",
  "character",
  "picture",
  "video",
  "model",
] as const satisfies readonly TourBlockKind[];

const SPOT = {
  position: [0.5, 1, 0] as [number, number, number],
  normal: [0, 0, 1] as [number, number, number],
};
/** A direction of no length: no spot the format takes. */
const NO_SPOT = { ...SPOT, normal: [0, 0, 0] as [number, number, number] };

/** Every edit of a model, taken and refused. */
export const MODEL_EDITS: readonly ModelEdit[] = [
  { kind: "note-add", at: SPOT },
  { kind: "note-add", at: NO_SPOT },
  ...textsAt(TOUR_MODEL_NOTE_RULES.title.max).map(
    (value) =>
      ({ kind: "note-text", index: 0, field: "title", value }) as const,
  ),
  ...textsAt(TOUR_MODEL_NOTE_RULES.text.max).map(
    (value) => ({ kind: "note-text", index: 1, field: "text", value }) as const,
  ),
  { kind: "note-text", index: 9, field: "text", value: "x" },
  { kind: "note-place", index: 0, at: SPOT },
  { kind: "note-place", index: 0, at: NO_SPOT },
  { kind: "note-place", index: -1, at: SPOT },
  { kind: "section-add", at: SPOT },
  { kind: "section-add", at: NO_SPOT },
  ...textsAt(TOUR_MODEL_SECTION_RULES.name.max).map(
    (value) => ({ kind: "section-name", index: 0, value }) as const,
  ),
  { kind: "section-place", index: 0, at: SPOT },
  { kind: "section-place", index: 9, at: SPOT },
  { kind: "section-delete", index: 1 },
  { kind: "section-delete", index: 9 },
  ...textsAt(TOUR_MODEL_ANIMATION_RULES.name.max).map(
    (name) => ({ kind: "animation", name, autoplay: true }) as const,
  ),
  { kind: "note-delete", index: 9 },
  { kind: "view", view: "nowhere" },
  { kind: "view", view: "hotspots" },
  { kind: "note-delete", index: 1 },
];

/** The story's choice as the tour has it. */
const CHOICE: NonNullable<StationEdit["storyStep"]> = {
  id: "choice",
  kind: "choice",
  prompt: "Left or right?",
  options: [
    { id: "l", label: "Left" },
    { id: "r", label: "Right" },
  ],
};

/** Every edit of a station that is not a pose, taken and refused. */
export const STATION_EDITS: readonly StationEdit[] = [
  ...textsAt(TOUR_TITLE_MAX_CHARS).map((title) => ({ title })),
  { title: "The gate" },
  { title: null },
  ...textsAt(TOUR_DESCRIPTION_MAX_CHARS).map((description) => ({
    description,
  })),
  { description: null },
  ...[
    STATION_RADIUS_MIN_M,
    STATION_RADIUS_MAX_M,
    STATION_RADIUS_MIN_M / 2,
    STATION_RADIUS_MAX_M + 1,
    Number.NaN,
  ].map((foundRadiusM) => ({ foundRadiusM })),
  { image: "cut" },
  { image: "sound" },
  { image: null },
  { character: { block: "story-character", view: "card" } },
  { character: { block: "story-character", advance: "lineEnd" } },
  { character: { block: "story-character", view: "nowhere" } },
  { storyText: { block: "story-longText", field: "title", value: "New" } },
  {
    storyText: {
      block: "story-longText",
      field: "title",
      value: "x".repeat(capOf("longText", "title") + 1),
    },
  },
  {
    storyAdvance: {
      block: "story-longText",
      advance: { mode: "auto", afterS: 5 },
    },
  },
  {
    storyAdvance: {
      block: "story-longText",
      advance: { mode: "auto", afterS: 0 },
    },
  },
  { storyFile: { block: "story-audio", asset: "voice" } },
  { storyFile: { block: "story-audio", asset: "mesh" } },
  { storyStep: { ...CHOICE, prompt: "Up or down?" } },
  { storyStep: { ...CHOICE, prompt: "" } },
];
