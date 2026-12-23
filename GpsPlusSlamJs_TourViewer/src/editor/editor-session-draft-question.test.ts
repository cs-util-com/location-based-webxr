/**
 * The desktop editor's session while the question about an earlier unsaved
 * draft is open: no method that changes the tour does anything.
 *
 * Why this suite matters: the session is the way of nearly every edit, and
 * some of its methods work before they dispatch (a file kept in the draft, a
 * picture read, a job started). The store's gate alone would refuse those
 * only at their end. The list below names the methods that change nothing;
 * a method added to the session has to be put there or it must refuse, so a
 * new edit without the check turns this suite red.
 */
import { isDeepStrictEqual } from "node:util";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { DRAFT_ANSWER_FIRST } from "../draft-edit-gate.js";
import { documentObjects } from "../tour-document.js";
import { edits, questionedPage } from "../test-support/desktop-edits.js";
import { inspectorFile } from "../test-support/inspector-edits.js";
import type { TourSession } from "../tour-session.js";

let file: TourSession;
beforeAll(async () => {
  // Dozens of sessions: the store's checks of a development build, on every
  // dispatch, would take minutes.
  vi.stubEnv("NODE_ENV", "production");
  file = await inspectorFile();
});
afterAll(() => {
  vi.unstubAllEnvs();
});

/** What changes nothing in the tour, and runs while the question is open. */
const LOOKING: ReadonlySet<string> = new Set([
  // Reads of the tour and its files.
  "session.model",
  "session.changeCount",
  "session.pendingIds",
  "session.savedName",
  "session.needsNoGps",
  "session.details",
  "session.coverChoices",
  "session.characters",
  "session.characterImage",
  "session.noGpsCheck",
  "session.narration",
  "session.revision",
  "session.pictureOf",
  "session.assetOf",
  "session.posterOf",
  "session.addedFileOf",
  "session.deletePlan",
  "session.replaceCount",
  "session.addedBytes",
  "session.tourBytes",
  "session.nextSaveBytes",
  "session.contentOf",
  "session.walkEntries",
  "session.debugData",
  "session.debugTour",
  // The tour as it stands, written to a file.
  "session.save",
  "session.saveCopy",
  "session.moveWalkOut",
  // The history is empty while the question is open.
  "session.undo",
  "session.redo",
  // The answer.
  "session.restore",
  // Only the session itself calls these, after an edit that was let through.
  "shelf.add",
  "shelf.addAsMade",
  "shelf.restored",
  "shelf.originalKept",
  "shelf.holdsOriginal",
  "shelf.close",
  "imports.close",
]);

const REFUSED = { kind: "refused", reason: DRAFT_ANSWER_FIRST };

describe("the desktop's session while the draft question is open", () => {
  it("every kind of edit is refused with the words that say what to do, and lands once the question is answered", () => {
    // Why this test matters: a real edit of each kind, with real arguments:
    // it changes nothing before the answer, and the same edit made again
    // after it works, so the refusal comes from the question alone.
    for (const edit of edits()) {
      const p = questionedPage(file);
      const opened = p.document();
      p.ask();
      expect(edit.run(p.session), edit.name).toEqual(
        // The one edit that has no refusal in its answer.
        edit.name === "needs no GPS" ? { kind: "unchanged" } : REFUSED,
      );
      expect(p.asked(), edit.name).toBe(1);
      expect(p.document(), edit.name).toBe(opened);
      p.answer();
      expect(["refused", "unchanged"], edit.name).not.toContain(
        edit.run(p.session).kind,
      );
      expect(p.document(), edit.name).not.toBe(opened);
    }
  }, 60_000);

  it("every method that can change the tour refuses before it does any work", async () => {
    // Why this test matters: `LOOKING` is a second list, written apart from
    // the session's own table. A new method that writes, let through there
    // by mistake, has to be let through here as well before this passes.
    // Called with no arguments: one that is not refused first throws, or
    // answers something else.
    const stored: string[] = [];
    const p = questionedPage(
      file,
      new Proxy({} as NonNullable<Parameters<typeof questionedPage>[1]>, {
        get: (_draft, name) => () => {
          stored.push(String(name));
          return Promise.resolve(true);
        },
      }),
    );
    const opened = p.document();
    p.ask();
    const groups = {
      session: p.session,
      shelf: p.session.shelf,
      imports: p.session.imports,
    };
    let held = 0;
    for (const [group, commands] of Object.entries(groups)) {
      for (const [name, run] of Object.entries(commands)) {
        const what = `${group}.${name}`;
        if (typeof run !== "function" || LOOKING.has(what)) continue;
        const before = p.asked();
        const outcome: unknown = await (run as () => unknown)();
        expect(p.asked(), what).toBe(before + 1);
        expect(
          [REFUSED, { kind: "unchanged" }, false, null, undefined, 0].some(
            (no) => isDeepStrictEqual(outcome, no),
          ) || isDeepStrictEqual(outcome, []),
          what,
        ).toBe(true);
        held += 1;
      }
    }
    expect(held).toBeGreaterThan(55);
    expect(p.document()).toBe(opened);
    expect(stored).toEqual([]);
    // No name in the list that the session does not have any more.
    const names = Object.entries(groups).flatMap(([group, commands]) =>
      Object.keys(commands).map((name) => `${group}.${name}`),
    );
    expect([...LOOKING].filter((name) => !names.includes(name))).toEqual([]);
  });

  it("a view the question refused is no choice: the model's first note still switches it to hotspots", () => {
    // Why this test matters: a chosen view ends the rule of the first note
    // for good. A choice that was refused and never written must not end it,
    // or the model keeps the wrong view after "Restore" or "Delete it".
    const p = questionedPage(file);
    const objects = () =>
      documentObjects(p.document()).map(({ object }) => object);
    const mesh = objects().find((o) => o.id === "free-model");
    if (mesh?.kind !== "model") throw new Error("no model");
    const { annotations: _notes, sections: _sections, ...bare } = mesh;
    const placed = { ...bare, id: "placed", view: "placed" as const };
    expect(p.session.place(placed)).toEqual({ kind: "placed" });
    p.ask();
    expect(
      p.session.editModel("placed", { kind: "view", view: "toy" }),
    ).toEqual(REFUSED);
    p.answer();
    expect(
      p.session.editModel("placed", {
        kind: "note-add",
        at: { position: [0, 1, 0], normal: [0, 1, 0] },
      }),
    ).toEqual({ kind: "edited" });
    expect(objects().find((o) => o.id === "placed")).toMatchObject({
      view: "hotspots",
    });
  });
});
