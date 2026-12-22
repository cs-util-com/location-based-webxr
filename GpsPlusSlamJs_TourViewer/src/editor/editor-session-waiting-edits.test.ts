/**
 * Edits of the desktop editor that wait for the draft question together
 * (`draft-edit-gate.ts`): every pair of them is driven through one session
 * while the question is open, answered with "Delete it", and compared with
 * the same two edits made with no question asked. Pairs that share nothing
 * (an item's text and another item's width) are taken in random runs.
 */
import type { TourObject } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { isDeepStrictEqual } from "node:util";
import fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { DRAFT_ANSWER_FIRST } from "../draft-edit-gate.js";
import { editorStore } from "../test-support/editor-store.js";
import { inspectorFile } from "../test-support/inspector-edits.js";
import {
  inspectorTour,
  STORY_STATION,
} from "../test-support/inspector-tour.js";
import {
  documentObjects,
  manifestToWrite,
  selectTourDocument,
  type StationEdit,
  type TourDocumentState,
} from "../tour-document.js";
import { selectTourDraft, tourDraftActions } from "../tour-draft-slice.js";
import type { TourSession } from "../tour-session.js";
import { createEditorSession, type EditorSession } from "./editor-session.js";
import { createFolderCommands } from "./folder-commands.js";
import type { ModelEdit } from "./model-edits.js";
import { mintViewpoint } from "./picture-viewpoint.js";

const TOUR = { ...inspectorTour(), tourId: "0123456789abcdef".repeat(2) };

let file: TourSession;
beforeAll(async () => {
  // Hundreds of pairs, each a dozen dispatches: the store's checks of a
  // development build, on every one, would take minutes.
  vi.stubEnv("NODE_ENV", "production");
  file = await inspectorFile();
});
afterAll(() => {
  vi.unstubAllEnvs();
});

/** The states of the question in which an edit waits. */
const ASKED = ["reading", "offered", "put off"] as const;

function page() {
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
        return store.draftGate.steps(document).at(-1) ?? document;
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

type Outcome = { readonly kind: string; readonly reason?: string };

/** One edit as the page makes it: its arguments are what the page shows,
 *  which a waiting edit does not change. */
interface Edit {
  readonly name: string;
  readonly run: (session: EditorSession) => Outcome;
  /** What it writes: two edits of one value end with the later one. */
  readonly writes: string;
  /** The items it takes out of the tour, with what waits for them. */
  readonly takesOut?: string;
}

const free = (kind: string): TourObject => {
  const found = documentObjects(page().document()).find(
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
function edits(): readonly Edit[] {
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

/** What is inside a station that is deleted, by the start of `writes`. */
const IN_GATE = ["station", "story", "choice", "gate"];

/** Whether `later` may end what `earlier` wrote: it writes the same value,
 *  or takes away what holds it. */
function ends(later: Edit, earlier: Edit): boolean {
  if (later.writes === earlier.writes) return true;
  const out = later.takesOut;
  if (out === undefined) return false;
  return (out === "gate" ? IN_GATE : [out]).some((o) =>
    earlier.writes.startsWith(o),
  );
}

/** The parts of the tour `edit` reads or writes, by what `writes` names:
 *  its item (the gate with its story), and "place" where it is worked out
 *  from where something stands, or from an order. */
function partsOf({ writes }: Edit): readonly string[] {
  const item = writes.split(".")[0] ?? writes;
  const own = IN_GATE.some((o) => item.startsWith(o)) ? "gate" : item;
  const placed =
    /geo|turn|alt|pose|viewpoint|^order/.test(writes) || writes === item;
  return placed ? [own, "place"] : [own];
}
const sharesAPart = (a: Edit, b: Edit): boolean =>
  partsOf(a).some((part) => partsOf(b).includes(part));

describe("edits of the desktop that wait for the draft question together", () => {
  it("a title and then a body of one long text are both there after 'Delete it'", () => {
    // Why this test matters: each edit writes the whole item. Built from
    // the item as it was before the title, the body's edit wrote the old
    // title back: what the person typed first was gone, with nothing said.
    for (const state of ASKED) {
      const p = page();
      p.ask(state);
      const id = "free-longText";
      p.session.editBlockField(id, "title", "New title");
      p.session.editBlockField(id, "body", "New body");
      p.deleteIt();
      expect(
        documentObjects(p.document()).find((o) => o.object.id === id)?.object,
        state,
      ).toMatchObject({ title: "New title", body: "New body" });
    }
  }, 60_000);

  it("of any two edits of one part none is lost: both land, or the later one is refused when it is made", () => {
    // Why this test matters: the page shows the tour without what waits, so
    // whatever an edit reads from the page (the rest of an item, a whole
    // choice, a spot, a note's number) is older than the edit before it.
    // Every pair is compared with the same two edits made with no question
    // asked, and a pair that ends without the first one's change is a loss.
    const all = edits();
    const p = page();
    const tour = () => manifestToWrite(p.document());
    const opened = tour();
    /** `made` one after the other with no question asked, taken back
     *  again: what each came to, and the tour they made. */
    const live = (made: readonly Edit[]) => {
      const outcomes = made.map((e) => e.run(p.session));
      const after = tour();
      p.undoAll();
      return { outcomes, after };
    };
    const alone = new Map(all.map((e) => [e, live([e])]));
    for (const [e, { outcomes }] of alone) {
      expect(["refused", "unchanged"], e.name).not.toContain(outcomes[0]?.kind);
    }
    // Each pair starts from the tour as opened, or it says nothing.
    expect(tour()).toEqual(opened);
    const lost: string[] = [];
    let refused = 0;
    let pairs = 0;
    for (const first of all) {
      for (const then of all) {
        if (first === then || !sharesAPart(first, then)) continue;
        pairs += 1;
        const before = tour();
        const pair = `${first.name}, then ${then.name}`;
        p.ask("offered");
        const one = first.run(p.session);
        const two = then.run(p.session);
        if (one.kind === "refused") lost.push(`${pair}: the first is refused`);
        if (!isDeepStrictEqual(tour(), before)) {
          lost.push(`${pair}: landed before the answer`);
        }
        p.deleteIt();
        const after = tour();
        p.undoAll();
        if (two.kind === "refused") {
          refused += 1;
          if ((two.reason ?? "") === "") lost.push(`${pair}: refused, unsaid`);
          if (!isDeepStrictEqual(after, alone.get(first)?.after)) {
            lost.push(`${pair}: refused, and yet the tour is another`);
          }
          continue;
        }
        const both = live([first, then]);
        if (!isDeepStrictEqual(after, both.after)) {
          lost.push(`${pair}: not the tour of both`);
        }
        if (two.kind !== "held" && two.kind !== both.outcomes[1]?.kind) {
          lost.push(`${pair}: said ${two.kind}`);
        }
        if (
          !ends(then, first) &&
          isDeepStrictEqual(after, alone.get(then)?.after)
        ) {
          lost.push(`${pair}: the first is gone`);
        }
      }
    }
    expect(lost).toEqual([]);
    // Both ways are taken: most pairs land, and some are refused.
    expect(refused).toBeGreaterThan(0);
    expect(refused).toBeLessThan(pairs / 2);
  }, 240_000);

  it("of any run of edits each lands or was refused when it was made", () => {
    // Why this test matters: the pairs above leave out two edits that share
    // no part, and three or more that wait together. What lands has to be
    // the tour that the edits not refused make with no question asked.
    const all = edits();
    const p = page();
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.constantFrom(...all), {
          minLength: 2,
          maxLength: 10,
          selector: (e) => e.name,
        }),
        (made) => {
          p.ask("offered");
          const taken = made.filter((e) => e.run(p.session).kind !== "refused");
          p.deleteIt();
          const after = manifestToWrite(p.document());
          p.undoAll();
          for (const e of taken) e.run(p.session);
          const live = manifestToWrite(p.document());
          p.undoAll();
          expect(after).toEqual(live);
        },
      ),
      { numRuns: 60 },
    );
  }, 120_000);

  it("a dropped edit is in the way of none after it, and the document never held it", () => {
    // Why this test matters: "Not now" and Restore drop what waits. An edit
    // made next is worked out from the tour as it is: with the dropped one
    // still counted, it would bring back a change that was said as not made.
    for (const first of edits()) {
      const p = page();
      const opened = p.document();
      p.ask("offered");
      first.run(p.session);
      expect(p.drop(), first.name).toBe(1);
      expect(p.document(), first.name).toEqual(opened);
      expect(first.run(p.session).kind, first.name).not.toBe("refused");
      p.deleteIt();
      const q = page();
      first.run(q.session);
      expect(p.document(), first.name).toEqual(q.document());
    }
  }, 60_000);

  it("an edit of what a waiting delete takes away says that the choice comes first", () => {
    // Why this test matters: the page still shows the item, so "no longer in
    // this tour" would be untrue, and the person would not know what to do.
    const p = page();
    p.ask("offered");
    p.session.remove("free-longText");
    const said = { kind: "refused", reason: DRAFT_ANSWER_FIRST };
    expect(p.session.editBlockField("free-longText", "title", "x")).toEqual(
      said,
    );
    expect(p.session.pose("free-longText", free("longText").geo)).toEqual(said);
    expect(p.session.remove("free-longText")).toEqual(said);
  });

  it("a place in a list, or a pose, read from the page is not taken for another one", () => {
    // Why this test matters: the page still shows the list and the pose as
    // they were before the edit that waits. Its number would by then name
    // another note or another place, and its pose would undo the move, so
    // a pair that lands "as with no question asked" is still wrong here.
    const note = (index: number): ModelEdit => ({
      kind: "note-text",
      index,
      field: "title",
      value: "Tip",
    });
    const story = (id: string, index: number) => ({
      id,
      to: { place: "story" as const, story: "story", index },
    });
    const east = (m: number) => {
      const at = free("longText").geo;
      return { ...at, lon: at.lon + m / 74_000 };
    };
    const rows: readonly {
      name: string;
      before?: (p: ReturnType<typeof page>) => unknown;
      first: (p: ReturnType<typeof page>) => unknown;
      then: (p: ReturnType<typeof page>) => Outcome;
    }[] = [
      {
        name: "a note after a delete",
        before: (p) =>
          p.session.editModel("free-model", { kind: "note-add", at: SPOT }),
        first: (p) =>
          p.session.editModel("free-model", { kind: "note-delete", index: 0 }),
        then: (p) => p.session.editModel("free-model", note(0)),
      },
      {
        name: "a story's entry after a reorder",
        first: (p) =>
          p.session.moveChild("story-model", story("story-model", 0).to),
        then: (p) =>
          p.session.moveChild(
            "story-shortText",
            story("story-shortText", 2).to,
          ),
      },
      {
        name: "several entries after a reorder",
        first: (p) =>
          p.session.moveChild("story-model", story("story-model", 0).to),
        then: (p) =>
          p.session.moveChildren([
            story("story-shortText", 2),
            story("story-longText", 3),
          ]),
      },
      {
        name: "a folder after its move",
        before: (p) => p.folders.group(["free-longText"]),
        first: (p) => p.session.moveFolder("made", east(3)),
        then: (p) => p.session.moveFolder("made", east(5)),
      },
    ];
    for (const { name, before, first, then } of rows) {
      const p = page();
      before?.(p);
      p.ask("offered");
      first(p);
      expect(then(p), name).toEqual({
        kind: "refused",
        reason: DRAFT_ANSWER_FIRST,
      });
      expect(p.drop(), name).toBe(1);
      expect(then(p).kind, `${name}, once dropped`).not.toBe("refused");
    }
  }, 60_000);

  it("a folder dropped on its own place is no change, also while an edit waits", () => {
    // Why this test matters: what a folder command did is read from the tour
    // with the waiting edits made, which is worked out anew after each
    // dispatch. Told by that alone, a drop that changes nothing would mark
    // the tour as changed.
    const p = page();
    p.folders.group(["free-longText"]);
    p.ask("offered");
    p.session.editBlockField("free-longText", "title", "New title");
    const before = p.folderChanges();
    expect(p.folders.reorder("made", 0)).toBe(false);
    expect(p.folderChanges()).toBe(before);
    expect(p.folders.rename("made", "Yard")).toBe(true);
    expect(p.folderChanges()).toBe(before + 1);
  });

  it("a value typed and typed back while it waits ends as it was", () => {
    // Why this test matters: judged against the tour without the waiting
    // edit, the old value is "no change" and was left out, so the first
    // value landed though the person had taken it back.
    const p = page();
    const was = free("longText");
    if (was.kind !== "longText") throw new Error("no long text");
    p.ask("offered");
    p.session.editBlockField(was.id, "title", "New title");
    p.session.editBlockField(was.id, "title", was.title);
    p.deleteIt();
    expect(
      documentObjects(p.document()).find((o) => o.object.id === was.id)?.object,
    ).toMatchObject({ title: was.title });
  });
});
