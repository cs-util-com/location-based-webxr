/**
 * Why these tests matter: a play is moved about by small pulls, hundreds of
 * them. One word that is lost, or shifted against the others, is not noticed
 * until the play is shown to somebody.
 */
import {
  array,
  assert,
  boolean,
  constantFrom,
  integer,
  nat,
  property,
  record,
} from "fast-check";
import { describe, expect, it } from "vitest";
import { madePlays, type MadePlay } from "../test-support/made-plays";
import {
  keptTakes,
  parseTheaterScene,
  takesToEdit,
  theaterDocumentActions as act,
  theaterDocumentReducer as reduce,
  type TheaterDocumentState,
} from "../theater-document";
import { lanesOf, type Lane, type LaneSpeech } from "./speech-lanes";
import { cropOf, moveOf } from "./speech-moves";

/** The prototype pages, whose rules these are, run as they are. */
const page = async (path: string): Promise<unknown> =>
  import(
    /* @vite-ignore */ new URL(
      `../../public/prototypes/${path}`,
      import.meta.url,
    ).href
  );
type Speeches = Pick<Lane, "speeches">;
interface Which {
  readonly lane: number;
  readonly index: number;
}
const { pull } = (await page("theater-pauses/pauses.js")) as {
  pull: (
    lanes: readonly Speeches[],
    what: Which & { readonly by: number },
    how: { readonly keepsOrder: boolean; readonly only: boolean },
  ) => { readonly lanes: readonly Speeches[] };
};
const { crop } = (await page("theater-timeline-2/edit.js")) as {
  crop: (
    lanes: readonly Speeches[],
    what: Which & { readonly end: "start" | "end" },
    by: number,
  ) => { readonly lanes: readonly Speeches[] };
};

const EXACT_S = 3e-6;

/** Which speech, counted over all lanes, and by how much. */
const edits = record({
  nth: nat(40),
  byS: integer({ min: -6000, max: 6000 }).map((n) => n / 1000),
  crops: boolean(),
  only: boolean(),
  end: constantFrom("start" as const, "end" as const),
});
const someEdits = array(edits, { maxLength: 6 });

const lanes = ({ state, blocks }: MadePlay): readonly Lane[] =>
  lanesOf(takesToEdit(state), blocks);
const speechesOf = (play: MadePlay): LaneSpeech[] =>
  lanes(play).flatMap((lane) => lane.speeches);

/** The action for an edit, `null` in a play in which nobody speaks. */
function actionOf(
  play: MadePlay,
  { nth, byS, crops, end, only }: { nth: number } & Parameters<typeof made>[2],
) {
  const speech = speechesOf(play)[nth % (speechesOf(play).length || 1)];
  return speech ? made(play, speech, { byS, crops, end, only }) : null;
}
function made(
  { blocks }: MadePlay,
  { takeId, index }: LaneSpeech,
  {
    byS,
    crops,
    end,
    only,
  }: { byS: number; crops: boolean; end: "start" | "end"; only: boolean },
) {
  const speech = { takeId, index };
  return crops
    ? act.speechCropped({ speech, end, byS, blocks })
    : act.speechMoved({ speech, byS, blocks, ...(only && { only }) });
}

/** The play after some edits, as a person makes them. */
const edited = (
  play: MadePlay,
  all: readonly Parameters<typeof actionOf>[1][],
) =>
  all.reduce((now, edit) => {
    const action = actionOf(now, edit);
    return action ? { ...now, state: reduce(now.state, action) } : now;
  }, play);

/** The times of all takes, each number within what a sum may be off. */
const timesOf = ({ scene, draft }: TheaterDocumentState): string[] =>
  [...scene.takes, ...(draft ? [draft] : [])].map((take) => {
    const { takeId, startS, lengthS, pauses = [] } = take;
    const rests = pauses.flatMap((p) => [p.fromS, p.toS, p.lengthS]);
    const all = [startS, lengthS, ...rests].map((s) => s.toFixed(5));
    return [takeId, ...all].join(" ");
  });

/** The speeches of `b` that are not where they are in `a`. */
function shifted(a: MadePlay, b: MadePlay): unknown[] {
  const [before, after] = [speechesOf(a), speechesOf(b)];
  expect(after.map((s) => s.takeId)).toEqual(before.map((s) => s.takeId));
  return before
    .map((was, i) => ({ was, is: after[i]! }))
    .filter(({ was, is }) =>
      (["at", "len", "from", "cutA", "cutB"] as const).some(
        (of) => Math.abs(is[of] - was[of]) >= EXACT_S,
      ),
    );
}

describe("a play whose takes all run from its start", () => {
  // Why this test matters: the page and the prototype are two pieces of code
  // for one rule. Where they differ, a pull feels different in each.
  it("moves and crops as the prototype pages do", () => {
    assert(
      property(
        madePlays().filter(({ state, blocks }) => {
          const ids = keptTakes(state.scene).map((take) => take.actorId);
          const isOne = new Set(ids).size === ids.length;
          const isRead = Object.values(blocks).every((one) => one !== null);
          const areAtStart = state.scene.takes.every((t) => t.startS === 0);
          return isOne && isRead && areAtStart;
        }),
        edits,
        (play, edit) => {
          const all = lanes(play);
          const flatAll = all.flatMap((l) => l.speeches);
          const speech = flatAll[edit.nth % flatAll.length];
          if (!speech) return;
          const lane = all.findIndex(({ speeches }) =>
            speeches.includes(speech),
          );
          const { index } = speech;
          const ours = speechesOf(edited(play, [edit]));
          // That one keeps a rest at the start of the scene too, before which
          // nobody speaks.
          const later = all.map((one) => ({
            speeches: one.speeches.map((s) => ({ ...s, at: s.at + 0.1 })),
          }));
          const { lanes: theirs } = edit.crops
            ? crop(all, { lane, index, end: edit.end }, edit.byS)
            : pull(
                later,
                { lane, index, by: edit.byS },
                { keepsOrder: true, only: edit.only },
              );
          const flat = theirs
            .flatMap((l) => l.speeches)
            .map((s) => (edit.crops ? s : { ...s, at: s.at - 0.1 }));
          expect(ours).toHaveLength(flat.length);
          ours.forEach((one, i) => {
            expect(Math.abs(one.at - flat[i]!.at)).toBeLessThan(0.0021);
            expect(Math.abs(one.len - flat[i]!.len)).toBeLessThan(0.0021);
          });
        },
      ),
    );
  });
});

describe("any row of edits", () => {
  it("comes back to the play of before when a speech is moved back", () => {
    assert(
      property(
        madePlays({ drafts: true }),
        someEdits,
        edits,
        (play, first, edit) => {
          const before = edited(play, first);
          const there = actionOf(before, { ...edit, crops: false });
          if (there?.type !== act.speechMoved.type) return;
          const move = there.payload as Parameters<typeof moveOf>[2];
          const takes = takesToEdit(before.state);
          const { byS } = moveOf(takes, play.blocks, move);
          // Two that were recorded nearer to each other than a pull may bring
          // them do not come so near again.
          const nearer = { ...move, byS: -0.001 };
          const isFree = moveOf(takes, play.blocks, nearer).byS === -0.001;
          if (byS > 0 && !isFree) return;
          const after = { ...before, state: reduce(before.state, there) };
          const back = act.speechMoved({
            ...{ ...move, blocks: play.blocks, byS: -byS },
          });
          const again = { ...after, state: reduce(after.state, back) };
          expect(shifted(before, again)).toEqual([]);
          // Of a play that nobody has worked on every number is the same.
          if (first.length > 0 || before.state.draft) return;
          expect(timesOf(again.state)).toEqual(timesOf(before.state));
        },
      ),
      { numRuns: 400 },
    );
  });

  it("comes back to the play of before when a speech is cropped back", () => {
    assert(
      property(
        madePlays({ drafts: true }),
        someEdits,
        edits,
        (play, first, edit) => {
          const before = edited(play, first);
          const there = actionOf(before, { ...edit, crops: true });
          if (there?.type !== act.speechCropped.type) return;
          const one = there.payload as Parameters<typeof cropOf>[2];
          const takes = takesToEdit(before.state);
          const { byS } = cropOf(takes, play.blocks, one);
          const after = { ...before, state: reduce(before.state, there) };
          const back = act.speechCropped({
            ...{ ...one, blocks: play.blocks, byS: -byS },
          });
          const again = { ...after, state: reduce(after.state, back) };
          expect(shifted(before, again)).toEqual([]);
        },
      ),
      { numRuns: 400 },
    );
  });

  it("moves all that comes later alike, and nothing that came before", () => {
    assert(
      property(
        madePlays({ drafts: true }),
        someEdits,
        edits,
        (play, first, edit) => {
          const before = edited(play, first);
          const action = actionOf(before, {
            ...{ ...edit, crops: false, only: false },
          });
          if (!action) return;
          const move = action.payload as Parameters<typeof moveOf>[2];
          const takes = takesToEdit(before.state);
          const { byS } = moveOf(takes, play.blocks, move);
          const after = { ...before, state: reduce(before.state, action) };
          const [was, is] = [speechesOf(before), speechesOf(after)];
          const pulled = was.find(
            (s) =>
              s.takeId === move.speech.takeId && s.index === move.speech.index,
          )!;
          was.forEach((s, i) => {
            const d = is[i]!.at - s.at;
            const isLater = s === pulled || s.at >= pulled.at + EXACT_S;
            const isEarlier = s.at < pulled.at - 0.3 - EXACT_S;
            const offS = isLater ? d - byS : isEarlier ? d : 0;
            expect(Math.abs(offS)).toBeLessThan(EXACT_S);
          });
        },
      ),
      { numRuns: 400 },
    );
  });

  it("moves nobody else when it is about one actor alone", () => {
    assert(
      property(
        madePlays({ drafts: true }),
        someEdits,
        edits,
        (play, first, edit) => {
          const before = edited(play, first);
          const alone = { ...edit, crops: false, only: true };
          const action = actionOf(before, alone);
          if (!action) return;
          const move = action.payload as Parameters<typeof moveOf>[2];
          const takes = takesToEdit(before.state);
          const { byS } = moveOf(takes, play.blocks, move);
          const after = { ...before, state: reduce(before.state, action) };
          const [was, is] = [lanes(before), lanes(after)];
          was.forEach((lane, l) => {
            const pulled = lane.speeches.find(
              (s) =>
                s.takeId === move.speech.takeId &&
                s.index === move.speech.index,
            );
            lane.speeches.forEach((s, i) => {
              const isLater = pulled && s.at >= pulled.at;
              const d = is[l]!.speeches[i]!.at - s.at;
              expect(Math.abs(d - (isLater ? byS : 0))).toBeLessThan(EXACT_S);
            });
          });
        },
      ),
      { numRuns: 400 },
    );
  });

  it("lets no actor talk over itself, loses no speech and changes no recorded second", () => {
    assert(
      property(madePlays({ drafts: true }), someEdits, (play, all) => {
        const after = edited(play, all);
        const speeches = speechesOf(after);
        expect(speeches.map((s) => s.takeId)).toEqual(
          speechesOf(play).map((s) => s.takeId),
        );
        for (const lane of lanes(after)) {
          lane.speeches.forEach((s, i) => {
            const before = lane.speeches[i - 1];
            if (!before) return;
            expect(s.at).toBeGreaterThan(before.at + before.len - EXACT_S);
          });
        }
        const { scene, draft } = after.state;
        const was = play.state;
        expect(scene.takes.map((t) => t.takeId)).toEqual(
          was.scene.takes.map((t) => t.takeId),
        );
        expect(scene.takes.map((t) => t.fromS)).toEqual(
          was.scene.takes.map((t) => t.fromS),
        );
        expect(draft?.leftAtS).toBe(was.draft?.leftAtS);
        // One that waits is stored like one in the bin.
        const { over: _over, ...waits } = draft ?? {};
        const bin = draft ? [{ ...waits, status: "dropped" }] : [];
        const stored = { ...scene, takes: [...scene.takes, ...bin] };
        expect(() => parseTheaterScene(stored)).not.toThrow();
      }),
      { numRuns: 400 },
    );
  });

  // Why this test matters: a take that is moved out from under the one that
  // waits would stay in the scene, and its actor be there twice.
  it("is what is seen also when the take that waits is kept", () => {
    assert(
      property(madePlays({ drafts: true }), someEdits, (play, all) => {
        const before = edited(play, all);
        const { draft } = before.state;
        if (!draft) return;
        const keep = act.takeKept({ takeId: draft.takeId });
        const after = { ...before, state: reduce(before.state, keep) };
        const [was, is] = [before, after].map((one) => {
          const inTurn = speechesOf(one).sort((a, b) => a.at - b.at);
          return inTurn.map(({ takeId, at, len }) => ({ takeId, at, len }));
        });
        expect(is!.map((s) => s.takeId).sort()).toEqual(
          was!.map((s) => s.takeId).sort(),
        );
        was!.forEach(({ takeId, at, len }) => {
          const near = is!.filter(
            (s) =>
              s.takeId === takeId &&
              Math.abs(s.at - at) + Math.abs(s.len - len) < EXACT_S,
          );
          expect(near).toHaveLength(1);
        });
        const { scene } = after.state;
        expect(parseTheaterScene(JSON.parse(JSON.stringify(scene)))).toEqual(
          scene,
        );
      }),
      { numRuns: 400 },
    );
  });

  it("is read back equal, and undone and done again to the last bit", () => {
    assert(
      property(madePlays({ drafts: true }), someEdits, (play, all) => {
        const after = edited(play, all).state;
        const { scene } = after;
        expect(parseTheaterScene(JSON.parse(JSON.stringify(scene)))).toEqual(
          scene,
        );
        const steps = after.past.length - play.state.past.length;
        let state = after;
        for (let i = 0; i < steps; i++) state = reduce(state, act.undone());
        expect(state.scene).toEqual(play.state.scene);
        expect(state.draft).toEqual(play.state.draft);
        for (let i = 0; i < steps; i++) state = reduce(state, act.redone());
        expect(state.scene).toEqual(scene);
        expect(state.draft).toEqual(after.draft);
      }),
      { numRuns: 400 },
    );
  });
});
