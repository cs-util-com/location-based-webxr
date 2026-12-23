// @vitest-environment jsdom
/**
 * Why these tests matter: while a draft of the open tour waits for its
 * answer, every edit waits with it, and the inspector is where a person goes
 * on typing meanwhile. What they typed first has to stay in the field, or
 * the next keystrokes are typed on the old text and the first ones are lost.
 * The real shell runs here on the page's markup, with a real session, the
 * page's typed-edit path and the real edit gate, each case taken through
 * every answer: "Delete it", Restore and "Not now".
 */
import { Blob as NodeBlob, File as NodeFile } from "node:buffer";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { DRAFT_ANSWER_FIRST } from "../../draft-edit-gate.js";
import { applyPlaceEdit } from "../../placement/place-edits.js";
import { inspectorFile } from "../../test-support/inspector-edits.js";
import {
  inspectorTour,
  STORY_STATION,
} from "../../test-support/inspector-tour.js";
import { documentObjects, manifestToWrite } from "../../tour-document.js";
import { selectTourDraft, tourDraftActions } from "../../tour-draft-slice.js";
import type { TourSession } from "../../tour-session.js";
import { createTourViewerStore } from "../../tour-viewer-session.js";
import {
  inspectorWriteCommands,
  sayMade,
  writeTypedEdit,
  type SessionWrite,
} from "../after-edit.js";
import {
  createEditorSession,
  EDITOR_SESSION_SLICES,
  type EditorSession,
} from "../editor-session.js";
import { editorViewActions, editorViewReducer } from "../editor-view.js";
import { WRITER_SAVE_MS } from "../long-text/long-text-writer.js";
import { createEditorShell, type EditorShellDeps } from "./editor-shell.js";

const packageRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
const PAGE = new DOMParser().parseFromString(
  readFileSync(resolve(packageRoot, "edit.html"), "utf8"),
  "text/html",
);

/** The tour of the inspector's tests, with a quiz at its story's end. */
function tourWithQuiz() {
  const tour = structuredClone(inspectorTour());
  const story = tour.stations
    .flatMap((s) => s.children ?? [])
    .find((c) => "children" in c && c.id === "story");
  if (story === undefined || !("children" in story)) throw new Error("story");
  (story.children as unknown[]).push({
    id: "quiz",
    kind: "quiz",
    prompt: "How old is it?",
    options: [
      { id: "a", label: "Old" },
      { id: "b", label: "New" },
    ],
    correct: "a",
    points: 1,
  });
  return { ...tour, tourId: "0123456789abcdef".repeat(2) };
}

let file: TourSession;
beforeAll(async () => {
  // jsdom's Blob cannot stream, which the zip's writer needs.
  vi.stubGlobal("Blob", NodeBlob);
  vi.stubGlobal("File", NodeFile);
  file = await inspectorFile();
  vi.unstubAllGlobals();
});

function setUp() {
  document.body.replaceChildren(
    ...[...PAGE.body.childNodes].map((n) => document.importNode(n, true)),
  );
  const store = createTourViewerStore(undefined, {
    ...EDITOR_SESSION_SLICES,
    editorView: editorViewReducer,
  });
  const session: EditorSession = createEditorSession({
    session: file,
    manifest: tourWithQuiz(),
    levels: new Map(),
    store,
  });
  const said: string[] = [];
  const say = (text: string) => void said.push(text);
  const waits = () => store.draftGate.waiting();
  const write = (edit: SessionWrite) =>
    writeTypedEdit(
      {
        session: () => session,
        endUndo: () => undefined,
        refresh: () => undefined,
        say,
        changed: () => undefined,
        waits,
      },
      edit,
    );
  const scene: EditorShellDeps["edits"]["scene"] = (edit) =>
    write((open) => applyPlaceEdit(open, edit));
  const none = () => undefined;
  const shell = createEditorShell({
    store,
    select: (id) => store.dispatch(editorViewActions.selected({ id })),
    step: none,
    codes: () => [],
    loadPicture: () => Promise.reject(new Error("no pictures here")),
    dialogOpen: () => false,
    stations: {
      add: none,
      reorder: none,
      moveChild: none,
      split: none,
      duplicate: none,
      remove: none,
    },
    clipboard: { copy: none, cut: none, paste: none },
    edits: {
      ...inspectorWriteCommands(write),
      scene,
      addItem: none,
      addStory: none,
      addToStory: none,
      addStepToStory: none,
      addCharacter: none,
      narration: (id) => session.narration(id),
      editNarration: () => Promise.resolve("refused"),
    },
    folders: {} as EditorShellDeps["folders"],
    say,
    sayMade: (text) => void sayMade(waits(), say, text),
    // The docking never arrives: the panels stay the page's own.
    dock: () => new Promise(() => undefined),
    reload: none,
  });
  shell.show({
    flyTo: () => true,
    lookFrom: () => true,
    frame: none,
    setTop: none,
    zoom: none,
    northUp: none,
    readout: () => ({
      tiltDeg: 40,
      headingDeg: 0,
      top: false,
      drawCalls: 0,
      triangles: 0,
      frameMs: 16,
      worstFrameMs: 16,
      slowFrames: 0,
      frameCount: 0,
      recentFrameMs: [],
      mapLoad: { waiting: 0, failed: 0, givenUp: 0, ceilingWaitS: 0 },
    }),
    setLayers: none,
    centre: () => ({ lat: 48.52, lon: 9.05, alt: 340 }),
    // The view's turn writes the item's pose, as the 3D view does.
    turn: (selection, deg) => {
      const found = documentObjects(store.getState().tourDocument).find(
        (o) => o.object.id === selection,
      )?.object.geo;
      if (found === undefined) return false;
      const half = (-deg * Math.PI) / 360;
      return (
        scene({
          kind: "pose",
          ref: { kind: "block", id: selection },
          geo: { ...found, rotation: [0, Math.sin(half), 0, Math.cos(half)] },
        }) !== "refused"
      );
    },
    previewRadius: none,
    groundAt: () => null,
    origin: () => ({ lat: 48.52, lng: 9.05 }),
    mapTiles: () => [],
    retryMap: () => ({ tiles: 0, refused: null, retry: 0 }),
    lastMapRetry: () => null,
  });
  const generation = () => selectTourDraft(store.getState()).generation;
  store.dispatch(tourDraftActions.readStarted());
  store.draftGate.hold(none);
  store.dispatch(
    tourDraftActions.found({ generation: generation(), text: "Found" }),
  );
  const objectOf = (id: string) =>
    documentObjects(store.getState().tourDocument).find(
      (o) => o.object.id === id,
    )?.object;
  return {
    store,
    session,
    said,
    shell,
    select: (id: string | null) =>
      void store.dispatch(editorViewActions.selected({ id })),
    objectOf,
    tour: () => manifestToWrite(store.getState().tourDocument),
    deleteIt() {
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
      tick();
    },
    notNow() {
      store.dispatch(tourDraftActions.declined({ generation: generation() }));
      store.draftGate.drop();
      tick();
    },
    /** The earlier work comes back: the item `id` with `change`. */
    restore(id: string, change: object) {
      const was = objectOf(id);
      if (was === undefined) throw new Error(`no ${id}`);
      store.draftGate.drop();
      store.dispatch(tourDraftActions.restored({ generation: generation() }));
      session.restore({
        objects: [{ ...was, ...change } as typeof was],
        deleted: [],
      });
      store.draftGate.release();
      tick();
    },
  };
}

/** The shell's readout runs once more, as it does 5 times a second. */
const tick = () => {
  vi.advanceTimersByTime(250);
};

type Field = HTMLInputElement | HTMLTextAreaElement;

function field(name: string): Field {
  const found = document.querySelector<Field>(
    `#shell-inspector [data-field="${name}"]`,
  );
  if (found === null) throw new Error(`no field ${name}`);
  return found;
}

/** `text` typed into the field `name` after what it shows, or over it, and
 *  the field left. */
function type(name: string, text: string, how: "over" | "on" = "over"): void {
  const input = field(name);
  input.focus();
  input.value = how === "on" ? input.value + text : text;
  input.blur();
}

const area = () => {
  const found = document.querySelector<HTMLTextAreaElement>(
    "#shell-inspector textarea:not([data-field])",
  );
  if (found === null) throw new Error("no writer");
  return found;
};
const saveLine = () =>
  document.querySelector("#shell-inspector .lw-save")?.textContent;
/** Typed into the writer, and its pause. */
function write(text: string, how: "over" | "on" = "over"): void {
  const box = area();
  box.focus();
  box.value = how === "on" ? box.value + text : text;
  box.dispatchEvent(new Event("input", { bubbles: true }));
  vi.advanceTimersByTime(WRITER_SAVE_MS + 10);
}

/** No picture is in view here: the cards' pictures are not the subject. */
class NoObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IntersectionObserver", NoObserver);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const PIN = "free-shortText";
const NOTE = "free-longText";
const MODEL = "free-model";

describe("a field typed into while its first text waits", () => {
  it("goes on from what was typed, and all of it lands after 'Delete it'", () => {
    // Why this test matters: put back to the tour's old text, the field was
    // typed on from there, and the first words were gone after the answer.
    const page = setUp();
    page.select(PIN);
    type("title", "North");
    expect(field("title").value).toBe("North");
    page.select(MODEL);
    page.select(PIN);
    type("title", " gate", "on");
    expect(page.objectOf(PIN)).toMatchObject({ caption: "The gate" });
    page.deleteIt();
    expect(page.objectOf(PIN)).toMatchObject({ caption: "North gate" });
    expect(field("title").value).toBe("North gate");
    page.session.undo();
    page.session.undo();
    tick();
    expect(field("title").value).toBe("The gate");
  });

  it("shows the earlier work after Restore, also over what was typed", () => {
    // Why this test matters: Restore says that the change is not in the
    // tour; a field that went on showing it would say it is.
    const page = setUp();
    page.select(PIN);
    type("title", "North");
    page.restore(PIN, { caption: "From the draft" });
    expect(field("title").value).toBe("From the draft");
    expect(page.objectOf(PIN)).toMatchObject({ caption: "From the draft" });
  });

  it("keeps the text after 'Not now', to be entered again", () => {
    // Why this test matters: "Not now" cancels the change, not the typing.
    // Left in the field, one Enter makes it again, once the draft is gone.
    const page = setUp();
    page.select(PIN);
    type("title", "North");
    page.notNow();
    expect(page.objectOf(PIN)).toMatchObject({ caption: "The gate" });
    expect(field("title").value).toBe("North");
    field("title").focus();
    field("title").blur();
    expect(page.store.draftGate.waiting()).toBe(true);
    page.deleteIt();
    expect(page.objectOf(PIN)).toMatchObject({ caption: "North" });
  });

  it("takes a number back to the tour's own value while the first one waits", () => {
    // Why this test matters: judged against the tour without what waits, the
    // old number was "no change" and was left out: the first one landed.
    const page = setUp();
    page.select(MODEL);
    const was = field("size").value;
    type("size", "3");
    expect(field("size").value).toBe("3.00");
    type("size", was);
    page.deleteIt();
    expect(page.objectOf(MODEL)).toMatchObject({ sizeM: 1 });
  });
});

describe("the long text's writer while its first text waits", () => {
  it("shows what waits, says so, and all of it lands after 'Delete it'", () => {
    // Why this test matters: picked again, the writer showed the tour's old
    // text as "Saved"; typed on from there, the first text was gone.
    const page = setUp();
    page.select(NOTE);
    write("First.");
    expect(saveLine()).toBe("Waits for your choice");
    page.select(MODEL);
    page.select(NOTE);
    expect(area().value).toBe("First.");
    expect(saveLine()).toBe("Waits for your choice");
    write(" Second.", "on");
    page.deleteIt();
    expect(page.objectOf(NOTE)).toMatchObject({ body: "First. Second." });
    expect(area().value).toBe("First. Second.");
    expect(saveLine()).toBe("Saved");
    page.session.undo();
    page.session.undo();
    tick();
    expect(area().value).toBe("Old.");
    expect(saveLine()).toBe("Saved");
  });

  it("keeps what is typed after the last pause when 'Delete it' lands the rest", () => {
    // Why this test matters: the waiting edits land one after the other. A
    // text shown without the last of them for a moment would be taken for
    // the tour's undo and put over the words just typed.
    const page = setUp();
    page.select(NOTE);
    type("title", "The mill");
    write("First.");
    const box = area();
    box.value = "First. More";
    box.dispatchEvent(new Event("input", { bubbles: true }));
    page.deleteIt();
    expect(area().value).toBe("First. More");
    vi.advanceTimersByTime(WRITER_SAVE_MS + 10);
    expect(page.objectOf(NOTE)).toMatchObject({
      title: "The mill",
      body: "First. More",
    });
  });

  it("shows the earlier work after Restore", () => {
    // Why this test matters: a text said as "Saved" that Restore dropped
    // would be taken for the tour's.
    const page = setUp();
    page.select(NOTE);
    write("First.");
    page.restore(NOTE, { body: "From the draft." });
    expect(area().value).toBe("From the draft.");
    expect(saveLine()).toBe("Saved");
  });

  it.each(["shown", "another item selected"])(
    "keeps the text as 'Not saved' after 'Not now', and writes it when asked to (%s)",
    (where) => {
      // Why this test matters: the writer went on saying "Saved" for a text
      // that "Not now" had dropped, and never wrote it again.
      const page = setUp();
      page.select(NOTE);
      write("First.");
      if (where !== "shown") page.select(MODEL);
      page.notNow();
      page.select(NOTE);
      expect(area().value).toBe("First.");
      expect(saveLine()).toBe("Not saved");
      expect(page.objectOf(NOTE)).toMatchObject({ body: "Old." });
      write(" Second.", "on");
      expect(saveLine()).toBe("Waits for your choice");
      page.deleteIt();
      expect(page.objectOf(NOTE)).toMatchObject({ body: "First. Second." });
    },
  );

  it("shows the undone text, not the one that landed, when it is picked again", () => {
    // Why this test matters: the writer keeps a text that waits. Kept past
    // its landing, it would come back over the undo and be written again.
    const page = setUp();
    page.select(NOTE);
    write("First.");
    page.select(MODEL);
    page.deleteIt();
    page.session.undo();
    page.select(NOTE);
    expect(area().value).toBe("Old.");
    expect(saveLine()).toBe("Saved");
    page.select(MODEL);
    expect(page.objectOf(NOTE)).toMatchObject({ body: "Old." });
  });
});
