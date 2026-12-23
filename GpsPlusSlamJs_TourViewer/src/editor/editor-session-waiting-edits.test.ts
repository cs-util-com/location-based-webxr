/**
 * Edits of the desktop editor that wait for the draft question together
 * (`draft-edit-gate.ts`): every pair of them is driven through one session
 * while the question is open, answered with "Delete it", and compared with
 * the same two edits made with no question asked. Pairs that share nothing
 * (an item's text and another item's width) are taken in random runs
 * (`editor-session-waiting-edits.property.test.ts`).
 */
import { isDeepStrictEqual } from "node:util";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { DRAFT_ANSWER_FIRST } from "../draft-edit-gate.js";
import { inspectorFile } from "../test-support/inspector-edits.js";
import {
  ASKED,
  edits,
  free,
  SPOT,
  waitingPage,
  type Edit,
  type Outcome,
} from "../test-support/waiting-edits.js";
import { documentObjects, manifestToWrite } from "../tour-document.js";
import type { TourSession } from "../tour-session.js";
import type { ModelEdit } from "./model-edits.js";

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
const page = () => waitingPage(file);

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

  it("the Narration section reads a voice that waits, and none once it is dropped", async () => {
    // Why this test matters: the section draws from this. Read without what
    // waits, a voice just added was not there, so it was added again.
    const p = page();
    p.ask("offered");
    const voice = async () => {
      const facts = await p.session.narration("free-longText");
      return facts.kind === "narration" ? facts.hasVoice : null;
    };
    expect(
      await p.session.editNarration("free-longText", {
        kind: "voice",
        file: new Blob(["RIFF"], { type: "audio/wav" }),
        fileName: "voice.wav",
      }),
    ).toEqual({ kind: "edited" });
    expect(await voice()).toBe(true);
    p.drop();
    expect(await voice()).toBe(false);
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
