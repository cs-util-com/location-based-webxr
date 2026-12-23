/**
 * Test-only: the desktop editor's edits that can wait together for the
 * draft question (`draft-edit-gate.ts`), one of each kind, and a session to
 * make them in with the question's answers. The pairs
 * (`editor-session-waiting-edits.test.ts`) and the random runs
 * (`editor-session-waiting-edits.property.test.ts`) both use them.
 */
import type { TourObject } from "gps-plus-slam-app-framework/ar/tour-manifest";

import { withWaiting } from "../draft-edit-gate.js";
import {
  createEditorSession,
  type EditorSession,
} from "../editor/editor-session.js";
import { createFolderCommands } from "../editor/folder-commands.js";
import type { ModelEdit } from "../editor/model-edits.js";
import { mintViewpoint } from "../editor/picture-viewpoint.js";
import {
  documentObjects,
  selectTourDocument,
  tourDocumentActions,
  tourDocumentReducer,
  type StationEdit,
  type TourDocumentState,
} from "../tour-document.js";
import { selectTourDraft, tourDraftActions } from "../tour-draft-slice.js";
import type { TourSession } from "../tour-session.js";
import { editorStore } from "./editor-store.js";
import { inspectorTour, STORY_STATION } from "./inspector-tour.js";

export const TOUR = {
  ...inspectorTour(),
  tourId: "0123456789abcdef".repeat(2),
};

/** The states of the question in which an edit waits. */
export const ASKED = ["reading", "offered", "put off"] as const;

/** An editor session of `TOUR` on a store of its own, and the draft
 *  question's answers; `file` is `inspectorFile()`, opened once. */
export function waitingPage(file: TourSession) {
  const store = editorStore();
  const session = createEditorSession({
    session: file,
    manifest: TOUR,
    levels: new Map(),
    store,
  });
  const generation = () => selectTourDraft(store.getState()).generation;
  let changes = 0;
  return {
    session,
    folderChanges: () => changes,
    folders: createFolderCommands({
      // The tour with what waits made in it, as the page gives it.
      getState: () => {
        const document = selectTourDocument(store.getState());
        return withWaiting(store.draftGate, document);
      },
      dispatch: store.dispatch,
      before: () => undefined,
      changed: () => {
        changes += 1;
      },
      say: () => undefined,
      mint: () => "made",
    }),
    document: (): TourDocumentState => ({
      ...selectTourDocument(store.getState()),
      generation: 0,
    }),
    ask(state: (typeof ASKED)[number]) {
      store.dispatch(tourDraftActions.readStarted());
      store.draftGate.hold(() => undefined);
      if (state === "reading") return;
      store.dispatch(
        tourDraftActions.found({ generation: generation(), text: "Found" }),
      );
      if (state === "put off") {
        store.dispatch(tourDraftActions.declined({ generation: generation() }));
        store.draftGate.drop();
      }
    },
    undoAll() {
      while (session.undo().kind === "undone");
    },
    /** "Delete it" landed. */
    deleteIt: () => store.draftGate.release(),
    /** "Not now", or what a Restore does first. */
    drop: () => store.draftGate.drop(),
  };
}

export type Outcome = { readonly kind: string; readonly reason?: string };

/** One edit as the page makes it: its arguments are what the page shows,
 *  which a waiting edit does not change. */
export interface Edit {
  readonly name: string;
  readonly run: (session: EditorSession) => Outcome;
  /** What it writes: two edits of one value end with the later one. */
  readonly writes: string;
  /** The items it takes out of the tour, with what waits for them. */
  readonly takesOut?: string;
}

const OPENED = tourDocumentReducer(
  undefined,
  tourDocumentActions.opened({ manifest: TOUR }),
);
/** The tour's free item of `kind`, as opened. */
export const free = (kind: string): TourObject => {
  const found = documentObjects(OPENED).find(
    (o) => o.object.id === `free-${kind}`,
  );
  if (found === undefined) throw new Error(`no free ${kind}`);
  return found.object;
};

export const SPOT = {
  position: [0.5, 1, 0] as [number, number, number],
  normal: [0, 0, 1] as [number, number, number],
};

/** A turn: what the page writes with the spot it shows. */
const TURN: [number, number, number, number] = [0, 0.7071, 0, 0.7071];

const block = (kind: string, field: string, value: string): Edit => ({
  name: `${kind} ${field}`,
  writes: `${kind}.${field}`,
  run: (s) => s.editBlockField(`free-${kind}`, field, value),
});
const model = (name: string, edit: ModelEdit, writes: string): Edit => ({
  name: `model ${name}`,
  writes,
  run: (s) => s.editModel("free-model", edit),
});
const station = (name: string, edit: StationEdit): Edit => ({
  name: `station ${name}`,
  writes: `station.${name}`,
  run: (s) => s.editStation(STORY_STATION, edit),
});

/** The edits, each with what the page showed when it was made. */
export function edits(): readonly Edit[] {
  const note = free("longText").geo;
  const mesh = free("model").geo;
  const gate = TOUR.stations.find((s) => s.id === STORY_STATION);
  if (gate === undefined) throw new Error("no gate");
  const choice = {
    id: "choice",
    kind: "choice" as const,
    prompt: "Left or right?",
    options: [
      { id: "l", label: "Left" },
      { id: "r", label: "Right" },
    ],
  };
  const away = { ...note, lat: note.lat + 0.00005 };
  const gone = (id: string, name: string): Edit => ({
    name: `delete ${name}`,
    writes: `${name}`,
    takesOut: name,
    run: (s) => s.remove(id),
  });
  const order = TOUR.stations.map((s) => s.id);
  return [
    {
      name: "pin text",
      writes: "shortText.caption",
      run: (s) => s.editText("free-shortText", "North gate"),
    },
    block("shortText", "caption", "South gate"),
    block("longText", "title", "New title"),
    block("longText", "body", "New body"),
    block("picture", "caption", "New caption"),
    block("audio", "title", "New bell"),
    block("model", "title", "New arch"),
    {
      name: "longText view",
      writes: "longText.view",
      run: (s) => s.editBlockView("free-longText", "lectern"),
    },
    {
      name: "picture view",
      writes: "picture.view",
      run: (s) => s.editBlockView("free-picture", "window"),
    },
    {
      name: "picture tag",
      writes: "picture.showTag",
      run: (s) => s.editPictureTag("free-picture", false),
    },
    {
      name: "picture viewpoint",
      writes: "picture.viewpoint",
      run: (s) =>
        s.editPictureViewpoint(
          "free-picture",
          mintViewpoint({ position: [3, 0, 0], rotation: [0, 0, 0, 1] }),
        ),
    },
    {
      name: "picture width",
      writes: "picture.widthM",
      run: (s) => s.setExtent("free-picture", 3),
    },
    {
      name: "model size",
      writes: "model.sizeM",
      run: (s) => s.setExtent("free-model", 3),
    },
    model("view", { kind: "view", view: "toy" }, "model.view"),
    model("note added", { kind: "note-add", at: SPOT }, "model.note+"),
    model(
      "note title",
      { kind: "note-text", index: 0, field: "title", value: "Tip" },
      "model.note0.title",
    ),
    model(
      "note text",
      { kind: "note-text", index: 0, field: "text", value: "High" },
      "model.note0.text",
    ),
    model(
      "note placed",
      { kind: "note-place", index: 0, at: SPOT },
      "model.note0.at",
    ),
    {
      ...model(
        "note deleted",
        { kind: "note-delete", index: 0 },
        "model.note0",
      ),
      takesOut: "model.note0",
    },
    model("section added", { kind: "section-add", at: SPOT }, "model.section+"),
    model(
      "section name",
      { kind: "section-name", index: 0, value: "Cut" },
      "model.section0.name",
    ),
    {
      ...model(
        "section deleted",
        { kind: "section-delete", index: 0 },
        "model.section0",
      ),
      takesOut: "model.section0",
    },
    model(
      "clip",
      { kind: "animation", name: "Turn", autoplay: true },
      "model.animation.name",
    ),
    model(
      "clip stopped",
      { kind: "animation", name: "Wave", autoplay: false },
      "model.animation.autoplay",
    ),
    station("title", { title: "Harbour" }),
    station("description", { description: "By the water" }),
    station("radius", { foundRadiusM: 30 }),
    station("image", { image: "cut" }),
    station("character view", {
      character: { block: "story-character", view: "card" },
    }),
    station("character advance", {
      character: { block: "story-character", advance: "lineEnd" },
    }),
    station("story text", {
      storyText: { block: "story-longText", field: "title", value: "New" },
    }),
    station("story advance", {
      storyAdvance: {
        block: "story-longText",
        advance: { mode: "auto", afterS: 5 },
      },
    }),
    station("story file", {
      storyFile: { block: "story-audio", asset: "voice" },
    }),
    {
      name: "story body",
      writes: "story-longText.body",
      run: (s) => s.editBlockField("story-longText", "body", "Twice."),
    },
    {
      name: "choice question",
      writes: "choice.prompt",
      run: (s) => s.setStoryStep({ ...choice, prompt: "Up or down?" }),
    },
    {
      name: "choice answer",
      writes: "choice.options",
      run: (s) =>
        s.setStoryStep({
          ...choice,
          options: [{ id: "l", label: "Port" }, choice.options[1]!],
        }),
    },
    {
      name: "story title",
      writes: "story.title",
      run: (s) => s.renameStory("story", "The tale"),
    },
    {
      name: "story entry moved",
      writes: "story-model.pose",
      run: (s) =>
        s.moveStoryEntry("story-model", {
          ...gate.geo,
          lat: gate.geo.lat + 0.00005,
        }),
    },
    {
      name: "story entry earlier",
      writes: "story.order",
      run: (s) =>
        s.moveChild("story-model", {
          place: "story",
          story: "story",
          index: 0,
        }),
    },
    {
      name: "story entry later",
      writes: "story.order2",
      run: (s) =>
        s.moveChild("story-shortText", {
          place: "story",
          story: "story",
          index: 3,
        }),
    },
    {
      name: "story entry deleted",
      writes: "story-video",
      run: (s) => s.deleteStoryChild("story-video"),
    },
    {
      name: "note moved",
      writes: "longText.geo",
      run: (s) => s.pose("free-longText", away),
    },
    {
      name: "note turned",
      writes: "longText.turn",
      run: (s) => s.pose("free-longText", { ...note, rotation: TURN }),
    },
    {
      name: "note grounded",
      writes: "longText.alt",
      run: (s) => s.groundItems([{ id: "free-longText", alt: 331 }]),
    },
    {
      name: "model moved",
      writes: "model.geo",
      run: (s) => s.pose("free-model", { ...mesh, lat: mesh.lat + 0.00005 }),
    },
    {
      name: "station moved",
      writes: "gate.geo",
      run: (s) =>
        s.moveStation(STORY_STATION, {
          ...gate.geo,
          lat: gate.geo.lat + 0.0001,
        }),
    },
    {
      name: "station turned",
      writes: "gate.turn",
      run: (s) => s.moveStation(STORY_STATION, { ...gate.geo, rotation: TURN }),
    },
    {
      name: "stations reversed",
      writes: "order",
      run: (s) => s.reorderStations([...order].reverse()),
    },
    {
      name: "second station last",
      writes: "order2",
      run: (s) => s.reorderStations([order[0]!, ...order.slice(2), order[1]!]),
    },
    {
      name: "tour name",
      writes: "details.name",
      run: (s) =>
        s.setDetails({
          name: "Old town",
          description: "",
          cover: null,
          contact: "",
        }),
    },
    {
      name: "tour description",
      writes: "details.description",
      run: (s) =>
        s.setDetails({
          name: TOUR.title ?? "",
          description: "A walk",
          cover: null,
          contact: "",
        }),
    },
    {
      name: "needs no GPS",
      writes: "needsNoGps",
      run: (s) => s.setNeedsNoGps(true),
    },
    gone("free-longText", "longText"),
    gone("free-model", "model"),
    {
      name: "station deleted",
      writes: "gate",
      takesOut: "gate",
      run: (s) => s.deleteStation(STORY_STATION),
    },
  ];
}
