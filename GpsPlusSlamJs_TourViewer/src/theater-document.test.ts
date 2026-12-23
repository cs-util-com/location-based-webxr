/**
 * Why these tests matter: this slice decides which takes are in the scene. A
 * take that leaves it without a word is a recording a person has lost.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  freeFrom,
  keptTakes,
  lastDropped,
  NEW_SCENE,
  parseTheaterScene,
  takesReplacedBy,
  theaterDocumentActions as act,
  theaterDocumentReducer as reduce,
  type NewTake,
  type TheaterDocumentState,
} from "./theater-document";

type Action = Parameters<typeof reduce>[1];

/** Every action has to change something, or the test tests nothing. */
function run(
  actions: readonly Action[],
  from: TheaterDocumentState = reduce(undefined, { type: "start" }),
): TheaterDocumentState {
  let state = from;
  for (const action of actions) {
    const next = reduce(state, action);
    if (next === state) throw new Error(`${action.type} changed nothing`);
    state = next;
  }
  return state;
}

/** A take of ten seconds unless told otherwise. */
const take = (takeId: string, more: Partial<NewTake> = {}): NewTake => ({
  takeId,
  actorId: "king",
  startS: 0,
  lengthS: 10,
  againId: null,
  ...more,
});
const kept = (t: NewTake): Action[] => [
  act.takeRecorded(t),
  act.takeKept({ takeId: t.takeId }),
];
const dropped = (t: NewTake): Action[] => [
  act.takeRecorded(t),
  act.takeDropped(),
];
const statuses = ({ scene }: TheaterDocumentState): Record<string, string> =>
  Object.fromEntries(scene.takes.map((t) => [t.takeId, t.status]));

describe("a new scene", () => {
  it("has the three figures the app draws itself, and no take", () => {
    const { scene, draft } = run([]);
    expect(scene.actors.map((a) => a.libraryId)).toEqual([
      "builtin:king",
      "builtin:jester",
      "builtin:squirrel",
    ]);
    expect(scene.takes).toEqual([]);
    expect(draft).toBeNull();
    expect(parseTheaterScene(NEW_SCENE)).toEqual(NEW_SCENE);
  });
});

describe("keeping a take", () => {
  // Why this test matters: a new take never replaces an old one silently. The
  // old one is told as replaced, and an undo brings it back.
  it("replaces what it overlaps, until that is undone", () => {
    const state = run([
      ...kept(take("a")),
      ...kept(take("b", { startS: 10 })),
      ...kept(take("jester", { actorId: "jester" })),
      ...kept(take("c", { startS: 5 })),
    ]);
    expect(statuses(state)).toEqual({
      a: "replaced",
      b: "replaced",
      jester: "kept",
      c: "kept",
    });
    const undone = run([act.undone()], state);
    expect(statuses(undone)).toEqual({
      a: "kept",
      b: "kept",
      jester: "kept",
      c: "deleted",
    });
    expect(statuses(run([act.redone()], undone))).toEqual(statuses(state));
  });

  // Why this test matters: a person who retakes the king and starts later
  // would otherwise have him twice in the scene.
  it("replaces the take it was made again for, also without overlap", () => {
    const again = take("b", { startS: 30, againId: "a" });
    const before = run(kept(take("a")));
    expect(takesReplacedBy(before.scene, again).map((t) => t.takeId)).toEqual([
      "a",
    ]);
    const state = run(kept(again), before);
    expect(statuses(state)).toEqual({ a: "replaced", b: "kept" });
    expect(statuses(run([act.undone()], state))["a"]).toBe("kept");
  });

  it("leaves takes that only touch it", () => {
    const state = run([
      ...kept(take("a")),
      ...kept(take("c", { startS: 20 })),
      ...kept(take("b", { startS: 10 })),
    ]);
    expect(keptTakes(state.scene).map((t) => t.takeId)).toEqual([
      "a",
      "c",
      "b",
    ]);
  });

  // Why this test matters: an answer of the storage can come after the person
  // has gone on; it must not keep a take nobody decided about.
  it("keeps the take it names and no other", () => {
    const state = run([act.takeRecorded(take("a"))]);
    expect(reduce(state, act.takeKept({ takeId: "b" }))).toBe(state);
    const none = run(kept(take("a")));
    expect(reduce(none, act.takeKept({ takeId: "a" }))).toBe(none);
  });
});

describe("undo and redo", () => {
  it("brings a deleted take back, and takes the undo back too", () => {
    const state = run([...kept(take("a")), act.takeDeleted({ takeId: "a" })]);
    expect(statuses(state)).toEqual({ a: "deleted" });
    const undone = run([act.undone()], state);
    expect(statuses(undone)).toEqual({ a: "kept" });
    expect(statuses(run([act.redone()], undone))).toEqual({ a: "deleted" });
  });

  // Why this test matters: a redo of a step that no longer fits would put a
  // second king over the one just kept.
  it("has nothing to redo once a new take is kept", () => {
    const state = run([
      ...kept(take("a")),
      act.undone(),
      act.redone(),
      act.undone(),
      ...kept(take("b")),
    ]);
    expect(state.future).toEqual([]);
    expect(reduce(state, act.redone())).toBe(state);
    expect(statuses(state)).toEqual({ a: "deleted", b: "kept" });
    expect(statuses(run([act.undone()], state))).toEqual({
      a: "deleted",
      b: "deleted",
    });
  });

  it("says what it would undo and redo", () => {
    const state = run([
      ...kept(take("a")),
      act.takeDeleted({ takeId: "a" }),
      act.undone(),
    ]);
    expect(state.past.at(-1)).toMatchObject({ kind: "keep", actorId: "king" });
    expect(state.future.at(-1)).toMatchObject({
      kind: "delete",
      actorId: "king",
    });
  });

  it("does nothing at either end", () => {
    const state = run([]);
    expect(reduce(state, act.undone())).toBe(state);
    expect(reduce(state, act.redone())).toBe(state);
  });
});

describe("a dropped take", () => {
  // Why this test matters: Retake is one tap away from Keep.
  it("can be brought back, the last one first", () => {
    const again = take("b", { againId: "x", startS: 3 });
    const state = run([
      ...dropped(take("a")),
      ...dropped(again),
      act.takeBroughtBack(),
    ]);
    expect(state.draft).toEqual(again);
    expect(statuses(state)).toEqual({ a: "dropped" });
  });

  // Why this test matters: a person compares two tries by going back and
  // forth, and neither may be lost on the way.
  it("changes places with the one that waits", () => {
    let state = run([
      ...dropped(take("a")),
      ...dropped(take("b")),
      act.takeRecorded(take("c")),
    ]);
    const seen: (string | undefined)[] = [];
    for (let i = 0; i < 4; i++) {
      seen.push(state.draft?.takeId);
      state = run([act.takeBroughtBack()], state);
    }
    expect(seen).toEqual(["c", "b", "a", "c"]);
    expect(Object.keys(statuses(state)).sort()).toEqual(["a", "c"]);
  });

  // Why this test matters: the person has decided. Offering the old try again
  // at a later start would ask the same question for ever.
  it("is deleted when a take is kept, and is not offered again later", () => {
    const state = run([...dropped(take("a")), ...kept(take("b"))]);
    expect(statuses(state)).toEqual({ a: "deleted", b: "kept" });
    const later = run([act.sceneOpened(parseTheaterScene(state.scene))]);
    expect(lastDropped(later.scene)).toBeUndefined();
    expect(reduce(later, act.takeBroughtBack())).toBe(later);
    // An undo is about the scene, not about what was offered.
    expect(statuses(run([act.undone()], state))["a"]).toBe("deleted");
  });

  it("is still offered after a restart when no take was kept since", () => {
    const state = run(dropped(take("a")));
    const later = run([
      act.sceneOpened(parseTheaterScene(state.scene)),
      act.takeBroughtBack(),
    ]);
    expect(later.draft).toEqual(take("a"));
  });

  it("is told per actor", () => {
    const { scene } = run([
      ...dropped(take("a")),
      ...dropped(take("b", { actorId: "jester" })),
    ]);
    expect(lastDropped(scene)?.takeId).toBe("b");
    expect(lastDropped(scene, "king")?.takeId).toBe("a");
    expect(lastDropped(scene, "squirrel")).toBeUndefined();
  });
});

describe("a take that waits", () => {
  // Why this test matters: a second recording that took its place would leave
  // the first one with nothing that points to it.
  it("is not pushed out by another", () => {
    const state = run([act.takeRecorded(take("a"))]);
    expect(reduce(state, act.takeRecorded(take("b")))).toBe(state);
  });

  it.each([
    ["an id that is there already", { takeId: "old" }],
    ["an id that is no folder name", { takeId: "../old" }],
    ["an actor nobody knows", { actorId: "queen" }],
    ["no length", { lengthS: 0 }],
    ["a start that is not a number", { startS: Number.NaN }],
    ["a start before the scene", { startS: -1 }],
  ])("is not taken with %s", (_name, wrong) => {
    const state = run(kept(take("old")));
    expect(reduce(state, act.takeRecorded(take("new", wrong)))).toBe(state);
  });
});

describe("deleting", () => {
  it("takes out only a take of the scene", () => {
    const state = run([...kept(take("a")), ...dropped(take("b"))]);
    for (const takeId of ["b", "nobody"]) {
      expect(reduce(state, act.takeDeleted({ takeId }))).toBe(state);
    }
  });
});

describe("purging", () => {
  it("removes takes for good, but none of the scene and not the waiting one", () => {
    const state = run([
      ...kept(take("a")),
      ...kept(take("b", { againId: "a" })),
      act.takeRecorded(take("c", { againId: "a" })),
    ]);
    const purged = run([act.takesPurged({ takeIds: ["a", "b", "c"] })], state);
    expect(statuses(purged)).toEqual({ b: "kept" });
    expect(purged.scene.takes[0]!.againId).toBeNull();
    expect(purged.draft).toEqual(take("c"));
    expect(reduce(purged, act.takesPurged({ takeIds: ["b", "c", "x"] }))).toBe(
      purged,
    );
  });

  // Why this test matters: the newest king was deleted and purged. The undo
  // of keeping him must still give back the one he had replaced.
  it("leaves an undo what it did to the other takes", () => {
    const state = run([
      ...kept(take("a")),
      ...kept(take("b")),
      act.takeDeleted({ takeId: "b" }),
      act.takesPurged({ takeIds: ["b"] }),
    ]);
    expect(state.past).toHaveLength(2);
    expect(statuses(run([act.undone()], state))).toEqual({ a: "kept" });
  });

  // Why this test matters: a redo without the purged take would take the old
  // king out and put nobody in his place.
  it("ends the redo at the step of a purged take", () => {
    const undone = run([
      ...kept(take("a")),
      ...kept(take("b")),
      ...kept(take("c", { startS: 5 })),
      act.undone(),
      act.undone(),
    ]);
    const state = run([act.takesPurged({ takeIds: ["c"] })], undone);
    expect(state.future).toHaveLength(1);
    const redone = run([act.redone()], state);
    expect(statuses(redone)).toEqual({ a: "replaced", b: "kept" });
    // The step after it goes too: keeping c did not name a, which b had
    // replaced, so that c would now lie over a.
    const none = run([act.takesPurged({ takeIds: ["b"] })], undone);
    expect(none.future).toEqual([]);
    expect(statuses(none)).toEqual({ a: "kept", c: "deleted" });
  });
});

describe("the first free moment of an actor", () => {
  it("is past takes that touch, in whatever order they were kept", () => {
    const { scene } = run([
      ...kept(take("b", { startS: 10 })),
      ...kept(take("a")),
      ...kept(take("d", { startS: 30 })),
      ...kept(take("j", { actorId: "jester", startS: 20 })),
    ]);
    expect(freeFrom(scene, "king", 0)).toBe(20);
    expect(freeFrom(scene, "king", 20)).toBe(20);
    expect(freeFrom(scene, "king", 35)).toBe(40);
    expect(freeFrom(scene, "squirrel", 3)).toBe(3);
  });
});

describe("a scene file", () => {
  const king = { actorId: "king", libraryId: "builtin:king", name: "King" };
  const first = {
    takeId: "a",
    actorId: "king",
    startS: 0,
    lengthS: 10,
    againId: null,
    status: "kept",
  };
  const file = { version: 1, actors: [king], takes: [first] };
  /** A second take, right after the first one. */
  const withTake = (more: object) => ({
    ...file,
    takes: [first, { ...first, takeId: "b", startS: 10, ...more }],
  });
  const withActor = (more: object) => ({
    ...file,
    actors: [king, { ...king, actorId: "b", ...more }],
  });

  it("is read as it is", () => {
    for (const good of [file, withTake({}), withActor({})]) {
      expect(parseTheaterScene(JSON.parse(JSON.stringify(good)))).toEqual(good);
    }
  });

  // Why this test matters: a scene whose figure is not in this library is
  // still the person's recording. The host shows a placeholder.
  it("may name a figure nobody knows", () => {
    const actor = { libraryId: "somewhere-else:dragon" };
    expect(parseTheaterScene(withActor(actor)).actors[1]).toMatchObject(actor);
  });

  it("may lack the take a take was made again for", () => {
    const { againId: _none, ...old } = first;
    const read = parseTheaterScene({ ...file, takes: [old] });
    expect(read.takes[0]!.againId).toBeNull();
  });

  // Why these tests matter: a file is data from outside. A wrong one must be
  // refused with a word about where, not show half a scene or write outside
  // its folder.
  it.each([
    ["nothing", null, /not an object/],
    ["a list", [], /not an object/],
    ["a later version", { ...file, version: 2 }, /version 2/],
    ["no actors", { ...file, actors: {} }, /actors/],
    ["no takes", { ...file, takes: undefined }, /takes/],
    ["an actor that is none", { ...file, actors: [3] }, /actor 1/],
    ["an actor without a name", withActor({ name: 3 }), /actor 2.*name/],
    ["an actor without a figure", withActor({ libraryId: "" }), /2.*libraryId/],
    ["an actor's id with a path", withActor({ actorId: "a/b" }), /2.*actorId/],
    ["one actor twice", withActor({ actorId: "king" }), /actorId king twice/],
    ["a take that is none", { ...file, takes: ["a"] }, /take 1/],
    ["a take's id with a path", withTake({ takeId: ".." }), /take 2.*takeId/],
    ["one take twice", withTake({ takeId: "a" }), /takeId a twice/],
    ["a take of nobody", withTake({ actorId: "x" }), /take b has no actor/],
    ["a start before 0", withTake({ startS: -1 }), /take 2.*startS/],
    ["a start as text", withTake({ startS: "10" }), /take 2.*startS/],
    ["no length", withTake({ lengthS: 0 }), /take 2.*lengthS/],
    ["an unknown status", withTake({ status: "lost" }), /take 2.*status/],
    ["a wrong againId", withTake({ againId: 3 }), /take 2.*againId/],
    ["one actor in two places", withTake({ startS: 9 }), /a and b.*overlap/],
  ])("is refused with %s", (_name, value, words) => {
    expect(() => parseTheaterScene(value)).toThrow(words);
  });
});

// Why this test matters: other hosts load a scene without the tour, AR and
// the page. One import would bring all of it along, and nothing else would
// notice.
it("reaches no module of a tour, of AR or of a page", () => {
  const start = fileURLToPath(new URL("theater-document.ts", import.meta.url));
  const packages = new Set<string>();
  const seen = new Set<string>();
  const visit = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    const names = readFileSync(file, "utf8").matchAll(
      /(?:^\s*(?:import|export)\s+(?:[^'";]*?\sfrom\s+)?|\bimport\(\s*)["']([^"']+)["']/gm,
    );
    for (const [, name] of names) {
      if (name!.startsWith(".")) visit(resolve(dirname(file), `${name}.ts`));
      else packages.add(name!);
    }
  };
  visit(start);
  expect([...seen]).toEqual([start]);
  expect([...packages].sort()).toEqual([
    "@reduxjs/toolkit",
    "gps-plus-slam-app-framework/utils/json-guards",
  ]);
});
