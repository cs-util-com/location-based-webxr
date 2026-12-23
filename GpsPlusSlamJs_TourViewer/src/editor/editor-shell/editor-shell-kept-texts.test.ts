// @vitest-environment jsdom
/**
 * Why these tests matter: while a draft of the open tour waits for its
 * answer, every edit waits with it, and the inspector is where a person goes
 * on typing meanwhile. What they typed first has to stay in the field, or
 * the next keystrokes are typed on the old text and the first ones are lost.
 * The real shell runs here on the page's markup, with a real session, the
 * page's typed-edit path and the real edit gate, each case taken through
 * every answer: "Delete it", Restore and "Not now". The last parts are the
 * typed texts that no question is needed to lose: in a story's card, in a
 * model's rows, over the page's leaving and over a change of the tour.
 */
import { Blob as NodeBlob, File as NodeFile } from "node:buffer";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  TOUR_BLOCK_TEXT_RULES,
  TOUR_MODEL_NOTE_RULES,
  TOUR_MODEL_SECTION_RULES,
} from "gps-plus-slam-app-framework/ar/tour-blocks";
import { tourStories } from "gps-plus-slam-app-framework/ar/tour-story";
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
import { turnedGeo } from "../../placement/geo-pose-rules.js";
import { applyPlaceEdit } from "../../placement/place-edits.js";
import { inspectorFile } from "../../test-support/inspector-edits.js";
import { inspectorTour } from "../../test-support/inspector-tour.js";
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
import { NOT_SAVED } from "./inspector-fields.js";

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
    question: "How old is it?",
    points: 1,
    answer: {
      type: "single",
      options: [
        { id: "a", label: "Old" },
        { id: "b", label: "New" },
      ],
      correct: "a",
    },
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
  const openAgain = (): EditorSession =>
    createEditorSession({
      session: file,
      manifest: tourWithQuiz(),
      levels: new Map(),
      store,
    });
  const session = openAgain();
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
      moveChild: () => false,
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
  const view: Parameters<typeof shell.show>[0] = {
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
      return (
        scene({
          kind: "pose",
          ref: { kind: "block", id: selection },
          geo: turnedGeo(found, deg),
        }) !== "refused"
      );
    },
    previewRadius: none,
    groundAt: () => null,
    origin: () => ({ lat: 48.52, lng: 9.05 }),
    mapTiles: () => [],
    retryMap: () => ({ tiles: 0, refused: null, retry: 0 }),
    lastMapRetry: () => null,
  };
  shell.show(view);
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
    /** The same tour's file opened a second time in the page. */
    openAgain,
    /** The view closed, `meanwhile` done, and the view opened again. */
    reopen(meanwhile: () => void) {
      shell.hide();
      meanwhile();
      shell.show(view);
    },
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
        objects: [{ ...was, ...change }],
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

/** The question a choice asks, as the tour or the draft answer has it. */
const promptOf = (page: ReturnType<typeof setUp>): unknown => {
  const choice = page
    .tour()
    ?.stations.flatMap((s) => tourStories(s))
    .flatMap((story) => story.children)
    .find((child) => child.id === "choice");
  return choice !== undefined && "prompt" in choice ? choice.prompt : null;
};
/** The field `name` focused and left again, nothing typed. */
const enter = (name: string) => {
  field(name).focus();
  field(name).blur();
};

describe("a text refused while another one waits", () => {
  const PROMPT = "step:prompt";
  /** A choice's question typed twice: the second is refused. */
  function refused() {
    const page = setUp();
    page.select("choice");
    type(PROMPT, "Up?");
    expect(page.said).toEqual([]);
    type(PROMPT, "Down?");
    expect(page.said).toEqual([DRAFT_ANSWER_FIRST]);
    expect(field(PROMPT).value).toBe("Down?");
    return page;
  }

  it.each(["Delete it", "Restore", "Not now"] as const)(
    "is still in its field after '%s', and is entered from there",
    (answer) => {
      // Why this test matters: the refusal says to choose first. The choice
      // draws the inspector again, and the text went with the old field.
      const page = refused();
      if (answer === "Delete it") page.deleteIt();
      else if (answer === "Not now") page.notNow();
      else page.restore(PIN, { caption: "From the draft" });
      expect(promptOf(page)).toBe(
        answer === "Delete it" ? "Up?" : "Left or right?",
      );
      expect(field(PROMPT).value).toBe("Down?");
      enter(PROMPT);
      if (answer === "Not now") page.deleteIt();
      expect(promptOf(page)).toBe("Down?");
      expect(field(PROMPT).value).toBe("Down?");
      expect(page.said).toEqual([DRAFT_ANSWER_FIRST]);
    },
  );

  it("is still there when its item is picked again, and says its refusal once", () => {
    // Why this test matters: a look at another item is what a person does
    // before they choose; and a text put back must not say its refusal
    // again each time the field is only left.
    const page = refused();
    enter(PROMPT);
    page.select(MODEL);
    page.select("choice");
    expect(field(PROMPT).value).toBe("Down?");
    enter(PROMPT);
    expect(page.said).toEqual([DRAFT_ANSWER_FIRST]);
  });

  it("gives way to the tour's value on Escape, also after the next draw", () => {
    // Why this test matters: Escape is how the typed text is given up. A
    // kept copy that came back would be entered by the next Tab.
    const page = refused();
    field(PROMPT).focus();
    field(PROMPT).dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(field(PROMPT).value).toBe("Up?");
    page.select(MODEL);
    page.select("choice");
    expect(field(PROMPT).value).toBe("Up?");
  });

  it("stays out of the next item's field of the same name", () => {
    // Why this test matters: a text refused because another item was picked
    // was put back into the focused field, and the draw for that item took
    // it over: one Tab later the wrong item had it.
    const page = setUp();
    page.select(PIN);
    const long = "x".repeat(40_000);
    field("title").focus();
    field("title").value = long;
    page.select(MODEL);
    expect(page.said).toHaveLength(1);
    expect(field("title").value).toBe("The arch");
    page.select(PIN);
    expect(field("title").value).toBe(long);
  });

  it("shows the tour's value once that has changed otherwise", () => {
    // Why this test matters: a text kept for good would hide what an undo
    // brought back, and write over it.
    const page = setUp();
    page.deleteIt();
    page.select(PIN);
    type("title", "North");
    type("title", "x".repeat(40_000));
    page.session.undo();
    tick();
    expect(field("title").value).toBe("The gate");
  });
});

describe("a number refused while another one waits", () => {
  const openPosition = () =>
    document
      .querySelector<HTMLElement>('#shell-inspector [data-act="position"]')
      ?.click();

  it.each([
    ["heading", "30", "60"],
    ["height", "2", "4"],
    ["north", "1", "3"],
  ])("keeps the %s typed second, through each answer", (name, one, two) => {
    // Why this test matters: the page said "choose first" and the field was
    // back at the other number, so the person had to know what they typed.
    for (const answer of ["deleteIt", "notNow", "restore"] as const) {
      const page = setUp();
      page.select(MODEL);
      openPosition();
      const was = Number(field(name).value);
      type(name, one);
      expect(page.said, answer).toEqual([]);
      expect(Number(field(name).value), answer).toBeCloseTo(Number(one), 1);
      type(name, two);
      expect(page.said, answer).toEqual([DRAFT_ANSWER_FIRST]);
      expect(field(name).value, answer).toBe(two);
      if (answer === "restore") page.restore(MODEL, { title: "Drafted" });
      else page[answer]();
      expect(field(name).value, answer).toBe(two);
      expect(Number(field(name).defaultValue), answer).toBeCloseTo(
        answer === "deleteIt" ? Number(one) : was,
        1,
      );
      enter(name);
      if (answer === "notNow") page.deleteIt();
      expect(Number(field(name).defaultValue), answer).toBeCloseTo(
        Number(two),
        1,
      );
    }
  });

  it("keeps a number that waited in its field after 'Not now'", () => {
    // Why this test matters: a dropped number is typing too.
    const page = setUp();
    page.select(MODEL);
    openPosition();
    type("heading", "30");
    page.notNow();
    expect(field("heading").value).toBe("30");
  });
});

describe("a pick refused while another edit of its step waits", () => {
  it("puts a choice's jump back to where the answer leads", () => {
    // Why this test matters: a select keeps what was picked. It said that
    // the answer leads elsewhere, though the tour had refused that.
    const page = setUp();
    page.select("choice");
    type("step:prompt", "Up?");
    const pick = () =>
      document.querySelector<HTMLSelectElement>(
        '#shell-inspector [data-act="step-goto:l"]',
      );
    const before = pick()?.value ?? "";
    const other = [...(pick()?.options ?? [])].find((o) => o.value !== before);
    pick()!.value = other?.value ?? "";
    pick()!.dispatchEvent(new Event("change", { bubbles: true }));
    expect(page.said).toEqual([DRAFT_ANSWER_FIRST]);
    expect(pick()?.value).toBe(before);
  });

  it("puts a quiz's tick back to the right answer", () => {
    // Why this test matters: the ticked radio is the only place that says
    // which answer is right; the visitor's quiz would take the other one.
    const page = setUp();
    page.select("quiz");
    type("step:prompt", "How new is it?");
    const right = (id: string) =>
      document.querySelector<HTMLInputElement>(
        `#shell-inspector [data-act="step-right:${id}"]`,
      );
    expect(right("a")?.checked).toBe(true);
    right("b")?.click();
    expect(page.said).toEqual([DRAFT_ANSWER_FIRST]);
    expect(right("b")?.checked).toBe(false);
    expect(right("a")?.checked).toBe(true);
  });
});

/** `text` typed into the field `name`, the caret left in it. */
const typing = (name: string, text: string) => {
  const input = field(name);
  input.focus();
  input.value = text;
  input.dispatchEvent(new Event("input", { bubbles: true }));
};
/** A page whose draft question is answered, nothing left of it. */
function answered() {
  const page = setUp();
  page.deleteIt();
  return page;
}

describe("a field of an open story card", () => {
  const PROMPT = "step:prompt";
  /** The story selected, its choice's card open, the caret in a new
   *  question. */
  function inCard(text: string) {
    const page = answered();
    page.select("story:story");
    document
      .querySelector<HTMLElement>('#shell-inspector [data-act="card:choice"]')
      ?.click();
    typing(PROMPT, text);
    expect(field(PROMPT).closest("[data-card]")).not.toBeNull();
    return page;
  }

  it.each([
    ["a save", (page: ReturnType<typeof setUp>) => void page.shell.flush()],
    ["the view closed", (page) => void page.shell.hide()],
    ["another selection", (page) => void page.select(PIN)],
  ] as [string, (page: ReturnType<typeof setUp>) => void][])(
    "is written to its step by %s",
    (_what, leave) => {
      // Why this test matters: the page's selection is the story, which has
      // no such field. The question typed was thrown away without a word.
      const page = inCard("Up or down?");
      leave(page);
      expect(promptOf(page)).toBe("Up or down?");
      expect(page.said).toEqual([]);
    },
  );

  it("keeps a text the tour refuses for its step, when another item is selected", () => {
    // Why this test matters: kept under the story, the text would never show
    // again; the step's own details and its card are where it is looked for.
    const page = inCard("");
    page.select(PIN);
    expect(page.said).toHaveLength(1);
    page.select("choice");
    expect(field(PROMPT).value).toBe("");
    expect(promptOf(page)).toBe("Left or right?");
  });
});

describe("a text the tour refuses for one of a model's rows", () => {
  const LONG = "x".repeat(TOUR_MODEL_NOTE_RULES.text.max + 1);
  const spot = (x: number) => ({
    position: [x, 0, 0] as const,
    normal: [0, 1, 0] as const,
  });
  /** The model with three notes and two sections, none of the notes with a
   *  text, and `text` refused for the field `name` and kept there. */
  function refused(name: string, text = LONG) {
    const page = answered();
    page.select(MODEL);
    page.session.editModel(MODEL, { kind: "note-add", at: spot(1) });
    page.session.editModel(MODEL, { kind: "note-add", at: spot(2) });
    page.session.editModel(MODEL, { kind: "section-add", at: spot(3) });
    type(name, text);
    expect(page.said).toHaveLength(1);
    expect(field(name).value).toBe(text);
    page.said.length = 0;
    return page;
  }
  const values = (name: string) =>
    [
      ...document.querySelectorAll<Field>(
        `#shell-inspector [data-field^="${name}:"]`,
      ),
    ].map((f) => f.value);

  it("goes with its note when a note above is deleted", () => {
    // Why this test matters: the notes have no texts, so every field looks
    // alike. Kept by the row's number, the text stood in the next note's
    // field, and leaving it wrote it there.
    const page = refused("note-text:1");
    page.session.editModel(MODEL, { kind: "note-delete", index: 0 });
    expect(values("note-text")).toEqual([LONG, ""]);
    expect(page.said).toEqual([]);
    page.session.undo();
    expect(values("note-text")).toEqual(["", LONG, ""]);
  });

  it("goes with its section when a section above is deleted", () => {
    // Why this test matters: the sections are a list of their own beside
    // the notes, and a name is typed for one of them alone.
    const long = "y".repeat(TOUR_MODEL_SECTION_RULES.name.max + 1);
    const page = refused("section-name:1", long);
    page.session.editModel(MODEL, { kind: "section-delete", index: 0 });
    expect(values("section-name")).toEqual([long]);
    expect(page.said).toEqual([]);
  });

  it.each([
    ["note-text:1", "text", "note 2"],
    ["note-title:1", "title", "note 2"],
  ])("is said to be gone with its note (%s)", (name, what, row) => {
    // Why this test matters: the next note moves up into the deleted one's
    // row. The text is not its, and is not dropped without a word.
    const page = refused(name);
    page.session.editModel(MODEL, { kind: "note-delete", index: 1 });
    expect(values(name.split(":")[0] ?? "")).not.toContain(LONG);
    expect(page.said).toEqual([
      `The ${what} typed for ${row} was not kept: that note was deleted or changed.`,
    ]);
  });

  it("goes with its note over edits made while the view was closed", () => {
    // Why this test matters: a closed view hears of no edit. The rows are
    // looked at again when it opens.
    const page = refused("note-text:1");
    page.reopen(() => {
      page.session.editModel(MODEL, { kind: "note-delete", index: 0 });
    });
    expect(values("note-text")).toEqual([LONG, ""]);
  });
});

describe("a text that is in its field but not in the tour", () => {
  const TOO_LONG = "x".repeat(TOUR_BLOCK_TEXT_RULES.longText.title.max + 1);
  const TOO_LONG_BODY = "x".repeat(TOUR_BLOCK_TEXT_RULES.longText.body.max + 1);
  /** What a screen reader adds to the field `name`. */
  const describedBy = (name: string) =>
    (field(name).getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" ");
  const marks = () =>
    [...document.querySelectorAll("#shell-inspector .not-saved")].map(
      (m) => m.textContent,
    );

  it("is marked in the writer's own words, seen and heard, until it is gone", () => {
    // Why this test matters: a refused text looks like a saved one. The
    // toast that said otherwise is gone after a few seconds.
    const page = answered();
    page.select(NOTE);
    expect(marks()).toEqual([]);
    type("title", TOO_LONG);
    expect(marks()).toEqual([NOT_SAVED]);
    expect(describedBy("title")).toContain(NOT_SAVED);
    // Over a look at another item, and once.
    page.select(PIN);
    expect(marks()).toEqual([]);
    page.select(NOTE);
    tick();
    expect(field("title").value).toBe(TOO_LONG);
    expect(marks()).toEqual([NOT_SAVED]);
    type("title", "Short");
    expect(marks()).toEqual([]);
    expect(describedBy("title")).not.toContain(NOT_SAVED);
  });

  it("loses its mark when it is typed back or given up", () => {
    // Why this test matters: a mark on the tour's own text says that saved
    // work is not saved.
    const page = answered();
    page.select(NOTE);
    const was = field("title").value;
    type("title", TOO_LONG);
    typing("title", was);
    expect(marks()).toEqual([]);
    type("title", TOO_LONG);
    expect(marks()).toEqual([NOT_SAVED]);
    field("title").dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(marks()).toEqual([]);
    expect(page.shell.unsaved()).toBe(false);
  });

  it("counts as unsaved, and not as typing that a save waits for", () => {
    // Why this test matters: the page asks before it closes over such a
    // text. Taken for typing, it would hold every autosave and block
    // sharing for as long as it stands there.
    const page = answered();
    page.select(NOTE);
    expect(page.shell.unsaved()).toBe(false);
    typing("title", TOO_LONG);
    expect(page.shell.dirty()).toBe(true);
    expect(page.shell.unsaved()).toBe(true);
    field("title").blur();
    for (const look of [NOTE, PIN, null]) {
      page.select(look);
      expect(page.shell.dirty()).toBe(false);
      expect(page.shell.unsaved()).toBe(true);
    }
  });

  it("counts the long text's writer too, shown or not", () => {
    // Why this test matters: the longest text of a tour is typed there.
    const page = answered();
    page.select(NOTE);
    write(TOO_LONG_BODY);
    expect(page.shell.dirty()).toBe(false);
    expect(page.shell.unsaved()).toBe(true);
    page.select(PIN);
    expect(page.shell.unsaved()).toBe(true);
    page.select(NOTE);
    write("Fits.");
    expect(page.shell.unsaved()).toBe(false);
  });

  it("does not count once its item or its tour is gone", () => {
    // Why this test matters: a question about a text that nobody can see or
    // enter any more cannot be answered by saving it.
    const page = answered();
    page.select(NOTE);
    type("title", TOO_LONG);
    write(TOO_LONG_BODY);
    page.select(null);
    page.session.remove(NOTE);
    expect(page.shell.unsaved()).toBe(false);
    page.session.undo();
    expect(page.shell.unsaved()).toBe(true);
    page.reopen(() => void page.openAgain());
    expect(page.shell.unsaved()).toBe(false);
  });
});

describe("another tour opened with the same items", () => {
  it("shows none of the texts kept for the one before", () => {
    // Why this test matters: another version of a file has the same ids. A
    // text refused in the first tour, shown in the second one's field, is
    // one keypress from being written there.
    const page = answered();
    page.select(NOTE);
    write("x".repeat(TOUR_BLOCK_TEXT_RULES.longText.body.max + 1));
    expect(saveLine()).toBe("Not saved");
    page.reopen(() => void page.openAgain());
    page.select(NOTE);
    expect(area().value).toBe("Old.");
    expect(saveLine()).toBe("Saved");
  });
});

describe("a value whose field is gone from the tour", () => {
  it("is said and kept, not counted as written", () => {
    // Why this test matters: the edit of a field the tour does not have is
    // no edit. Taken for a written one, the text went without a word.
    const page = answered();
    page.select(PIN);
    typing("title", "North");
    field("title").dataset["field"] = "gone";
    page.shell.flush();
    expect(page.said).toEqual([
      "What you typed was not saved: the tour has no place for it any more.",
    ]);
    expect(field("gone").value).toBe("North");
  });

  it("shows the tour's value for the same number written otherwise, and says nothing", () => {
    // Why this test matters: "2" typed over "2.00" is no change. Refused, it
    // would stay in its field as a value that is not in the tour.
    const page = answered();
    page.select(MODEL);
    const was = field("size").value;
    type("size", String(Number(was)));
    expect(field("size").value).toBe(was);
    expect(page.said).toEqual([]);
  });
});

describe("an item turned with the bar's button", () => {
  it("is said as turned once it is, and not while the turn waits", () => {
    // Why this test matters: the inspector shows the turn at once. Read from
    // there, "Turned ..." was said of one that the answer may still drop.
    const turned = (page: ReturnType<typeof setUp>) => {
      page.select(MODEL);
      document
        .querySelector<HTMLElement>('#shell-acts [data-bar="align"]')
        ?.click();
      return page.said;
    };
    const page = setUp();
    page.deleteIt();
    page.select(MODEL);
    page.session.pose(MODEL, turnedGeo(page.objectOf(MODEL)!.geo, 30));
    page.store.draftGate.hold(() => undefined);
    expect(turned(page)).toEqual([]);
    expect(page.store.draftGate.waiting()).toBe(true);
    page.notNow();
    page.store.draftGate.release();
    expect(turned(page)).toEqual([
      "Turned The arch to face the way its station faces",
    ]);
  });
});
