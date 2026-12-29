/**
 * Why these tests matter: one tap changes a whole play. A cut-in that was
 * acted live and is lost by that, or two lines that change places, may be
 * noticed only when the play is shown to somebody.
 */
import {
  array,
  assert,
  boolean,
  integer,
  nat,
  property,
  record,
} from "fast-check";
import { expect, it } from "vitest";
import { madePlays, type MadePlay } from "../test-support/made-plays";
import {
  parseTheaterScene,
  takesToEdit,
  theaterDocumentActions as act,
  theaterDocumentReducer as reduce,
} from "../theater-document";
import { LONG_S } from "./pause-tidy";
import { lanesOf, pauseOf, type LaneSpeech, type Lane } from "./speech-lanes";

const EXACT_S = 3e-6;
const RUNS = { numRuns: 400 };

/** Who of two is first; 0 when they begin at once, but for the rounding. */
const orderOf = (offS: number): number =>
  Math.abs(offS) < EXACT_S ? 0 : Math.sign(offS);

const lanes = ({ state, blocks }: MadePlay): readonly Lane[] =>
  lanesOf(takesToEdit(state), blocks);
const speechesOf = (play: MadePlay): LaneSpeech[] =>
  lanes(play).flatMap((lane) => lane.speeches);
const pausesOf = (play: MadePlay) => {
  const all = lanes(play);
  return all.flatMap((lane) => lane.speeches).map((one) => pauseOf(all, one)!);
};
/** What is wrong in a play, said at once: an `expect` for each speech and each
 *  two of them takes longer than all that is tested. */
const expectNone = (wrong: readonly string[]): void =>
  expect(wrong).toEqual([]);
const tidied = (play: MadePlay): MadePlay => ({
  ...play,
  state: reduce(play.state, act.pausesTidied({ blocks: play.blocks })),
});

/** A play, also one that somebody has pulled about and cropped. */
const plays = record({
  play: madePlays(),
  pulls: array(
    record({
      ...{ nth: nat(40), crops: boolean() },
      ms: integer({ min: -4000, max: 6000 }),
    }),
    {
      maxLength: 4,
    },
  ),
}).map(({ play, pulls }) =>
  pulls.reduce((now, { nth, ms, crops }) => {
    const all = speechesOf(now);
    const one = all[nth % (all.length || 1)];
    if (one === undefined) return now;
    const speech = { takeId: one.takeId, index: one.index };
    const { blocks } = now;
    const edit = { speech, byS: ms / 1000, blocks };
    const action = crops
      ? act.speechCropped({ ...edit, end: "end" })
      : act.speechMoved(edit);
    return { ...now, state: reduce(now.state, action) };
  }, play),
);

it("makes no pause longer, and none before the first word shorter", () => {
  assert(
    property(plays, (play) => {
      const [was, is] = [pausesOf(play), pausesOf(tidied(play))];
      expect(is).toHaveLength(was.length);
      expectNone(
        was.flatMap(({ pauseS, after }, i) => {
          const now = is[i]!.pauseS;
          const isLeft = after === null || pauseS <= LONG_S;
          const leastS = isLeft ? pauseS : 0.4;
          const isRight = now < pauseS + EXACT_S && now > leastS - EXACT_S;
          return isRight ? [] : [`${i}: ${pauseS} is ${now}`];
        }),
      );
    }),
    RUNS,
  );
});

it("changes no overlap and no order, loses no word, and is read back equal", () => {
  assert(
    property(plays, (play) => {
      const after = tidied(play);
      const [was, is] = [speechesOf(play), speechesOf(after)];
      expect(is.map((one) => one.takeId)).toEqual(was.map((one) => one.takeId));
      const wrong: string[] = [];
      was.forEach((a, i) => {
        for (const of of ["len", "from", "cutA", "cutB"] as const) {
          const isSame = Math.abs(is[i]![of] - a[of]) < EXACT_S;
          if (!isSame) wrong.push(`${of} of ${i}: ${a[of]} is ${is[i]![of]}`);
        }
        for (let n = 0; n < i; n++) {
          const b = was[n]!;
          const [first, second] = a.at < b.at ? [a, b] : [b, a];
          const [offS, isS] = [a.at - b.at, is[i]!.at - is[n]!.at];
          const isInOrder = orderOf(isS) === orderOf(offS);
          const isAtOnce = first.at + first.len > second.at;
          const isKept = !isAtOnce || Math.abs(isS - offS) < EXACT_S;
          if (!isInOrder || !isKept) {
            wrong.push(`from ${n} to ${i}: ${offS} is ${isS}`);
          }
        }
      });
      expectNone(wrong);
      const { scene } = after.state;
      expect(parseTheaterScene(JSON.parse(JSON.stringify(scene)))).toEqual(
        scene,
      );
    }),
    RUNS,
  );
});

it("changes nothing the second time, and an undo gives the play of before", () => {
  assert(
    property(plays, (play) => {
      const once = tidied(play);
      expect(tidied(once).state).toBe(once.state);
      if (once.state === play.state) return;
      const undone = reduce(once.state, act.undone());
      expect(undone.scene).toEqual(play.state.scene);
      expect(reduce(undone, act.redone()).scene).toEqual(once.state.scene);
    }),
    RUNS,
  );
});
