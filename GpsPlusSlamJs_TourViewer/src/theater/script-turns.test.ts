/**
 * Why these tests matter: whoever acts looks at the stage and not at the
 * phone. A line that ends by itself, a voice that is taken for a silent line,
 * or a try that is lost costs the whole take. The prototype was gone through
 * by hand, so the first test holds the rules to it.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { ScriptPart } from "./play-script";
import {
  FOLLOWING,
  follow,
  isFree,
  LEAD_S,
  lineAt,
  REST_S,
} from "./script-follow";
import {
  BREATH_S,
  breathBefore,
  canCut,
  createRun,
  lengthOf,
  ownKept,
  reduce,
  roleOf,
  soundingAt,
  untilOwn,
  type OwnSaid,
  type ScriptAction,
  type ScriptRun,
} from "./script-turns";

const line = (id: string, actorId: string, text: string) => ({
  ...{ id, actorId, text },
});
/** Ada is acted, the king is recorded, the squirrel is not. */
const PARTS: readonly ScriptPart[] = [
  {
    lines: [
      line("0", "ada", "Good morning, my King."),
      line("1", "king", "Who has taken my crown?"),
      line("2", "ada", "(bows) Perhaps it went for a walk."),
      line("3", "squirrel", "Crowns have no legs. I checked."),
    ],
  },
  {
    lines: [
      line("4", "king", "I looked under the throne."),
      line("5", "squirrel", "That nut is mine."),
      line("6", "ada", "Then let us look up in the tree."),
      line("7", "ada", "Now."),
      line("8", "king", "In the tree?"),
      line("9", "ada", "For the view."),
    ],
  },
];
const voiceS = { "1": 4, "4": 5, "8": 3 };
const created = () => createRun({ parts: PARTS, actorId: "ada", voiceS });
const start = (now = 10) => reduce(created(), { type: "start", now });
const heard = (fromS: number, toS: number) => ({ fromS, toS });
/** The first own line said from 11 to 13, tapped at 14. */
const afterFirst = () =>
  reduce(start(), { type: "said", now: 14, voice: heard(11, 13) });
/** The king speaks from 14.35 to 18.35; the own line cuts in at 16.35. */
const cutIn = () => reduce(afterFirst(), { type: "cut", now: 16.35 });

const step = fc.record({
  type: fc.constantFrom(
    // More of what goes on: else few walks come to the end.
    ...(["tick", "tick", "said", "said", "said", "cut", "cut"] as const),
    ...(["again", "back", "pause", "resume"] as const),
  ),
  // Whole tenths: any double would nearly always be next to nothing.
  afterS: fc.integer({ min: 0, max: 60 }).map((tenths) => tenths / 10),
  hasSpoken: fc.boolean(),
  index: fc.nat({ max: 10 }),
});
const steps = fc.array(step, { maxLength: 80, size: "max" });

describe("any way through a play", () => {
  // The prototype page is the measure.
  it("is the one of the prototype", async () => {
    const load = async (path: string) => {
      const url = new URL(`../../public/prototypes/${path}`, import.meta.url);
      return (await import(/* @vite-ignore */ url.href)) as Record<
        string,
        (...args: unknown[]) => unknown
      >;
    };
    const turns = await load("theater-record-with-text/turns.js");
    const page = await load("theater-script-page/follow.js");
    const lines = PARTS.flatMap((part) => part.lines).map((one, index) => ({
      ...{ index, who: one.actorId },
      text: one.text.replaceAll(/\([^)]*\)\s*/g, ""),
    }));
    const seen = { cuts: 0, spare: 0, done: 0, halves: 0 };
    fc.assert(
      fc.property(steps, (all) => {
        let now = 1;
        let here = reduce(created(), { type: "start", now });
        let was = turns["reduce"]!(
          turns["createRun"]!({ lines, who: "ada", voiceS }),
          { type: "start", now },
        );
        // Compared at the end, all at once: each comparison takes far longer
        // than a step.
        const mine: unknown[] = [];
        const its: unknown[] = [];
        /** The most that the two differ in the time until the own turn. */
        let apartS = 0;
        for (const { afterS, ...what } of all) {
          now += afterS;
          const isOwn =
            here.phase === "line" && roleOf(here, here.at) === "own";
          const voice =
            what.hasSpoken && isOwn ? heard(here.beganS!, now) : null;
          const action = { ...what, now, voice };
          const before = here;
          here = reduce(here, action);
          const next = turns["reduce"]!(was, action);
          // What changes nothing gives the same object here too.
          const isSame = [here === before, next === was];
          was = next;
          const plain = (run: unknown) => {
            const { phase, at, beganS, said, spare, cutS, over } =
              run as ScriptRun;
            return {
              ...{ phase, at, beganS, said: plainly(said), cutS, over },
              spare: plainly(spare).sort((a, b) => a.index - b.index),
            };
          };
          // Only here a half try is marked, and a newer one takes its place.
          const halves = [...before.spare, ...here.spare, ...here.said]
            .filter((one) => one.role === "own" && one.isHalf)
            .map(({ index }) => index);
          // So is a voice that did not come to its end.
          const plainly = (list: readonly { readonly index: number }[]) =>
            list.map((one) => {
              if (halves.includes(one.index)) return { index: one.index };
              const { isHalf: _, ...rest } = one as OwnSaid;
              return rest;
            });
          seen.halves += halves.length;
          const mineS = untilOwn(here, now);
          const itsS = turns["untilOwn"]!(was, now) as number | null;
          apartS = Math.max(apartS, Math.abs((mineS ?? 0) - (itsS ?? 0)));
          mine.push({
            ...{ isSame: isSame[0], run: plain(here), canCut: canCut(here) },
            sounding: soundingAt(here, now)?.index,
            kept: plainly(ownKept(here)),
            hasTurn: mineS !== null,
            line: lineAt(here, now),
          });
          its.push({
            ...{ isSame: isSame[1], run: plain(was) },
            canCut: turns["canCut"]!(was),
            sounding: (
              turns["soundingAt"]!(was, now) as { index: number } | null
            )?.index,
            kept: plainly(turns["ownKept"]!(was) as OwnSaid[]),
            hasTurn: itsS !== null,
            line: page["lineAt"]!(was, now),
          });
          seen.cuts += here.cutS === null ? 0 : 1;
          seen.spare += here.spare.length;
          seen.done += here.phase === "done" ? 1 : 0;
        }
        expect(mine).toEqual(its);
        expect(apartS).toBeCloseTo(0, 9);
      }),
      { numRuns: 200 },
    );
    // The comparison says something only where these were met.
    for (const n of Object.values(seen)) expect(n).toBeGreaterThan(50);
  });

  // Why this test matters: the one tape holds every try, and what is stored of
  // it is picked from this list.
  it("knows every try that is kept, in the order of the clock", () => {
    fc.assert(
      fc.property(steps, (all) => {
        let now = 1;
        let run = reduce(created(), { type: "start", now });
        for (const { afterS, ...what } of all) {
          now += afterS;
          const voice = what.hasSpoken ? heard(run.beganS ?? 0, now) : null;
          run = reduce(run, { ...what, now, voice });
          for (const one of [...run.said, ...run.spare]) {
            expect(run.tries).toContain(one);
          }
          const beganS = run.tries.map((one) => one.beganS);
          expect(beganS).toEqual([...beganS].sort((a, b) => a - b));
        }
      }),
    );
  });
});

describe("whose turn it is", () => {
  it("follows the parts one after the other", () => {
    expect(
      created()
        .lines.map(({ id }) => id)
        .join(""),
    ).toBe("0123456789");
  });

  // Why this test matters: an id is any text, also one that every object has.
  it("takes no id for a recording that is none", () => {
    const parts = [{ lines: [line("constructor", "king", "Hm.")] }];
    const run = createRun({ parts, actorId: "ada", voiceS: {} });
    expect(roleOf(run, 0)).toBe("silent");
    expect(lengthOf(run, 0)).toBe(1);
  });

  it("waits with an own line, and passes the others by themselves", () => {
    expect(reduce(start(), { type: "tick", now: 1e6 }).at).toBe(0);
    const king = afterFirst();
    expect(king.beganS).toBeCloseTo(14 + BREATH_S);
    expect(reduce(king, { type: "tick", now: 18.34 }).at).toBe(1);
    expect(reduce(king, { type: "tick", now: 18.36 }).at).toBe(2);
    // Five syllables and two: no note is counted.
    expect(lengthOf(king, 3)).toBeGreaterThan(1);
    expect(breathBefore(king, 3)).toBe(BREATH_S);
    expect(breathBefore(king, 2)).toBe(0);
  });

  it("is not told by a tap that comes too soon", () => {
    const run = start();
    expect(reduce(run, { type: "said", now: 10.1 })).toBe(run);
    const king = afterFirst();
    expect(reduce(king, { type: "cut", now: king.beganS! + 0.1 })).toBe(king);
  });

  it("is over after the last line, and nothing is left to do", () => {
    const parts = [{ lines: [line("0", "ada", "Yes.")] }];
    let run = createRun({ parts, actorId: "ada", voiceS: {} });
    run = reduce(run, { type: "start", now: 0 });
    run = reduce(run, { type: "said", now: 2 });
    // No voice was found, so all of the turn is kept.
    expect(run).toMatchObject({
      ...{ phase: "done", beganS: null },
      said: [{ fromS: 0, toS: 2, isHeard: false }],
    });
    const later: ScriptAction = { type: "tick", now: 9 };
    expect(reduce(run, later)).toBe(run);
    const none = createRun({ parts: [], actorId: "ada", voiceS: {} });
    expect(reduce(none, { type: "start", now: 0 }).phase).toBe("done");
  });
});

describe("cutting in and saying it again", () => {
  it("lets the voice speak on, and whoever is next waits for both", () => {
    const run = cutIn();
    expect(run).toMatchObject({ at: 2, beganS: 16.35 });
    expect(run.cutS).toBeCloseTo(2);
    expect(soundingAt(run, 17)?.index).toBe(1);
    expect(soundingAt(run, 18.4)).toBeNull();
    const said = reduce(run, {
      type: "said",
      now: 17,
      voice: heard(16.4, 16.9),
    });
    expect(said.beganS).toBeCloseTo(18.35 + BREATH_S);
  });

  // Why this test matters: the mouth that moves and the sound that plays are
  // asked of this. The figure whose line only comes next must not speak in the
  // breath before it, nor instead of the one that still speaks.
  it("tells the voice that sounds, not the one that comes next", () => {
    const king = afterFirst();
    expect(soundingAt(king, 14.1)).toBeNull();
    expect(soundingAt(king, 14.35)?.index).toBe(1);
    // The own line is over while the voice below it goes on, and whoever is
    // next has a recording too, or none.
    for (const next of ["king", "squirrel"]) {
      const lines = [
        line("0", "ada", "Good morning."),
        line("1", "king", "Who has taken my crown?"),
        line("2", "ada", "Me."),
        // Only the king has a voice for his.
        line(next === "king" ? "4" : "3", next, "Oh."),
      ];
      const own = createRun({ parts: [{ lines }], actorId: "ada", voiceS });
      let run = reduce(own, { type: "start", now: 10 });
      run = reduce(run, { type: "said", now: 14 });
      run = reduce(run, { type: "cut", now: 16.35 });
      run = reduce(run, { type: "said", now: 17 });
      expect(run.at).toBe(3);
      expect(soundingAt(run, 17.1)).toMatchObject({ index: 1, beganS: 14.35 });
      expect(soundingAt(run, 18.5)).toBeNull();
      const at = soundingAt(run, 18.8);
      expect(at?.index).toBe(next === "king" ? 3 : undefined);
    }
  });

  it("is begun again together with the voice it cut into", () => {
    const again = reduce(cutIn(), { type: "again", now: 18, hasSpoken: true });
    expect(again).toMatchObject({ at: 1, beganS: 18, cutS: null });
  });

  it("goes back to a said line and keeps the old tries", () => {
    let run = reduce(afterFirst(), { type: "tick", now: 19 });
    run = reduce(run, { type: "said", now: 22, voice: heard(19.5, 21) });
    run = reduce(run, { type: "back", index: 0, now: 23 });
    expect(run).toMatchObject({ at: 0, beganS: 23, said: [] });
    run = reduce(run, { type: "said", now: 26, voice: heard(24, 25) });
    expect(ownKept(run).map((one) => one.fromS)).toEqual([24, 19.5]);
  });

  it("keeps a line that was half said when it stops", () => {
    const mine = reduce(afterFirst(), { type: "tick", now: 19 });
    const voice = heard(19.5, 20.5);
    const stopped = reduce(mine, { type: "pause", now: 21, voice });
    expect(ownKept(stopped)).toHaveLength(2);
    expect(reduce(stopped, { type: "resume", now: 30 })).toMatchObject({
      ...{ phase: "line", at: 2, beganS: 30 },
    });
  });
});

describe("a stop in the middle of an own line", () => {
  // Why this test matters: whoever presses stop has often said most of the last
  // line. Without its span nobody would ever know that it is on the tape.
  it("keeps what was said of it, marked as half", () => {
    const run = reduce(afterFirst(), { type: "tick", now: 19 });
    const voice = heard(19.5, 20.5);
    const ended = reduce(run, { type: "end", now: 21, voice });
    expect(ended).toMatchObject({ phase: "done", spare: [] });
    expect(ended.said.at(-1)).toMatchObject({
      ...{ index: 2, beganS: 18.35, endS: 21, isHalf: true },
      ...voice,
    });
    expect(ended.tries).toContain(ended.said.at(-1));
    // Where nothing was heard there is nothing to keep, as in a pause.
    for (const nothing of [{}, { now: 21 }, { now: 21, voice: null }]) {
      const quiet = reduce(run, { type: "end", ...nothing });
      expect(quiet.said.filter((one) => one.role === "own")).toHaveLength(1);
    }
  });

  it("never replaces a whole line by a half one", () => {
    let run = reduce(afterFirst(), { type: "back", index: 0, now: 15 });
    run = reduce(run, { type: "end", now: 17, voice: heard(15.5, 16.5) });
    expect(ownKept(run)).toMatchObject([{ index: 0, fromS: 11 }]);
    expect(ownKept(run)[0]).not.toHaveProperty("isHalf");
  });

  // Why this test matters: a line that was begun, left and begun again is said
  // further the second time. The first word of it alone is worth nothing.
  it("replaces a half line by a newer half one", () => {
    let run = reduce(afterFirst(), { type: "tick", now: 19 });
    run = reduce(run, { type: "pause", now: 20, voice: heard(19, 19.4) });
    run = reduce(run, { type: "resume", now: 21 });
    run = reduce(run, { type: "end", now: 26, voice: heard(21.5, 25) });
    expect(ownKept(run).map((one) => one.fromS)).toEqual([11, 21.5]);
    expect(run.tries.filter(({ index }) => index === 2)).toHaveLength(2);
  });
});

describe("the page of the script", () => {
  // Why this test matters: nothing may scroll in an own line, so the page has
  // to be there when the turn is.
  it("sets off to the own line just before its turn", () => {
    const king = afterFirst();
    expect(lineAt(king, 18.35 - LEAD_S - 0.01)).toBe(1);
    expect(lineAt(king, 18.35 - LEAD_S + 0.01)).toBe(2);
  });

  it("belongs to a finger until a while after it, but never in the own turn", () => {
    const after = (
      ...all: readonly (readonly [Parameters<typeof follow>[1], number])[]
    ) => all.reduce((s, [type, now]) => follow(s, type, now), FOLLOWING);
    const read = after(["touch", 1], ["drift", 1.1], ["lift", 5]);
    expect(isFree(after(["touch", 1], ["drift", 1.1]), 60)).toBe(true);
    expect(isFree(read, 5 + REST_S - 0.01)).toBe(true);
    expect(isFree(read, 5 + REST_S)).toBe(false);
    expect(isFree(after(["touch", 1], ["lift", 1.1]), 1.11)).toBe(false);
    expect(isFree(follow(read, "drift", 6), 7.9)).toBe(true);
    expect(isFree(follow(read, "turn", 5.1), 5.2)).toBe(false);
  });
});
