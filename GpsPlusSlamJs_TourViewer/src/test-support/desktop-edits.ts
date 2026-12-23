/**
 * Test-only: the desktop editor's edits, one of each kind, and a session to
 * make them in while the question about an earlier draft is open and after
 * it (`editor-session-draft-question.test.ts`).
 */
import type { TourObject } from "gps-plus-slam-app-framework/ar/tour-manifest";

import {
  createEditorSession,
  type EditorSession,
} from "../editor/editor-session.js";
import type { ModelEdit } from "../editor/model-edits.js";
import { mintViewpoint } from "../editor/picture-viewpoint.js";
import {
  documentObjects,
  selectTourDocument,
  tourDocumentActions,
  tourDocumentReducer,
  type StationEdit,
} from "../tour-document.js";
import type { TourSession } from "../tour-session.js";
import { editorStore } from "./editor-store.js";
import { inspectorTour, STORY_STATION } from "./inspector-tour.js";

const TOUR = {
  ...inspectorTour(),
  tourId: "0123456789abcdef".repeat(2),
};

/** An editor session of `TOUR` on a store of its own, and the draft
 *  question; `file` is `inspectorFile()`, opened once. */
export function questionedPage(
  file: TourSession,
  draft?: Parameters<typeof createEditorSession>[0]["draft"],
) {
  const store = editorStore();
  const session = createEditorSession({
    session: file,
    manifest: TOUR,
    levels: new Map(),
    store,
    ...(draft === undefined ? {} : { draft }),
  });
  let asked = 0;
  return {
    session,
    document: () => selectTourDocument(store.getState()),
    /** The question comes: no edit until `answer`. */
    ask() {
      store.draftGate.hold(() => {
        asked += 1;
      }, "refuse");
    },
    /** How often an edit has brought the question back. */
    asked: () => asked,
    answer: () => store.draftGate.release(),
  };
}

export type Outcome = { readonly kind: string; readonly reason?: string };

/** One edit as the page makes it. */
export interface Edit {
  readonly name: string;
  readonly run: (session: EditorSession) => Outcome;
}

const OPENED = tourDocumentReducer(
  undefined,
  tourDocumentActions.opened({ manifest: TOUR }),
);
/** The tour's free item of `kind`, as opened. */
const free = (kind: string): TourObject => {
  const found = documentObjects(OPENED).find(
    (o) => o.object.id === `free-${kind}`,
  );
  if (found === undefined) throw new Error(`no free ${kind}`);
  return found.object;
};

const SPOT = {
  position: [0.5, 1, 0] as [number, number, number],
  normal: [0, 0, 1] as [number, number, number],
};

/** A turn: what the page writes with the spot it shows. */
const TURN: [number, number, number, number] = [0, 0.7071, 0, 0.7071];

const block = (kind: string, field: string, value: string): Edit => ({
  name: `${kind} ${field}`,
  run: (s) => s.editBlockField(`free-${kind}`, field, value),
});
const model = (name: string, edit: ModelEdit): Edit => ({
  name: `model ${name}`,
  run: (s) => s.editModel("free-model", edit),
});
const station = (name: string, edit: StationEdit): Edit => ({
  name: `station ${name}`,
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
    run: (s) => s.remove(id),
  });
  const order = TOUR.stations.map((s) => s.id);
  return [
    {
      name: "pin text",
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
      run: (s) => s.editBlockView("free-longText", "lectern"),
    },
    {
      name: "picture view",
      run: (s) => s.editBlockView("free-picture", "window"),
    },
    {
      name: "picture tag",
      run: (s) => s.editPictureTag("free-picture", false),
    },
    {
      name: "picture viewpoint",
      run: (s) =>
        s.editPictureViewpoint(
          "free-picture",
          mintViewpoint({ position: [3, 0, 0], rotation: [0, 0, 0, 1] }),
        ),
    },
    {
      name: "picture width",
      run: (s) => s.setExtent("free-picture", 3),
    },
    {
      name: "model size",
      run: (s) => s.setExtent("free-model", 3),
    },
    model("view", { kind: "view", view: "toy" }),
    model("note added", { kind: "note-add", at: SPOT }),
    model("note title", {
      kind: "note-text",
      index: 0,
      field: "title",
      value: "Tip",
    }),
    model("note text", {
      kind: "note-text",
      index: 0,
      field: "text",
      value: "High",
    }),
    model("note placed", { kind: "note-place", index: 0, at: SPOT }),
    {
      ...model("note deleted", { kind: "note-delete", index: 0 }),
    },
    model("section added", { kind: "section-add", at: SPOT }),
    model("section name", { kind: "section-name", index: 0, value: "Cut" }),
    {
      ...model("section deleted", { kind: "section-delete", index: 0 }),
    },
    model("clip", { kind: "animation", name: "Turn", autoplay: true }),
    model("clip stopped", { kind: "animation", name: "Wave", autoplay: false }),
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
      run: (s) => s.editBlockField("story-longText", "body", "Twice."),
    },
    {
      name: "choice question",
      run: (s) => s.setStoryStep({ ...choice, prompt: "Up or down?" }),
    },
    {
      name: "choice answer",
      run: (s) =>
        s.setStoryStep({
          ...choice,
          options: [{ id: "l", label: "Port" }, choice.options[1]!],
        }),
    },
    {
      name: "story title",
      run: (s) => s.renameStory("story", "The tale"),
    },
    {
      name: "story entry moved",
      run: (s) =>
        s.moveStoryEntry("story-model", {
          ...gate.geo,
          lat: gate.geo.lat + 0.00005,
        }),
    },
    {
      name: "story entry earlier",
      run: (s) =>
        s.moveChild("story-model", {
          place: "story",
          story: "story",
          index: 0,
        }),
    },
    {
      name: "story entry later",
      run: (s) =>
        s.moveChild("story-shortText", {
          place: "story",
          story: "story",
          index: 3,
        }),
    },
    {
      name: "story entry deleted",
      run: (s) => s.deleteStoryChild("story-video"),
    },
    {
      name: "note moved",
      run: (s) => s.pose("free-longText", away),
    },
    {
      name: "note turned",
      run: (s) => s.pose("free-longText", { ...note, rotation: TURN }),
    },
    {
      name: "note grounded",
      run: (s) => s.groundItems([{ id: "free-longText", alt: 331 }]),
    },
    {
      name: "model moved",
      run: (s) => s.pose("free-model", { ...mesh, lat: mesh.lat + 0.00005 }),
    },
    {
      name: "station moved",
      run: (s) =>
        s.moveStation(STORY_STATION, {
          ...gate.geo,
          lat: gate.geo.lat + 0.0001,
        }),
    },
    {
      name: "station turned",
      run: (s) => s.moveStation(STORY_STATION, { ...gate.geo, rotation: TURN }),
    },
    {
      name: "stations reversed",
      run: (s) => s.reorderStations([...order].reverse()),
    },
    {
      name: "second station last",
      run: (s) => s.reorderStations([order[0]!, ...order.slice(2), order[1]!]),
    },
    {
      name: "tour name",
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
      run: (s) => s.setNeedsNoGps(true),
    },
    gone("free-longText", "longText"),
    gone("free-model", "model"),
    {
      name: "station deleted",
      run: (s) => s.deleteStation(STORY_STATION),
    },
  ];
}
