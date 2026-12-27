/**
 * A take that is acted with the text, from the count to where it waits. What
 * somebody has acted must never be lost, however it ends, and nothing of the
 * others may change before it is kept.
 */

import { describe, expect, it } from "vitest";
import { theaterDocumentActions as doc } from "../theater-document";
import {
  scriptStepped,
  stepTheater,
  theaterReducer,
  type FlowEvent,
  type RunAction,
  type TheaterState,
} from "./theater-session-slice";

const START = theaterReducer(undefined, { type: "start" });
const TEXT = [
  {
    lines: ["king", "jester", "king"].map((actorId, i) => ({
      ...{ id: `${i}`, actorId, text: "Hm." },
    })),
  },
];
function run(s: TheaterState, ...events: FlowEvent[]): TheaterState {
  return events.reduce((now, event) => {
    const { state, refusal } = stepTheater(now, event);
    expect(refusal, `${event.type} in ${now.session.state}`).toBeNull();
    return state;
  }, s);
}
const act = (s: TheaterState, ...actions: RunAction[]): TheaterState =>
  actions.reduce((now, one) => theaterReducer(now, scriptStepped(one)), s);

const WITH_TEXT = theaterReducer(START, doc.textSet({ parts: TEXT }));
const PLACED: FlowEvent[] = [
  ...[{ type: "mic opened" }, { type: "enter ar" }, { type: "place" }],
  { type: "choose", actorId: "king", headS: 0 },
] as FlowEvent[];
const COUNTING = run(WITH_TEXT, ...PLACED, { type: "record", headS: 7 });
const RECORDING = run(COUNTING, { type: "countdown end", takeId: "k" });
/** The first line is said, and the second one of the king is at hand. */
const HALFWAY = act(
  RECORDING,
  { type: "said", now: 3, voice: { fromS: 0.5, toS: 2.5 } },
  { type: "tick", now: 5 },
);

describe("a take with the text", () => {
  // Why this test matters: a text begins with its first line, wherever the play
  // head was left.
  it("counts and records from the first line on", () => {
    expect(COUNTING.session).toMatchObject({ headS: 0, continuesId: null });
    expect(COUNTING.session.script?.phase).toBe("ready");
    expect(RECORDING.session.script).toMatchObject({
      ...{ phase: "line", at: 0, beganS: 0 },
    });
  });

  // Why this test matters: without a text the state is the one it always was.
  it("is one like all others when the actor has no line", () => {
    const s = run(
      ...([START, ...PLACED] as const),
      ...([{ type: "record", headS: 7 }] as const),
      { type: "countdown end", takeId: "k" },
    );
    expect(s.session.headS).toBe(7);
    expect(s.session).not.toHaveProperty("script");
    expect(act(s, { type: "tick", now: 1 })).toBe(s);
  });

  // Why this test matters: a page draws from this, and a run that goes on after
  // its take would play voices into the next step.
  it("moves on with the text only while it is recorded", () => {
    expect(HALFWAY.session.script).toMatchObject({ at: 2, phase: "line" });
    expect(act(HALFWAY, { type: "tick", now: 5 })).toBe(HALFWAY);
    expect(act(COUNTING, { type: "said", now: 3 })).toBe(COUNTING);
    const back = run(COUNTING, { type: "back" });
    expect(back.session).not.toHaveProperty("script");
  });

  const line = (lineId: string, fromS: number, toS: number) => ({
    ...{ lineId, fromS, toS, words: "Hm.", by: "tap" },
  });
  const FIRST = line("0", 0.5, 2.5);
  const HALF = line("2", 5.2, 5.8);
  const voice = { fromS: 5.2, toS: 5.8 };

  // Why this test matters: each of these is a way to lose what was acted. The
  // tape is on the disk; without its lines nobody would ever hear in the play
  // that it belongs to the text.
  it.each<[string, FlowEvent, unknown[]]>([
    ["a stop", { type: "stop", recordedS: 6, voice }, [FIRST, HALF]],
    ["a stop in a wait", { type: "stop", recordedS: 6 }, [FIRST]],
    ["a call", { type: "interrupt", recordedS: 6, voice }, [FIRST, HALF]],
    ["the end of AR", { type: "ar ended", recordedS: 6, voice }, [FIRST, HALF]],
    [
      "a lost voice",
      { type: "mic closed", recordedS: 6, voice },
      [FIRST, HALF],
    ],
    ["the longest take", { type: "timeout", recordedS: 180 }, [FIRST]],
  ])("keeps its lines after %s", (_name, event, lines) => {
    const s = run(HALFWAY, event);
    expect(s.document.draft).toMatchObject({ takeId: "k", lines });
    expect(s.session).not.toHaveProperty("script");
    expect(s.document.scene).toBe(HALFWAY.document.scene);
  });

  // Why this test matters: nothing of the text was said, so no line plays and
  // nobody else may move for it. The tape is kept as any other.
  it("is an improvised take when no own line was said", () => {
    const { draft } = run(RECORDING, { type: "stop", recordedS: 6 }).document;
    expect(draft).toMatchObject({ startS: 0, lengthS: 6 });
    expect(draft).not.toHaveProperty("lines");
  });

  // Why this test matters: whoever repeats nothing gets back what they did.
  it("has no rests when nothing was repeated and nobody waited", () => {
    const s = act(
      RECORDING,
      { type: "said", now: 2, voice: { fromS: 0, toS: 2 } },
      { type: "tick", now: 3.35 },
      { type: "said", now: 5, voice: { fromS: 3.35, toS: 5 } },
    );
    const { draft } = run(s, { type: "stop", recordedS: 5 }).document;
    expect(draft).toMatchObject({ startS: 0, lengthS: 5 });
    expect(draft).not.toHaveProperty("pauses");
    expect(draft).not.toHaveProperty("fromS");
  });
});
