import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  binnedTakes,
  castInUse,
  hasActor,
  keptTakes,
  NEW_SCENE,
  parseTheaterScene,
  SAME_MOMENT_S,
  sceneToStore,
  takesToEdit,
  theaterDocumentActions as act,
  theaterDocumentReducer as reduce,
  type NewTake,
  type TheaterDocumentState,
  type TheaterScene,
} from "./theater-document";
import { namedLike } from "./theater/actor-names";
import { lanesOf } from "./theater/speech-lanes";

interface OldTake {
  id: string;
  character: string;
  startS: number;
  lengthS: number;
}
/** The history of the prototype page the flow is a port of, run as it is. */
const prototype = (await import(
  /* @vite-ignore */ new URL(
    "../public/prototypes/theater-flow-b-timeline/scene.js",
    import.meta.url,
  ).href
)) as unknown as {
  createHistory: () => {
    takes: OldTake[];
    keep(take: OldTake, againId: string | null, label: string): void;
    remove(id: string, label: string): void;
    undoable: string | null;
    redoable: string | null;
    undo(): void;
    redo(): void;
  };
};

type Simple =
  | "keep"
  | "drop"
  | "bring back"
  | "offer the bin"
  | "undo"
  | "redo"
  | "open"
  | "delete the scene"
  | "name it";
type Edit =
  | {
      readonly do: "record";
      readonly actorId: string;
      readonly startS: number;
      readonly lengthS: number;
      readonly again: number;
    }
  | {
      readonly do: "continue";
      readonly pick: number;
      readonly cutS: number;
      readonly lengthS: number;
      readonly isAgain: boolean;
    }
  | {
      readonly do: "bring the rest";
      readonly pick: number;
      readonly lengthS: number;
    }
  | { readonly do: "delete" | "purge"; readonly pick: number }
  | {
      readonly do: "pin" | "unpin";
      readonly pick: number;
      readonly atS: number;
    }
  | {
      readonly do: "tune" | "withdraw";
      readonly actorId: string;
      readonly of: "voice" | "movement";
      readonly to: number;
    }
  | {
      readonly do: "move" | "crop the start" | "crop the end";
      readonly pick: number;
      readonly byS: number;
    }
  | {
      readonly do: Casting;
      readonly pick: number;
      readonly to: number;
    }
  | { readonly do: Simple };
type Casting =
  "add" | "remove" | "rename" | "recast" | "resize" | "write" | "type";

const seconds = (max: number) =>
  fc.oneof(
    // Whole ones, so that takes touch.
    fc.integer({ min: 1, max }),
    fc.double({ min: 0.3, max, noNaN: true }),
  );
const record: fc.Arbitrary<Edit> = fc.record({
  do: fc.constant("record" as const),
  actorId: fc.constantFrom(...NEW_SCENE.actors.map((actor) => actor.actorId)),
  startS: seconds(30),
  lengthS: seconds(20),
  again: fc.nat({ max: 6 }),
});
const simple = (...names: Simple[]): fc.Arbitrary<Edit> =>
  fc.record({ do: fc.constantFrom(...names) });
const picking = (name: "delete" | "purge"): fc.Arbitrary<Edit> =>
  fc.record({ do: fc.constant(name), pick: fc.nat({ max: 20 }) });
const pinning: fc.Arbitrary<Edit> = fc.record({
  do: fc.constantFrom("pin", "pin", "unpin"),
  pick: fc.nat({ max: 6 }),
  // Also next to each other: nearer than a moment, and just not.
  atS: fc.constantFrom(-1, 0, 1, 1.03, 1.06, 2),
});
/** Goes on from a take, mostly from within it. */
const going: fc.Arbitrary<Edit> = fc.record({
  do: fc.constant("continue" as const),
  pick: fc.nat({ max: 6 }),
  cutS: seconds(15),
  lengthS: seconds(20),
  isAgain: fc.boolean(),
});
const rest: fc.Arbitrary<Edit> = fc.record({
  do: fc.constant("bring the rest" as const),
  pick: fc.nat({ max: 6 }),
  lengthS: seconds(20),
});
const tuning: fc.Arbitrary<Edit> = fc.record({
  do: fc.constantFrom("tune", "tune", "withdraw"),
  actorId: fc.constantFrom(...NEW_SCENE.actors.map((actor) => actor.actorId)),
  of: fc.constantFrom("voice", "movement"),
  to: fc.nat({ max: 3 }),
});
const speaking: fc.Arbitrary<Edit> = fc.record({
  do: fc.constantFrom("move", "crop the start", "crop the end"),
  pick: fc.nat({ max: 12 }),
  byS: fc.integer({ min: -50, max: 50 }).map((n) => n / 10),
});
const casting: fc.Arbitrary<Edit> = fc.record({
  do: fc.constantFrom(
    ...(["add", "remove", "remove", "rename", "recast", "resize"] as const),
    ...(["write", "write", "type"] as const),
  ),
  pick: fc.nat({ max: 5 }),
  to: fc.nat({ max: 3 }),
});
const editsOf = (...more: fc.Arbitrary<Edit>[]): fc.Arbitrary<Edit[]> =>
  fc.array(
    fc.oneof(
      record,
      record,
      simple("keep"),
      simple("keep"),
      simple("drop", "bring back", "undo", "undo", "redo"),
      picking("delete"),
      ...more,
    ),
    { maxLength: 40, size: "max" },
  );
const ALL_EDITS = editsOf(
  picking("purge"),
  pinning,
  pinning,
  going,
  going,
  rest,
  speaking,
  speaking,
  tuning,
  tuning,
  casting,
  casting,
  casting,
  simple("offer the bin", "open", "open", "delete the scene", "name it"),
);

const TWO_MORE: Edit[] = [
  { do: "add", pick: 0, to: 0 },
  { do: "add", pick: 0, to: 0 },
];
const TYPED: Edit = { do: "type", pick: 0, to: 1 };
const OUT: Edit = { do: "remove", pick: 0, to: 0 };
const NAMED: Edit = { do: "rename", pick: 3, to: 2 };

/** Two takes of the king, and pins, taken away as often as they are set. */
const PINNING_EDITS: fc.Arbitrary<Edit[]> = fc
  .array(
    fc.oneof(
      ...(["pin", "pin", "unpin"] as const).map((name) =>
        pinning.map((edit) => ({ ...edit, do: name, pick: 0 }) as Edit),
      ),
      pinning,
      simple("undo", "redo"),
    ),
    { maxLength: 30, size: "max" },
  )
  .map((edits) => [
    ...[0, 30].flatMap((startS): Edit[] => [
      { do: "record", actorId: "king", startS, lengthS: 10, again: 9 },
      { do: "keep" },
    ]),
    ...edits,
  ]);

/** Everybody has a take in the bin, which brings its actor back; then they go
 *  and come. */
const GUEST_EDITS: fc.Arbitrary<Edit[]> = fc
  .array(
    fc.oneof(
      fc.record({
        do: fc.constant("remove" as const),
        ...{ pick: fc.nat({ max: 2 }), to: fc.constant(0) },
      }),
      casting,
      simple("bring back", "bring back", "drop", "drop", "keep"),
      simple("undo", "redo", "offer the bin"),
    ),
    { maxLength: 30, size: "max" },
  )
  .map((edits) => [
    ...NEW_SCENE.actors.flatMap(({ actorId }): Edit[] => [
      { do: "record", actorId, startS: 1, lengthS: 10, again: 9 },
      { do: "drop" },
    ]),
    ...edits,
  ]);

/** What is said in every take: each says the same, as long as it is. */
const SAID = [
  { fromS: 0.5, toS: 2 },
  { fromS: 3, toS: 6.5 },
  { fromS: 6.7, toS: 14 },
];
const speechOf = (s: TheaterDocumentState, pick: number) => {
  const takes = takesToEdit(s);
  const blocks = Object.fromEntries(takes.map((t) => [t.takeId, SAID]));
  const all = lanesOf(takes, blocks).flatMap((lane) => lane.speeches);
  const { takeId, index } = all[pick] ?? { takeId: "none", index: 0 };
  return { speech: { takeId, index }, blocks };
};

/** A figure that the app draws, one of the play's own, or a new one. */
function looksOf({ scene }: TheaterDocumentState, to: number, id: string) {
  if (to === 0) return { libraryId: "builtin:king" };
  const own = scene.figures?.[to - 1]?.figureId;
  if (own !== undefined) return { libraryId: `own:${own}` };
  const figureId = id.replace("-", "");
  return { figure: { figureId, heightM: 1, crownTop: 0.1, neck: 0.3 } };
}

/** Also those that somebody who was removed may come back with. */
const NAMES = ["Name", "a", "King", "Jester 2"];
/** What a person did, as an action; a new take gets `id`. */
function actionOf(s: TheaterDocumentState, edit: Edit, id: string) {
  const who = (pick: number): string =>
    s.scene.actors[pick]?.actorId ?? "nobody";
  const picked = (pick: number): string =>
    s.scene.takes[pick]?.takeId ?? "none";
  switch (edit.do) {
    case "record": {
      const { actorId, startS, lengthS, again } = edit;
      const againId = keptTakes(s.scene)[again]?.takeId ?? null;
      return act.takeRecorded({
        takeId: id,
        actorId,
        startS,
        lengthS,
        againId,
      });
    }
    case "continue": {
      const older = keptTakes(s.scene)[edit.pick];
      if (older === undefined) return act.takeDropped();
      const { takeId, actorId, startS } = older;
      return act.takeRecorded({
        takeId: id,
        actorId,
        startS: startS + edit.cutS,
        lengthS: edit.lengthS,
        againId: edit.isAgain ? picked(edit.pick + 1) : null,
        continuesId: takeId,
        joint: { shift: [edit.cutS, 0, 0], turn: 0, around: [0, 0] },
      });
    }
    case "bring the rest":
      return act.restBrought({
        takeId: picked(edit.pick),
        recordedS: edit.lengthS,
      });
    case "keep":
      return act.takeKept({ takeId: s.draft?.takeId ?? "none" });
    case "drop":
      return act.takeDropped();
    case "bring back":
      return act.takeBroughtBack();
    case "offer the bin":
      return act.binOffered();
    case "delete":
      return act.takeDeleted({ takeId: picked(edit.pick) });
    case "pin":
      return act.pinSet({
        takeId: picked(edit.pick),
        pin: {
          atS: edit.atS,
          shift: [s.past.length, 0, 0],
          turn: 0,
          size: 1,
          nod: 0,
          roll: 0,
          lookAt: null,
        },
        around: [0, 0, 0],
      });
    case "unpin":
      return act.pinRemoved({ takeId: picked(edit.pick), atS: edit.atS });
    case "tune": {
      const { actorId, of, to } = edit;
      const settings = to === 0 ? null : { amount: to };
      return act.settingsSet({ actorId, of, settings });
    }
    case "move":
      return act.speechMoved({ ...speechOf(s, edit.pick), byS: edit.byS });
    case "crop the start":
    case "crop the end": {
      const end = edit.do === "crop the start" ? "start" : "end";
      return act.speechCropped({
        ...{ ...speechOf(s, edit.pick), end, byS: edit.byS },
      });
    }
    case "add":
      return act.actorAdded({
        ...{ actorId: `of-${id}`, name: "A" },
        ...looksOf(s, edit.to, id),
      });
    case "remove":
      return act.actorRemoved({ actorId: who(edit.pick) });
    case "rename":
      return act.actorRenamed({
        ...{ actorId: who(edit.pick), name: NAMES[edit.to]! },
      });
    case "recast":
      return act.actorRecast({
        ...{ actorId: who(edit.pick), ...looksOf(s, edit.to, id) },
      });
    case "resize": {
      const change =
        edit.to > 1 ? { heightM: edit.to } : { neck: 0.3 + edit.to / 10 };
      return act.figureChanged({ actorId: who(edit.pick), change });
    }
    case "write": {
      // Of who plays, of somebody new, and of one who was taken out.
      const isNew = edit.to > 0;
      const back = s.scene.removed?.[edit.to - 1];
      const libraryId = "none:name";
      const one = back ?? { actorId: `of-${id}`, name: "A", libraryId };
      const actorId = isNew ? one.actorId : who(0);
      const line = { id, actorId, text: `Line ${id}` };
      const isOut = edit.pick === 0;
      return act.textSet({
        parts: isOut ? [] : [{ lines: [line] }],
        ...(isNew && { cast: [one] }),
      });
    }
    case "type": {
      const name = s.scene.actors[edit.pick]?.name ?? "Nobody";
      const typed = `${name}: Typed ${id}`;
      return act.textTyped(edit.to === 0 ? null : typed);
    }
    case "withdraw":
      return act.settingsWithdrawn(edit);
    case "purge":
      return act.takesPurged({ takeIds: [picked(edit.pick)] });
    case "undo":
      return act.undone();
    case "redo":
      return act.redone();
    case "open":
      return act.sceneOpened(NEW_SCENE);
    case "delete the scene":
      return act.sceneDeleted();
    case "name it":
      return act.sceneNamed(`Scene ${id}`);
  }
}

/** Every state on the way through `edits`, the empty scene first. */
function through(edits: readonly Edit[]): TheaterDocumentState[] {
  const states = [reduce(undefined, { type: "start" })];
  edits.forEach((edit, i) => {
    const s = states.at(-1)!;
    states.push(reduce(s, actionOf(s, edit, `take-${i}`)));
  });
  return states;
}

const timesOf = ({ startS, lengthS, pauses }: NewTake) => ({
  ...{ startS, lengthS, pauses },
});

/** `s` without the take that waits, when a step takes its actor out or in:
 *  that step is held up by it. */
const unheld = (s: TheaterDocumentState): TheaterDocumentState =>
  [...s.past, ...s.future].some(
    (step) =>
      (step.plays && step.actorId === s.draft?.actorId) ||
      step.words?.cast.some((one) => one.actorId === s.draft?.actorId),
  )
    ? reduce(s, act.takeDropped())
    : s;
const undoAll = (s: TheaterDocumentState): TheaterDocumentState =>
  s.past.length > 0 ? undoAll(reduce(s, act.undone())) : s;
const redoAll = (s: TheaterDocumentState): TheaterDocumentState =>
  s.future.length > 0 ? redoAll(reduce(s, act.redone())) : s;

/** The end of a take that was moved may be off by the last digit. */
const ROUNDING_S = 1e-6;

describe("the scene, whatever is done to it", () => {
  // Why this test matters: one figure in two places at once cannot be played,
  // and a scene file that holds it is refused. So a scene that could not be
  // read back must never come about, after any edit, undo or purge.
  it("has one character in one place at a time, and is read back equal", () => {
    fc.assert(
      fc.property(ALL_EDITS, (edits) => {
        for (const { scene } of through(edits)) {
          for (const a of keptTakes(scene)) {
            for (const b of keptTakes(scene)) {
              const apart =
                a === b ||
                a.actorId !== b.actorId ||
                a.startS + a.lengthS <= b.startS + ROUNDING_S ||
                b.startS + b.lengthS <= a.startS + ROUNDING_S;
              expect(apart, `${a.takeId} and ${b.takeId}`).toBe(true);
            }
          }
          const read: unknown = JSON.parse(JSON.stringify(scene));
          expect(parseTheaterScene(read)).toEqual(scene);
        }
      }),
    );
  });

  // Why this test matters: of two pins at one moment only one can be seen, and
  // the next change begins from the other.
  it("has never two pins at one moment", () => {
    fc.assert(
      fc.property(PINNING_EDITS, (edits) => {
        for (const { scene } of through(edits)) {
          for (const { takeId, pins = [] } of scene.takes) {
            const bases = scene.actors.flatMap(({ base }) =>
              base?.takeId === takeId ? [base] : [],
            );
            const at = [...pins, ...bases].map((one) => one.atS);
            at.sort((a, b) => a - b);
            at.slice(1).forEach((atS, i) => {
              expect(atS - at[i]!).toBeGreaterThanOrEqual(SAME_MOMENT_S);
            });
          }
        }
      }),
      { numRuns: 300 },
    );
  });

  // Why this test matters: a take that no list names is a recording that can
  // neither be brought back nor deleted. The takes of a scene that is closed
  // are in its file; the one that waits is in none.
  it("loses no take but by a purge or with its scene", () => {
    const idsOf = ({ scene, draft }: TheaterDocumentState): string[] => [
      ...scene.takes.map((t) => t.takeId),
      ...(draft ? [draft.takeId] : []),
    ];
    fc.assert(
      fc.property(ALL_EDITS, (edits) => {
        const states = through(edits);
        edits.forEach((edit, i) => {
          const after = idsOf(states[i + 1]!);
          expect(new Set(after).size).toBe(after.length);
          const lost = idsOf(states[i]!).filter((id) => !after.includes(id));
          const isOpened = edit.do === "open" && states[i]!.draft === null;
          if (isOpened || edit.do === "delete the scene") return;
          expect(lost.length).toBeLessThanOrEqual(edit.do === "purge" ? 1 : 0);
        });
      }),
    );
  });

  // Why this test matters: a take in the bin that nothing leads back to is as
  // good as deleted, though the page says it is still there.
  it("has a way back for every take in the bin", () => {
    fc.assert(
      fc.property(ALL_EDITS, (edits) => {
        const end = unheld(through(edits).at(-1)!);
        const reached = new Set<string>();
        for (const next of [act.undone(), act.redone()]) {
          let s = end;
          for (let i = 0; i <= end.past.length + end.future.length; i++) {
            for (const { takeId } of keptTakes(s.scene)) reached.add(takeId);
            s = reduce(s, next);
          }
        }
        let s = reduce(end, act.binOffered());
        for (let i = 0; i <= end.scene.takes.length; i++) {
          s = reduce(s, act.takeBroughtBack());
          if (s.draft) reached.add(s.draft.takeId);
        }
        for (const { takeId } of binnedTakes(end.scene)) {
          expect(reached).toContain(takeId);
        }
      }),
    );
  });

  // Why this test matters: undo is the way back from a mistake. It has to
  // lead back through every step and forth again to the same scene, also
  // when takes were purged in between.
  it("comes back to itself through all undos and redos", () => {
    fc.assert(
      fc.property(ALL_EDITS, (edits) => {
        const end = redoAll(unheld(through(edits).at(-1)!));
        expect(redoAll(undoAll(end)).scene).toEqual(end.scene);
        // Every step finds what the one before it left.
        for (let s = end; s.past.length > 0; s = reduce(s, act.undone())) {
          for (const { takeId, to } of s.past.at(-1)!.changes) {
            const take = s.scene.takes.find((t) => t.takeId === takeId);
            expect(take?.status).toBe(to);
          }
          const { cut } = s.past.at(-1)!;
          const older = s.scene.takes.find((t) => t.takeId === cut?.takeId);
          expect(older?.lengthS).toBe(cut?.to);
        }
      }),
      {
        examples: [
          // Somebody gets the name that a waiting text has of one taken out.
          [[...TWO_MORE, TYPED, OUT, NAMED]],
          [[...TWO_MORE, OUT, NAMED, { ...TYPED, pick: 2 }]],
        ],
      },
    );
  });

  // Why this test matters: whoever takes an actor out by mistake, or tries
  // another figure, gets back the play as it was: every take, pin and setting
  // of it, and nobody in another place.
  it("is the same again after an undo of what was done to its actors", () => {
    const casts: readonly string[] = [
      ...["add", "remove", "rename", "recast", "resize", "write"],
    ];
    fc.assert(
      fc.property(ALL_EDITS, (edits) => {
        const states = through(edits);
        edits.forEach((edit, i) => {
          const [before, after] = [states[i]!, states[i + 1]!];
          if (!casts.includes(edit.do) || after === before) return;
          const { scene } = reduce(after, act.undone());
          // Only a redo can still find what was new.
          const isNew = ["add", "recast", "write"].includes(edit.do);
          const what = isNew ? castInUse : (one: TheaterScene) => one;
          // What was typed became the text, and an undo leads to the one before.
          const isUsed = after.scene.parts !== undefined && edit.do === "write";
          const { typed, ...was } = what(before.scene);
          const isBack = !isUsed && typed !== undefined;
          expect(what(scene)).toEqual({ ...was, ...(isBack && { typed }) });
        });
      }),
    );
  });

  // Why this test matters: what is typed is in no other place. Whoever records,
  // casts, or goes back a step meanwhile has not asked for its end.
  it("loses nothing that was typed but by a text, and an undo has that", () => {
    const ends: readonly string[] = ["open", "delete the scene", "type"];
    const mark = ({ scene }: TheaterDocumentState) =>
      /Typed take-\d+$/.exec(scene.typed ?? "")?.[0];
    fc.assert(
      fc.property(ALL_EDITS, (edits) => {
        const states = through(edits);
        edits.forEach((edit, i) => {
          const [before, after] = [states[i]!, states[i + 1]!];
          const was = mark(before);
          if (was === undefined || ends.includes(edit.do)) return;
          // It became the text.
          const isUsed = edit.do === "write" && after.scene.parts !== undefined;
          if (isUsed || mark(after) === was) return;
          expect(["write", "undo", "redo"]).toContain(edit.do);
          const back = edit.do === "undo" ? act.redone() : act.undone();
          expect(mark(reduce(after, back))).toBe(was);
        });
      }),
      { numRuns: 300 },
    );
  });

  // Why this test matters: the actors stand on the stage in a row that a person
  // knows. A place that was noted while somebody was back only for a take in
  // the bin put them into another one.
  it("has its actors in the order of the start after all undos", () => {
    const idsIn = (scene: TheaterScene) => scene.actors.map((o) => o.actorId);
    fc.assert(
      fc.property(GUEST_EDITS, (edits) => {
        const end = through(edits).at(-1)!;
        const { scene, past } = undoAll(reduce(end, act.takeDropped()));
        expect(past).toEqual([]);
        expect(idsIn(scene)).toEqual(idsIn(NEW_SCENE));
        const stored = sceneToStore(end).actors;
        expect(stored).toEqual(reduce(end, act.takeDropped()).scene.actors);
      }),
      { numRuns: 300 },
    );
  });

  // Why this test matters: a person who reads "Record Ada" has to know which
  // one. Who comes back with a take from the bin asked nobody for the name.
  it("has nobody back under a name that somebody else has", () => {
    fc.assert(
      fc.property(GUEST_EDITS, (edits) => {
        const states = through(edits);
        states.slice(1).forEach(({ scene, draft }, i) => {
          const actorId = draft?.actorId;
          if (hasActor(states[i]!.scene, actorId ?? "")) return;
          const guest = scene.actors.find((one) => one.actorId === actorId);
          const same = scene.actors.filter(
            (one) => guest && namedLike(one.name, guest.name),
          );
          expect(same.length).toBeLessThanOrEqual(1);
        });
      }),
      { numRuns: 300 },
    );
  });

  // Why this test matters: this is what is left of a play when it is opened.
  // Were a take left without its actor, the play could not be opened.
  it("can be read back without what is not in use", () => {
    fc.assert(
      fc.property(ALL_EDITS, (edits) => {
        for (const { scene } of through(edits)) {
          const used = castInUse(scene);
          expect(used.takes).toEqual(scene.takes);
          expect(used.actors).toEqual(scene.actors);
          const read: unknown = JSON.parse(JSON.stringify(used));
          expect(parseTheaterScene(read)).toEqual(used);
        }
      }),
    );
  });

  // Why this test matters: a cut is a shorter length and nothing else, and a
  // move another time. Were one lost between undos and redos, a rest would be
  // gone that nobody cut.
  it("undoes to the times the takes were recorded with", () => {
    fc.assert(
      fc.property(ALL_EDITS, (edits) => {
        const recorded = new Map<string, unknown>();
        for (const { draft } of through(edits)) {
          if (draft && !recorded.has(draft.takeId)) {
            recorded.set(draft.takeId, timesOf(draft));
          }
        }
        const { scene, past } = undoAll(unheld(through(edits).at(-1)!));
        expect(past).toEqual([]);
        for (const take of scene.takes) {
          expect(timesOf(take)).toEqual(recorded.get(take.takeId));
        }
      }),
    );
  });

  // Why this test matters: the slice is a port of the prototype's history. It
  // keeps entries that the prototype threw away, and must still show the same
  // scene after a keep, a delete, an undo and a redo.
  it("shows the takes the prototype showed", () => {
    fc.assert(
      fc.property(editsOf(), (edits) => {
        const states = through(edits);
        const old = prototype.createHistory();
        edits.forEach((edit, i) => {
          const before = states[i]!;
          const after = states[i + 1]!;
          if (after !== before) {
            if (edit.do === "keep") {
              const { takeId, actorId, againId, ...span } = before.draft!;
              // The scene lets two takes touch by a rounding of a second, of
              // which the prototype knew nothing.
              const lengthS = span.lengthS - ROUNDING_S;
              old.keep(
                { id: takeId, character: actorId, ...span, lengthS },
                againId,
                "",
              );
            } else if (edit.do === "delete") {
              old.remove(before.scene.takes[edit.pick]!.takeId, "");
            } else if (edit.do === "undo") old.undo();
            else if (edit.do === "redo") old.redo();
          }
          expect(keptTakes(after.scene).map((t) => t.takeId)).toEqual(
            old.takes.map((t) => t.id),
          );
          expect(after.past.length > 0).toBe(old.undoable !== null);
          expect(after.future.length > 0).toBe(old.redoable !== null);
        });
      }),
    );
  });
});
