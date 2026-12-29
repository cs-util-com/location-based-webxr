import { afterEach, describe, expect, it, vi } from "vitest";
import {
  keptTakes,
  NEW_SCENE,
  theaterDocumentActions,
  type TheaterScene,
} from "../theater-document";
import {
  purgeBegun,
  stepTheater,
  theaterReducer,
  theaterStepped,
  type FlowEvent,
  type FlowState,
  type TheaterState,
} from "./theater-session-slice";

// ---- a person at work ----

const START = theaterReducer(undefined, { type: "start" });

/** Does `events` one after the other; each of them has to be possible. */
function run(s: TheaterState, ...events: FlowEvent[]): TheaterState {
  return events.reduce((now, event) => {
    const { state, refusal } = stepTheater(now, event);
    expect(refusal, `${event.type} in ${now.session.state}`).toBeNull();
    return state;
  }, s);
}

const ENTER = [{ type: "mic opened" }, { type: "enter ar" }] as const;
const PLACED = [...ENTER, { type: "place" }] as const;
const choose = (actorId: string, headS = 0): FlowEvent => ({
  type: "choose",
  actorId,
  headS,
});
const record = (takeId: string, headS = 0): FlowEvent[] => [
  { type: "record", headS },
  { type: "countdown end", takeId },
];
const act = (takeId: string, lengthS = 4, headS = 0): FlowEvent[] => [
  ...record(takeId, headS),
  { type: "stop", recordedS: lengthS },
];
const keep = (takeId: string): FlowEvent[] => [
  { type: "keep" },
  { type: "done", takeId },
];
const RETAKE: FlowEvent = { type: "retake" };
const INTERRUPT: FlowEvent = { type: "interrupt", recordedS: 8 };
const AR_ENDED: FlowEvent = { type: "ar ended", recordedS: 5 };
const MIC_CLOSED: FlowEvent = { type: "mic closed", recordedS: 6 };
const KING = [...PLACED, choose("king")];
const REVIEW = [...KING, ...act("a")];
const KEPT = [...REVIEW, ...keep("a")];
const TAKES: FlowEvent[] = [...KEPT, { type: "open" }];
/** `a` was dropped before `b` was kept: no undo leads to it. */
const BINNED: FlowEvent[] = [
  ...[...REVIEW, RETAKE, ...act("b"), ...keep("b")],
  { type: "open" },
];
const NEXT: FlowEvent = { type: "next" };
const MOVING: FlowEvent[] = [...TAKES, { type: "move stage" }];
const MOVING_FROM_CHOOSING: FlowEvent[] = [
  ...KEPT,
  { type: "next" },
  { type: "move stage" },
];
const PICKED: FlowEvent[] = [...TAKES, { type: "select", takeId: "a" }];
/** The king goes on from second 2 of `a`, as `b`. */
const CONTINUING: FlowEvent[] = [...PICKED, { type: "continue", headS: 2 }];
const CONTINUED: FlowEvent[] = [...CONTINUING, ...act("b", 4, 2), ...keep("b")];
const CUT: FlowEvent[] = [
  ...CONTINUED,
  { type: "open" },
  { type: "select", takeId: "a" },
];
const UNDONE: FlowEvent[] = [...TAKES, { type: "undo" }];
const RECOVERING = [...REVIEW, RETAKE, ...record("b"), INTERRUPT];
const EXPORTING: FlowEvent[] = [...TAKES, { type: "export" }];
const AGAIN: readonly FlowEvent[] = [
  AR_ENDED,
  { type: "enter ar" },
  { type: "place" },
];

const statusesOf = (s: TheaterState): Record<string, string> =>
  Object.fromEntries(
    s.document.scene.takes.map((take) => [take.takeId, take.status]),
  );

// ---- every step ----

/** An event as it comes in the state `s`, with what fits there. */
function eventOf(name: string, s: TheaterState): FlowEvent {
  const takeId = s.document.draft?.takeId ?? null;
  const events: Record<FlowEvent["type"] | "let go", FlowEvent> = {
    "enter ar": { type: "enter ar" },
    "ar ended": AR_ENDED,
    "mic opened": { type: "mic opened" },
    "mic closed": MIC_CLOSED,
    place: { type: "place" },
    "move stage": { type: "move stage" },
    choose: choose("jester"),
    record: { type: "record", headS: 0 },
    "countdown end": { type: "countdown end", takeId: "new" },
    stop: { type: "stop", recordedS: 4 },
    timeout: { type: "timeout", recordedS: 60 },
    interrupt: INTERRUPT,
    recover: { type: "recover" },
    discard: { type: "discard" },
    keep: { type: "keep" },
    next: { type: "next" },
    open: { type: "open" },
    select: { type: "select", takeId: "a" },
    delete: { type: "delete" },
    retake: RETAKE,
    undo: { type: "undo" },
    redo: { type: "redo" },
    "open bin": { type: "open bin" },
    export: { type: "export" },
    back: { type: "back" },
    "let go": { type: "back", pick: true },
    // The scene's take is 4 s long, or cut at 2.
    continue: { type: "continue", headS: 2 },
    "bring rest": { type: "bring rest", recordedS: 4 },
    done: { type: "done", takeId },
    failed: { type: "failed", takeId },
  };
  return events[name as keyof typeof events];
}

const ALL_EVENTS = [
  ...["enter ar", "place", "choose", "record", "countdown end", "stop"],
  ...["timeout", "interrupt", "recover", "discard", "keep", "next", "open"],
  ...["select", "delete", "retake", "undo", "redo", "export", "back"],
  ...["let go", "done", "failed", "ar ended", "open bin"],
  ...["continue", "bring rest", "move stage"],
];

type Row = readonly [
  from: FlowState,
  event: string,
  to: FlowState,
  before: readonly FlowEvent[],
];

/** The steps of the prototype page. */
const PROTOTYPE: readonly Row[] = [
  ["placing", "place", "choosing", ENTER],
  ["choosing", "back", "placing", PLACED],
  ["choosing", "choose", "ready", PLACED],
  ["choosing", "back", "ready", [...KEPT, { type: "next" }]],
  ["choosing", "undo", "takes", [...KEPT, { type: "next" }]],
  ["choosing", "select", "takes", [...KEPT, { type: "next" }]],
  ["ready", "record", "countdown", KING],
  ["ready", "open", "takes", KING],
  [
    "ready",
    "undo",
    "reviewing",
    [...REVIEW, RETAKE, { type: "open" }, choose("squirrel")],
  ],
  ["retake", "record", "countdown", [...REVIEW, RETAKE]],
  ["retake", "open", "takes", [...REVIEW, RETAKE]],
  ["retake", "undo", "reviewing", [...REVIEW, RETAKE]],
  ["countdown", "countdown end", "recording", [...KING, record("a")[0]!]],
  ["countdown", "back", "ready", [...KING, record("a")[0]!]],
  ["countdown", "interrupt", "ready", [...KING, record("a")[0]!]],
  ["countdown", "back", "retake", [...REVIEW, RETAKE, record("b")[0]!]],
  ["countdown", "interrupt", "retake", [...REVIEW, RETAKE, record("b")[0]!]],
  ["recording", "stop", "reviewing", [...KING, ...record("a")]],
  ["recording", "timeout", "reviewing", [...KING, ...record("a")]],
  ["recording", "interrupt", "recovering", [...KING, ...record("a")]],
  ["recovering", "recover", "reviewing", RECOVERING],
  ["recovering", "discard", "retake", RECOVERING],
  ["recovering", "undo", "reviewing", RECOVERING],
  ["reviewing", "retake", "retake", REVIEW],
  ["reviewing", "undo", "reviewing", [...RECOVERING, { type: "recover" }]],
  ["reviewing", "keep", "saving", REVIEW],
  ["saving", "failed", "reviewing", [...REVIEW, { type: "keep" }]],
  ["saving", "done", "kept", [...REVIEW, { type: "keep" }]],
  ["kept", "next", "choosing", KEPT],
  ["kept", "open", "takes", KEPT],
  ["takes", "select", "takes", TAKES],
  ["takes", "let go", "takes", PICKED],
  ["takes", "back", "ready", TAKES],
  ["takes", "back", "retake", [...PICKED, RETAKE, { type: "open" }]],
  ["takes", "retake", "retake", PICKED],
  ["takes", "delete", "takes", PICKED],
  ["takes", "choose", "ready", TAKES],
  ["takes", "undo", "takes", TAKES],
  ["takes", "redo", "takes", UNDONE],
  ["takes", "export", "exporting", TAKES],
  ["exporting", "done", "exported", EXPORTING],
  ["exporting", "failed", "takes", EXPORTING],
  ["exported", "back", "takes", [...EXPORTING, { type: "done", takeId: null }]],
];

/** What a phone adds: AR that begins and ends, with takes already there. */
const ADDED: readonly Row[] = [
  ["not-in-ar", "enter ar", "placing", []],
  ["not-in-ar", "undo", "not-in-ar", [...KEPT, AR_ENDED]],
  ["not-in-ar", "redo", "not-in-ar", [...UNDONE, AR_ENDED]],
  ["placing", "place", "recovering", [...REVIEW, AR_ENDED, AGAIN[1]!]],
  ["placing", "place", "takes", [...KEPT, AR_ENDED, AGAIN[1]!]],
  ["choosing", "redo", "takes", [...UNDONE, ...AGAIN]],
  // The bin, once undo and redo no longer lead to all of it.
  ["choosing", "open bin", "reviewing", [...REVIEW, RETAKE, ...AGAIN]],
  ["takes", "open bin", "reviewing", BINNED],
  ["takes", "continue", "ready", PICKED],
  ["takes", "bring rest", "takes", CUT],
  // The stage is taken elsewhere with all that was acted on it, or not.
  ["takes", "move stage", "placing", TAKES],
  ["choosing", "move stage", "placing", [...KEPT, { type: "next" }]],
  ["placing", "back", "takes", MOVING],
  ["placing", "place", "takes", MOVING],
  ["placing", "back", "choosing", MOVING_FROM_CHOOSING],
  ["placing", "place", "choosing", MOVING_FROM_CHOOSING],
  // From every state in AR.
  ...PROTOTYPE.map(
    ([from, , , before]) => [from, "ar ended", "not-in-ar", before] as Row,
  ),
];

const TABLE = [...PROTOTYPE, ...ADDED];
const arrow = ([from, event, to]: Row): string => `${from} --${event}--> ${to}`;

describe("the steps", () => {
  it.each(TABLE.map((row) => [arrow(row), row] as const))(
    "%s",
    // Why this test matters: a step that leads elsewhere leaves a person in a
    // state whose buttons do not fit what they just did.
    (_name, [from, event, to, before]) => {
      const s = run(START, ...before);
      expect(s.session.state).toBe(from);
      expect(run(s, eventOf(event, s)).session.state).toBe(to);
    },
  );

  it("refuses every other event, whatever was done before", () => {
    // Why this test matters: events come late or twice (a second tap, a save
    // that ends after the page moved on), and one that slips through drops or
    // keeps a take nobody decided about.
    const possible = new Set(
      TABLE.map(([from, event]) => `${from} --${event}`),
    );
    const refused: string[] = [];
    for (const [from, , , before] of TABLE) {
      const s = run(START, ...before);
      for (const event of ALL_EVENTS) {
        if (possible.has(`${from} --${event}`)) continue;
        const { state, refusal } = stepTheater(s, eventOf(event, s));
        expect(state, `${event} in ${from}`).toBe(s);
        expect(refusal, `${event} in ${from}`).toMatch(/\w/);
        refused.push(`${from} --${event}`);
      }
    }
    // Every state with every event: possible or refused, none forgotten.
    expect(new Set([...refused, ...possible]).size).toBe(
      14 * ALL_EVENTS.length,
    );
  });

  it("says why, and names the state, when an event has no place there", () => {
    // Why this test matters: the reason is all that a log from a phone shows.
    const { refusal } = stepTheater(run(START, ...KING), { type: "keep" });
    expect(refusal).toBe('not possible in "ready"');
  });
});

describe("moving the stage", () => {
  // Why these tests matter: whoever looks for another place wants to see the
  // scene somewhere else, and nothing of what they did before to be lost.
  it.each(["back", "place"] as const)(
    "changes nothing else, with %s at its end",
    (type) => {
      const before = run(START, ...PICKED, { type: "back", pick: true });
      const after = run(before, { type: "move stage" }, { type });
      expect(after).toEqual(before);
    },
  );

  it("is of no use before anything stands on it", () => {
    const { refusal } = stepTheater(run(START, ...PLACED), {
      type: "move stage",
    });
    expect(refusal).toBe("nothing stands on the stage");
    // And without a stage there is nothing to go back to.
    const { state } = stepTheater(run(START, ...ENTER), { type: "back" });
    expect(state.session.state).toBe("placing");
  });

  it("is over with AR: the next one begins without a stage", () => {
    const s = run(START, ...MOVING, AR_ENDED, AGAIN[1]!);
    expect(stepTheater(s, { type: "back" }).refusal).toMatch(/\w/);
    expect(run(s, { type: "place" }).session.state).toBe("takes");
  });

  it("lets no other scene in, and offers a take that was found", () => {
    const { sceneOpened, takeRecorded } = theaterDocumentActions;
    const s = run(START, ...MOVING);
    expect(theaterReducer(s, sceneOpened(NEW_SCENE))).toBe(s);
    const take = { takeId: "found", actorId: "king", startS: 0, lengthS: 1 };
    const found = theaterReducer(s, takeRecorded({ ...take, againId: null }));
    expect(run(found, { type: "back" }).session.state).toBe("recovering");
  });
});

// ---- the page itself ----

interface Page {
  state(): string;
  press(...labels: string[]): Promise<void>;
  set(name: string, value: number): void;
  finger(kind: "down" | "up"): void;
  interrupt(): void;
  document: Document;
}
interface Pages {
  pass(seconds: number): Promise<void>;
  openPage(html: URL, load: () => unknown, search: string): Promise<Page>;
  closePage(): void;
  roomWithoutPicture(actual: () => Promise<object>): Promise<object>;
  castWithoutPicture(): object;
}
const PROTOTYPES = new URL("../../public/prototypes/", import.meta.url);
let loaded: Promise<Pages> | undefined;
/** Loaded once: opening a page resets the modules, and a second copy would
 *  turn a clock of its own. */
const pages = (): Promise<Pages> =>
  (loaded ??= import(
    /* @vite-ignore */ new URL(
      "theater-flow-shared/page.test-helper.js",
      PROTOTYPES,
    ).href
  ) as Promise<Pages>);

vi.mock(
  "../../public/prototypes/theater-flow-shared/fake-room.js",
  async (actual) =>
    (await pages()).roomWithoutPicture(actual as () => Promise<object>),
);
vi.mock("../../public/prototypes/theater-flow-shared/cast.js", async () =>
  (await pages()).castWithoutPicture(),
);

describe("the prototype page", () => {
  afterEach(async () => (await pages()).closePage());

  /** The distinct steps the page made on the way through `script`. */
  async function stepsOf(
    search: string,
    script: (page: Page, pass: Pages["pass"]) => Promise<void>,
  ): Promise<string[]> {
    const { openPage, pass, closePage } = await pages();
    const at = (path: string): URL =>
      new URL(`theater-flow-b-timeline/${path}`, PROTOTYPES);
    const page = await openPage(
      at("index.html"),
      () => import(/* @vite-ignore */ at("main.js").href),
      search,
    );
    await script(page, pass);
    const { __theaterFlow } = window as unknown as {
      __theaterFlow: {
        transitions(): { from: string; event: string; to: string }[];
      };
    };
    const steps = __theaterFlow.transitions();
    closePage();
    return steps.map(({ from, event, to }) => {
      // The page calls two things "back" that the machine has to tell apart.
      const isLetGo = event === "back" && from === "takes" && to === "takes";
      return `${from} --${isLetGo ? "let go" : event}--> ${to}`;
    });
  }

  it("takes the same steps, and no others", async () => {
    // Why this test matters: the flow is a port of that page. A step only one
    // of the two knows makes them two flows.
    const cancel = (page: Page): void =>
      page.document.querySelector<HTMLElement>(".zone")!.click();
    const taps = await stepsOf("?fail=save", async (page, pass) => {
      const rec = async (seconds: number) => {
        await page.press("Record");
        await pass(3 + seconds);
      };
      const hold = async () => {
        page.finger("down");
        await pass(0.8);
        page.finger("up");
        await pass(0.5);
      };
      const cutOff = async () => {
        page.interrupt();
        await pass(0.5);
      };
      const countAndLeave = async () => {
        await page.press("Record");
        cancel(page);
        await pass(0.5);
        await page.press("Record");
        await cutOff();
      };
      await page.press("Put the stage", "Move the stage", "Put the stage");
      await page.press("King", "Open the takes", "Close the takes");
      await countAndLeave();
      await rec(4);
      await hold();
      await page.press("Keep");
      await pass(1.5); // the storage is full, once
      await page.press("Retake", "Open the takes", "Close the takes");
      await countAndLeave();
      await page.press("Bring back", "Retake");
      await rec(4);
      await cutOff();
      await page.press("Bring back", "Bring back", "Retake");
      await rec(4);
      await cutOff();
      await page.press("Watch it", "Retake");
      await rec(4);
      await cutOff();
      await page.press("Discard");
      page.set("longestS", 10);
      await rec(11);
      await page.press("Keep");
      await pass(1.5);
      await page.press("Next character", "Close the takes", "Record");
      await pass(5);
      await hold();
      await page.press("Retake", "Open the takes", "Add the Jester");
      await page.press("Bring back", "Keep");
      await pass(1.5);
      await page.press("Next character", "Undo", "Redo", "Undo");
      await page.press("Play the King", "Record");
      await pass(5);
      await hold();
      await page.press("Keep");
      await pass(1.5);
      await page.press("Next character", "King, 0:", "King, 0:");
      await page.press("King, 0:", "Retake", "Open the takes");
      await page.press("King, 0:", "Delete");
    });
    const files = await stepsOf("?fail=export", async (page, pass) => {
      await page.press("Put the stage", "King", "Record");
      await pass(5);
      page.finger("down");
      await pass(0.8);
      page.finger("up");
      await pass(0.5);
      await page.press("Keep");
      await pass(1.5);
      await page.press("Open the takes", "Export");
      await pass(1.5); // the file could not be written, once
      await page.press("Export");
      await pass(1.5);
      await page.press("Done");
    });
    expect([...new Set([...taps, ...files])].sort()).toEqual(
      PROTOTYPE.map(arrow).sort(),
    );
  }, 60_000);
});

// ---- what must hold for a take ----

describe("a take that is made again and cut off", () => {
  it("costs neither the take before it nor what it had so far", () => {
    // Why this test matters: a call in the middle of a retake must not cost
    // the take before it, nor what the retake had so far.
    const cut = run(START, ...RECOVERING);
    expect(cut.document.draft).toMatchObject({ takeId: "b", lengthS: 8 });
    const first = run(cut, { type: "undo" });
    expect(first.session.state).toBe("reviewing");
    expect(first.document.draft).toMatchObject({ takeId: "a", lengthS: 4 });
    const second = run(first, { type: "undo" });
    expect(second.document.draft?.takeId).toBe("b");
    const kept = run(
      second,
      RETAKE,
      { type: "undo" },
      { type: "undo" },
      ...keep("a"),
    );
    expect(statusesOf(kept)).toEqual({ a: "kept", b: "deleted" });
    // Decided for good: not offered again.
    const next = run(kept, { type: "next" }, choose("king"));
    expect(next.session.state).toBe("ready");
    expect(stepTheater(next, { type: "undo" }).refusal).toBe(
      "no take was dropped",
    );
  });
});

describe("a new take", () => {
  it("replaces the take it was made again for only when it is kept", () => {
    // Why this test matters: the old take is the only good one until the new
    // one has been seen, and it may start elsewhere, so that the two never
    // overlap.
    const reviewing = run(START, ...PICKED, RETAKE, ...act("b", 2, 30));
    expect(statusesOf(reviewing)).toEqual({ a: "kept" });
    const kept = run(reviewing, ...keep("b"));
    expect(statusesOf(kept)).toEqual({ a: "replaced", b: "kept" });
    // The next character answers this take, from where it starts.
    expect(kept.session).toMatchObject({ againId: null, headS: 30 });
    const undone = run(kept, { type: "open" }, { type: "undo" });
    expect(statusesOf(undone)).toEqual({ a: "kept", b: "deleted" });
  });

  it("replaces nothing of a character who was only looked at before", () => {
    // Why this test matters: Retake, then another name: the old take would
    // vanish with the other character's take.
    const s = run(
      START,
      ...PICKED,
      RETAKE,
      { type: "open" },
      choose("jester"),
      ...act("b"),
      ...keep("b"),
    );
    expect(statusesOf(s)).toEqual({ a: "kept", b: "kept" });
  });

  it("still replaces the old take when it was itself cut off and made again", () => {
    // Why this test matters: the character would stand in the scene twice, at
    // two times, though only one take was wanted.
    const s = run(
      START,
      ...PICKED,
      RETAKE,
      ...record("b", 30),
      INTERRUPT,
      ...AGAIN,
      { type: "discard" },
      ...act("c", 2, 30),
      ...keep("c"),
    );
    expect(statusesOf(s)).toEqual({ a: "replaced", b: "deleted", c: "kept" });
  });

  it("starts where the play head was at the tap, and that is where it lies", () => {
    // Why this test matters: the partner's voice is timed by it.
    const s = run(START, ...PLACED, choose("king", 2), ...act("a", 4, 7.5));
    expect(s.document.draft).toMatchObject({ startS: 7.5, lengthS: 4 });
    expect(s.session.headS).toBe(7.5);
  });

  it("begins after the character's own take, not over it", () => {
    // Why this test matters: one who is chosen again would otherwise replace
    // their own take by going on with the scene.
    const s = run(START, ...KEPT, { type: "next" }, choose("king", 1));
    expect(s.session.headS).toBe(4);
    const jester = run(START, ...KEPT, { type: "next" }, choose("jester", 1));
    expect(jester.session.headS).toBe(1);
  });

  it.each([0, 0.29, -3, Number.NaN, Infinity])(
    "is there even when it ran for %s s",
    (lengthS) => {
      // Why this test matters: a take that ends as it begins, or a clock that
      // is broken, must not leave the flow stuck in a recording.
      const s = run(START, ...KING, ...record("a"));
      const { state } = stepTheater(s, { type: "stop", recordedS: lengthS });
      expect(state.session.state).toBe("reviewing");
      expect(state.document.draft?.lengthS).toBe(0.3);
    },
  );
});

describe("a recording", () => {
  const count: FlowEvent = { type: "record", headS: 0 };
  const counting = () => run(START, ...KING, count);
  const end: FlowEvent = { type: "countdown end", takeId: "a" };

  it("is not even counted down to without an open microphone", () => {
    // Why this test matters: a take without a voice looks fine until it is
    // played, when the acting is over. A count that ran out into nothing would
    // leave a person acting for a phone that does not record.
    const deaf = run(START, ...KING, MIC_CLOSED);
    expect(stepTheater(deaf, count)).toEqual({
      state: deaf,
      refusal: "the microphone is not open",
    });
    const heard = run(deaf, { type: "mic opened" }, count, end);
    expect(heard.session.state).toBe("recording");
  });

  it("is no longer counted down to once the microphone closes", () => {
    // Why this test matters: the count would run out into nothing.
    const first = run(counting(), MIC_CLOSED);
    expect(first.session).toMatchObject({ state: "ready", micOpen: false });
    const again = run(START, ...REVIEW, RETAKE, count, MIC_CLOSED);
    expect(again.session.state).toBe("retake");
    expect(again.document.draft).toBeNull();
  });

  it("ends when the microphone closes, and the take waits", () => {
    // Why this test matters: a page that forgets to stop would record on
    // without a voice, and the person would act for nobody.
    const s = run(START, ...KING, ...record("a", 2), MIC_CLOSED);
    expect(s.session).toMatchObject({
      state: "recovering",
      takeId: null,
      micOpen: false,
      headS: 2,
    });
    expect(s.document.draft).toMatchObject({ takeId: "a", lengthS: 6 });
  });

  it.each([
    ["stagePlaced", "the stage is not placed"],
    ["micOpen", "the microphone is not open"],
  ])("does not begin without %s, however it came to that", (fact, refusal) => {
    // Why this test matters: all takes stand on the stage, and each needs a
    // voice. Found out after the take, both are lost.
    const { document, session } = counting();
    const s = { document, session: { ...session, [fact]: false } };
    expect(stepTheater(s, end)).toEqual({ state: s, refusal });
  });

  it("says of a take that its figure was led, and of no later one", () => {
    // Why this test matters: by this word the files with the way of the figure
    // are asked for, and missed when they are gone.
    const led: FlowEvent = { type: "countdown end", takeId: "a", isLed: true };
    const stop: FlowEvent = { type: "stop", recordedS: 2 };
    const s = run(START, ...KING, { type: "record", headS: 0 }, led, stop);
    expect(s.document.draft).toMatchObject({ takeId: "a", isLed: true });
    const kept = run(s, { type: "keep" }, { type: "done", takeId: "a" });
    expect(kept.document.scene.takes[0]).toMatchObject({ isLed: true });
    const next = run(kept, { type: "next" }, choose("jester"), ...act("b"));
    expect(next.document.draft).toMatchObject({ takeId: "b" });
    expect(next.document.draft).not.toHaveProperty("isLed");
  });

  it("does not begin with an id that is taken or names no folder", () => {
    // Why this test matters: found out after the take, there would be no place
    // to put it.
    const s = run(START, ...KEPT, { type: "next" }, choose("jester"), {
      type: "record",
      headS: 0,
    });
    for (const takeId of ["a", "", "../b"]) {
      const { state, refusal } = stepTheater(s, {
        type: "countdown end",
        takeId,
      });
      expect(state).toBe(s);
      expect(refusal).toMatch(/id/);
    }
  });

  it("does not begin from nowhere", () => {
    // Why this test matters: a start that is no number spoils the whole scene
    // file, and a start before the scene's cannot be played.
    const s = run(START, ...KING);
    const { refusal } = stepTheater(s, { type: "record", headS: Number.NaN });
    expect(refusal).toBe("the play head is nowhere");
    expect(run(s, { type: "record", headS: -1 }).session.headS).toBe(0);
  });
});

describe("AR that ends", () => {
  it("makes a take of what was recorded, and offers it when AR is back", () => {
    // Why this test matters: a phone ends AR on its own, in the middle of the
    // acting too.
    const gone = run(START, ...KING, ...record("a", 2), AR_ENDED);
    expect(gone.session).toMatchObject({
      state: "not-in-ar",
      stagePlaced: false,
      takeId: null,
    });
    const back = run(gone, { type: "enter ar" }, { type: "place" });
    expect(back.session).toMatchObject({
      state: "recovering",
      actorId: "king",
      headS: 2,
    });
    expect(back.document.draft).toMatchObject({ takeId: "a", lengthS: 5 });
  });

  it("keeps nothing by itself while a take is saved", () => {
    // Why this test matters: the answer of that save arrives in a state in
    // which nobody can see what it does. The take is offered again instead.
    const gone = run(START, ...REVIEW, { type: "keep" }, AR_ENDED);
    const late = stepTheater(gone, { type: "done", takeId: "a" });
    expect(late.state).toBe(gone);
    const back = run(gone, { type: "enter ar" }, { type: "place" });
    expect(back.session.state).toBe("recovering");
    expect(statusesOf(back)).toEqual({});
  });

  it("costs no take, whatever was going on", () => {
    // Why this test matters: it can come in every state, and nobody who
    // changes one of them thinks of it.
    const inAr = TABLE.filter(([from]) => from !== "not-in-ar");
    for (const [from, , , before] of inAr) {
      const s = run(START, ...before);
      const { scene } = run(s, AR_ENDED).document;
      expect(scene, from).toBe(s.document.scene);
    }
    // A recording makes one; the test above is about it.
    for (const [from, , , before] of inAr.filter(([f]) => f !== "recording")) {
      const s = run(START, ...before);
      const { draft } = run(s, AR_ENDED).document;
      expect(draft, from).toBe(s.document.draft);
    }
  });
});

describe("a late answer", () => {
  it("keeps only the take it is about", () => {
    // Why this test matters: a kept take's files are on the disk. An answer
    // about another take, or about an export, says nothing of them.
    const saving = run(START, ...REVIEW, { type: "keep" });
    for (const takeId of ["b", null]) {
      for (const type of ["done", "failed"] as const) {
        expect(stepTheater(saving, { type, takeId }).state).toBe(saving);
      }
    }
    const exporting = run(START, ...EXPORTING);
    expect(stepTheater(exporting, { type: "done", takeId: "a" }).state).toBe(
      exporting,
    );
  });
});

describe("the picked take", () => {
  it("is let go before the takes are closed", () => {
    // Why this test matters: a tap beside it that also closed the list would
    // take away what the person is looking at.
    const s = run(START, ...PICKED);
    expect(s.session.pickedId).toBe("a");
    const free = run(s, { type: "back", pick: true });
    expect(free.session).toMatchObject({ state: "takes", pickedId: null });
    expect(stepTheater(free, { type: "back", pick: true }).refusal).toBe(
      "no take is picked",
    );
  });

  it("is forgotten when it is no longer looked at", () => {
    // Why this test matters: Delete would otherwise take out a take that was
    // picked some time ago.
    const s = run(START, ...PICKED, choose("jester"), { type: "open" });
    expect(s.session.pickedId).toBeNull();
    expect(stepTheater(s, { type: "delete" }).refusal).toBe(
      "no take is picked",
    );
    expect(stepTheater(s, RETAKE).refusal).toBe("no take is picked");
  });

  it("cannot be one that is not in the scene", () => {
    // Why this test matters: a finger can come down on a block that an undo
    // has just taken away.
    const s = run(START, ...UNDONE);
    expect(stepTheater(s, { type: "select", takeId: "a" }).state).toBe(s);
  });

  it("is not made again any more once it is deleted", () => {
    // Why this test matters: the next take would claim to replace it.
    const s = run(START, ...PICKED, RETAKE, { type: "open" });
    const gone = run(s, { type: "select", takeId: "a" }, { type: "delete" });
    expect(gone.session.againId).toBeNull();
    expect(run(gone, { type: "back" }).session.state).toBe("ready");
  });
});

describe("the take that is made again", () => {
  // Kept as a, picked, made again: the flow remembers a.
  const AGAIN_A: FlowEvent[] = [...PICKED, RETAKE, { type: "open" }];

  it("is forgotten when an undo takes it out of the scene", () => {
    // Why this test matters: the next take would claim to replace one that is
    // not there, and after a purge the scene file would name a take that no
    // longer exists.
    const s = run(START, ...AGAIN_A);
    expect(s.session.againId).toBe("a");
    const undone = run(s, { type: "undo" });
    expect(statusesOf(undone)).toEqual({ a: "deleted" });
    expect(undone.session.againId).toBeNull();
    const purged = theaterReducer(
      undone,
      theaterDocumentActions.takesPurged({ takeIds: ["a"] }),
    );
    const next = run(purged, { type: "back" }, ...act("b"));
    expect(next.document.draft).toMatchObject({ takeId: "b", againId: null });
  });

  it("is forgotten when a redo takes it out of the scene", () => {
    // Why this test matters: as above, on the way forth.
    const deleted = run(START, ...PICKED, { type: "delete" }, { type: "undo" });
    const s = run(
      deleted,
      { type: "select", takeId: "a" },
      RETAKE,
      { type: "open" },
      { type: "redo" },
    );
    expect(statusesOf(s)).toEqual({ a: "deleted" });
    expect(s.session.againId).toBeNull();
  });

  it("is not remembered by a dropped take that comes back after it is gone", () => {
    // Why this test matters: the dropped take still names it, and the next try
    // would be made for a take that a purge can remove.
    const s = run(
      START,
      ...PICKED,
      RETAKE,
      ...act("b"),
      RETAKE,
      { type: "open" },
      { type: "undo" },
      choose("king"),
      { type: "undo" },
    );
    expect(s.session).toMatchObject({ state: "reviewing", againId: null });
  });
});

describe("a take that goes on from another", () => {
  const joint = { shift: [1, 0, 2], turn: 0.5, around: [3, 4] } as const;
  const lengthsOf = ({ document }: TheaterState): Record<string, number> =>
    Object.fromEntries(
      document.scene.takes.map((take) => [take.takeId, take.lengthS]),
    );

  // Why this test matters: until the person keeps the new one the old one is
  // all there is of that part. A tap may come by mistake.
  it("cuts the older one when it is kept, and not before", () => {
    const steps: FlowEvent[] = [
      { type: "record", headS: 2 },
      { type: "countdown end", takeId: "b", joint },
      { type: "stop", recordedS: 5 },
      { type: "keep" },
    ];
    let s = run(START, ...CONTINUING);
    expect(s.session).toMatchObject({
      actorId: "king",
      againId: null,
      continuesId: "a",
      headS: 2,
    });
    const { scene } = s.document;
    for (const step of steps) {
      s = run(s, step);
      expect(s.document.scene).toBe(scene);
    }
    expect(s.document.draft).toEqual({
      ...{ takeId: "b", actorId: "king", startS: 2, lengthS: 5 },
      ...{ againId: null, continuesId: "a", leftAtS: 2, joint },
    });
    const kept = run(s, { type: "done", takeId: "b" });
    expect(statusesOf(kept)).toEqual({ a: "kept", b: "kept" });
    expect(lengthsOf(kept)).toEqual({ a: 2, b: 5 });
    expect(kept.session).toMatchObject({ continuesId: null, joint: null });
    const undone = run(kept, { type: "open" }, { type: "undo" });
    expect(undone.document.scene.takes[0]).toEqual(scene.takes[0]);
  });

  // Why this test matters: a second try has to stand where the first one did.
  it("does so again after a try that was dropped or cut off", () => {
    const tried = run(START, ...CONTINUING, ...act("b", 4, 2), RETAKE);
    expect(tried.session).toMatchObject({ continuesId: "a", headS: 2 });
    const cutOff = run(tried, ...record("c", 2), INTERRUPT);
    expect(cutOff.document.draft).toMatchObject({ continuesId: "a" });
    const again = run(cutOff, { type: "discard" }, ...act("d", 4, 2));
    expect(again.document.draft).toMatchObject({
      takeId: "d",
      continuesId: "a",
    });
  });

  it("is still one when it is picked and made again", () => {
    const s = run(
      START,
      ...CONTINUED,
      { type: "open" },
      { type: "select", takeId: "b" },
      RETAKE,
    );
    expect(s.session).toMatchObject({ againId: "b", continuesId: "a" });
    const kept = run(s, ...act("c", 1, 2), ...keep("c"));
    expect(statusesOf(kept)).toEqual({ a: "kept", b: "replaced", c: "kept" });
    expect(lengthsOf(kept)["a"]).toBe(2);
  });

  // Why this test matters: the strip still moves the play head. The take is
  // recorded for the second that is shown, not for the one of the tap.
  it("begins where the play head is, and is an ordinary one outside", () => {
    const s = run(START, ...CONTINUING);
    const elsewhere = run(s, ...act("b", 4, 3));
    expect(elsewhere.document.draft).toMatchObject({
      startS: 3,
      continuesId: "a",
    });
    const atEnd = run(s, ...act("b", 4, 4.03));
    expect(atEnd.document.draft).toMatchObject({ continuesId: "a" });
    for (const headS of [0, 0.2, 4.2, 30]) {
      const free = run(s, ...act("b", 4, headS));
      expect(free.document.draft).toEqual({
        ...{ takeId: "b", actorId: "king", startS: headS, lengthS: 4 },
        againId: null,
      });
    }
  });

  it("is forgotten when the older one leaves the scene, or another is played", () => {
    // Why this test matters: a purge could remove the older one, and the next
    // take would be joined to something nobody sees.
    const s = run(START, ...CONTINUING, { type: "open" });
    expect(s.session.continuesId).toBe("a");
    expect(run(s, { type: "undo" }).session.continuesId).toBeNull();
    expect(run(s, choose("king", 9)).session.continuesId).toBeNull();
    expect(run(s, ...AGAIN).session.continuesId).toBeNull();
    // Only looked at, the takes change nothing.
    expect(run(s, { type: "back" }).session.continuesId).toBe("a");
  });

  it.each([
    ["before it", 0],
    ["where nothing would be left of it", 0.2],
    ["behind it", 4.2],
    ["nowhere", NaN],
  ])("cannot begin %s", (_name, headS) => {
    const s = run(START, ...PICKED);
    const { state, refusal } = stepTheater(s, { type: "continue", headS });
    expect(state).toBe(s);
    expect(refusal).toMatch(/\w/);
  });

  it("is given up again when the rest of the older one is brought back", () => {
    const s = run(START, ...CUT, { type: "bring rest", recordedS: 4 });
    expect(statusesOf(s)).toEqual({ a: "kept", b: "replaced" });
    expect(lengthsOf(s)["a"]).toBe(4);
    const undone = run(s, { type: "undo" });
    expect(statusesOf(undone)).toEqual({ a: "kept", b: "kept" });
    expect(lengthsOf(undone)["a"]).toBe(2);
  });

  it("brings no rest back of a take that has none, or while none is picked", () => {
    for (const [before, lengthS] of [
      [CUT, 2],
      [TAKES, 9],
    ] as const) {
      const s = run(START, ...before);
      const { state } = stepTheater(s, {
        type: "bring rest",
        recordedS: lengthS,
      });
      expect(state).toBe(s);
    }
  });
});

it("a take says that it was acted where its actor had been put", () => {
  // Why this test matters: put there once more it would float.
  const s = run(START, ...REVIEW, { type: "keep" });
  const done = { type: "done", takeId: "a", asActed: true } as const;
  expect(run(s, done).document.scene.takes[0]).toMatchObject({ asActed: true });
});

describe("steps with nothing to do", () => {
  it.each<[string, readonly FlowEvent[], FlowEvent]>([
    ["export", [...KING, { type: "open" }], { type: "export" }],
    ["undo", [...KING, { type: "open" }], { type: "undo" }],
    ["redo", TAKES, { type: "redo" }],
    ["bring back", KING, { type: "undo" }],
    ["open the bin", TAKES, { type: "open bin" }],
    ["close", [...KEPT, ...AGAIN], { type: "back" }],
    ["choose", PLACED, choose("nobody")],
  ])("are refused: %s", (_name, before, event) => {
    // Why this test matters: each would lead to an empty file or to a state
    // without a character.
    const s = run(START, ...before);
    const { state, refusal } = stepTheater(s, event);
    expect(state).toBe(s);
    expect(refusal).toMatch(/\w/);
  });

  it("closes nothing when the takes are all gone and nobody is chosen", () => {
    // Why this test matters: with no take there is nothing the stage could
    // move away from, so it may be placed anew.
    const s = run(START, ...UNDONE, ...AGAIN);
    expect(run(s, { type: "back" }).session).toMatchObject({
      state: "placing",
      stagePlaced: false,
    });
  });
});

// Why this test matters: with nobody to play, a count that begins is one that
// ends in no take, and no button leads out of it.
describe("the take of somebody who was taken out, thrown away in AR", () => {
  const { actorRemoved, sceneOpened, takeRecorded } = theaterDocumentActions;
  const JESTER = [...PLACED, choose("jester"), ...act("a"), ...keep("a")];
  const removed = theaterReducer(
    run(START, ...JESTER, AR_ENDED),
    actorRemoved({ actorId: "jester" }),
  ).document.scene;
  const opened = theaterReducer(START, sceneOpened(removed));
  const waits = takeRecorded({
    ...{ takeId: "b", actorId: "jester", againId: null },
    ...{ startS: 0, lengthS: 4 },
  });
  it.each<[string, TheaterState, readonly FlowEvent[]]>([
    ["from the bin", opened, [{ type: "open bin" }, RETAKE]],
    ["cut off", theaterReducer(opened, waits), [{ type: "discard" }]],
  ])("leads to where somebody is chosen: one %s", (_, from, throws) => {
    const s = run(from, ...PLACED, ...throws);
    expect(s.session).toMatchObject({ state: "choosing", actorId: null });
    expect(s.document.scene.removed).toHaveLength(1);
    const { refusal } = stepTheater(s, { type: "record", headS: 0 });
    expect(refusal).toMatch("choosing");
    const next = run(s, choose("king"), ...act("c"), ...keep("c"));
    expect(statusesOf(next)).toMatchObject({ c: "kept" });
  });
});

describe("theaterReducer", () => {
  const { sceneOpened, takeRecorded, takesPurged, takeKept, undone } =
    theaterDocumentActions;
  const scene: TheaterScene = {
    ...NEW_SCENE,
    takes: [
      {
        takeId: "old",
        actorId: "king",
        startS: 0,
        lengthS: 3,
        againId: null,
        status: "kept",
      },
    ],
  };
  const found = takeRecorded({
    takeId: "cut-off",
    actorId: "jester",
    startS: 1,
    lengthS: 6,
    againId: null,
  });

  it("takes a step as an action", () => {
    // Why this test matters: the page changes nothing but through the store.
    const s = theaterReducer(START, theaterStepped({ type: "enter ar" }));
    expect(s.session.state).toBe("placing");
    expect(theaterReducer(s, theaterStepped({ type: "keep" }))).toBe(s);
  });

  it("opens a scene and offers the take that was cut off", () => {
    // Why this test matters: it is how a take survives a closed tab.
    let s = theaterReducer(START, sceneOpened(scene));
    s = theaterReducer(s, found);
    const placed = run(s, ...PLACED);
    expect(placed.session).toMatchObject({
      state: "recovering",
      actorId: "jester",
      headS: 1,
    });
    const kept = run(placed, { type: "recover" }, ...keep("cut-off"));
    expect(keptTakes(kept.document.scene).map((t) => t.takeId)).toEqual([
      "old",
      "cut-off",
    ]);
  });

  it("opens no scene while a take waits", () => {
    // Why this test matters: AR ended in the middle of the acting, and the
    // person looks into another scene. The take is in no scene file yet.
    for (const back of [[], [{ type: "enter ar" }]] as FlowEvent[][]) {
      const s = run(START, ...KING, ...record("a"), AR_ENDED, ...back);
      expect(theaterReducer(s, sceneOpened(scene))).toBe(s);
    }
  });

  it("forgets a deleted scene, and only outside of AR", () => {
    // Why this test matters: the next scene begins with nobody chosen and at
    // its start. While somebody acts, no scene may go from under them.
    const { sceneDeleted } = theaterDocumentActions;
    const s = run(START, ...KING, ...record("a"));
    expect(theaterReducer(s, sceneDeleted())).toBe(s);
    const outside = run(s, AR_ENDED);
    expect(outside.document.draft?.takeId).toBe("a");
    expect(theaterReducer(outside, sceneDeleted())).toEqual(START);
  });

  it("leaves a scene, and names one, only outside of AR", () => {
    // Why this test matters: the next scene begins with nobody chosen and at
    // its start, and its undo knows none of the steps of the last one.
    const { sceneLeft, sceneNamed } = theaterDocumentActions;
    const s = run(START, ...KING, ...record("a"));
    for (const action of [sceneLeft(), sceneNamed("A play")]) {
      expect(theaterReducer(s, action)).toBe(s);
    }
    const outside = run(s, AR_ENDED);
    const named = theaterReducer(outside, sceneNamed("A play"));
    expect(named.document.scene.name).toBe("A play");
    expect(named.document.draft?.takeId).toBe("a");
    expect(theaterReducer(named, sceneLeft())).toEqual(START);
  });

  it("offers one take after the other that was cut off, within AR", () => {
    // Why this test matters: a phone that ended the page twice leaves two
    // takes. A person who had to leave AR for the second would not find it.
    const next = (takeId: string) =>
      takeRecorded({
        takeId,
        actorId: "king",
        startS: 9,
        lengthS: 2,
        againId: null,
      });
    const befores = [
      KEPT,
      [...KEPT, { type: "next" }],
      PICKED,
      [...EXPORTING, { type: "failed", takeId: null }],
    ] as FlowEvent[][];
    for (const before of befores) {
      const s = theaterReducer(run(START, ...before), next("cut-1"));
      expect(s.session).toMatchObject({
        state: "recovering",
        actorId: "king",
        headS: 9,
        pickedId: null,
      });
      // The second one waits for its turn, and neither is lost.
      expect(theaterReducer(s, next("cut-2"))).toBe(s);
      const kept = run(s, { type: "recover" }, ...keep("cut-1"));
      const second = theaterReducer(kept, next("cut-2"));
      expect(second.session.state).toBe("recovering");
      expect(second.document.draft?.takeId).toBe("cut-2");
      expect(statusesOf(second)).toEqual({ a: "kept", "cut-1": "kept" });
    }
  });

  it("offers the next cut-off take as soon as one is discarded", () => {
    // Why this test matters: whoever throws one take away would be asked for
    // another try at once, and never learn that a second take was saved.
    const next = takeRecorded({
      takeId: "cut-2",
      actorId: "jester",
      startS: 4,
      lengthS: 2,
      againId: null,
    });
    const discarded = run(START, ...RECOVERING, { type: "discard" });
    expect(discarded.session.state).toBe("retake");
    const s = theaterReducer(discarded, next);
    expect(s.session).toMatchObject({
      state: "recovering",
      actorId: "jester",
      headS: 4,
    });
    // The one that was thrown away can still come back.
    expect(statusesOf(s)).toEqual({ ...statusesOf(discarded) });
  });

  it("lets nobody change the scene behind the flow's back", () => {
    // Why this test matters: a scene that changes under a take that is being
    // recorded or saved leaves the flow with a take that is not there.
    const s = run(START, ...KEPT);
    for (const action of [sceneOpened(scene), undone()]) {
      expect(theaterReducer(s, action)).toBe(s);
    }
    const busy: FlowEvent[][] = [
      KING,
      [...KING, { type: "record", headS: 0 }],
      [...KING, ...record("a")],
      REVIEW,
      EXPORTING,
    ];
    for (const before of busy) {
      const at = run(START, ...before);
      expect(theaterReducer(at, found), at.session.state).toBe(at);
    }
    const saving = run(START, ...REVIEW, { type: "keep" });
    expect(theaterReducer(saving, takeKept({ takeId: "a" }))).toBe(saving);
  });

  it("lets a figure be pinned only where nobody acts or decides", () => {
    // Why this test matters: a pin set while a take is counted down would
    // move who plays along with it.
    const pinSet = theaterDocumentActions.pinSet({
      takeId: "a",
      pin: {
        atS: 1,
        shift: [0, 1, 0],
        turn: 0,
        size: 1,
        nod: 0,
        roll: 0,
        lookAt: null,
      },
      around: [0, 0, 0],
    });
    for (const events of [KEPT, TAKES]) {
      const s = theaterReducer(run(START, ...events), pinSet);
      const [king] = s.document.scene.actors;
      expect(king!.base).toMatchObject({ takeId: "a", shift: [0, 1, 0] });
      expect(theaterReducer(s, purgeBegun())).not.toBe(s);
      const busy = theaterReducer(s, purgeBegun());
      expect(theaterReducer(busy, pinSet)).toBe(busy);
    }
    const counted = run(
      START,
      ...KEPT,
      { type: "next" },
      choose("jester"),
      { type: "mic opened" },
      { type: "record", headS: 0 },
    );
    expect(theaterReducer(counted, pinSet)).toBe(counted);
  });

  // Why this test matters: a pull that the page refuses jumps back when the
  // finger lets go. One that it takes while somebody acts would move those who
  // play along.
  it("lets speeches be moved and cropped where nobody acts, also while a take waits", () => {
    const { speechMoved, speechCropped, pausesTidied } = theaterDocumentActions;
    const blocks = { a: [{ fromS: 1, toS: 2 }], b: [{ fromS: 1, toS: 2 }] };
    const pull = (takeId: string) =>
      speechMoved({ speech: { takeId, index: 0 }, byS: 1, blocks });
    for (const events of [KEPT, TAKES]) {
      const at = run(START, ...events);
      const s = theaterReducer(at, pull("a"));
      const { takes } = s.document.scene;
      expect(takes.map((take) => take.lengthS)).toEqual([5]);
      expect(s.session).toEqual(at.session);
      const busy = theaterReducer(s, purgeBegun());
      expect(theaterReducer(busy, pull("a"))).toBe(busy);
    }
    const crop = { speech: { takeId: "a", index: 0 }, end: "end" as const };
    const cropped = theaterReducer(
      run(START, ...KEPT),
      speechCropped({ ...crop, byS: -0.5, blocks }),
    );
    expect(cropped.document.past.at(-1)!.kind).toBe("crop");
    const two = [
      { fromS: 0.5, toS: 1.5 },
      { fromS: 3, toS: 4 },
    ];
    const tidy = pausesTidied({ blocks: { a: two } });
    const tidied = theaterReducer(run(START, ...KEPT), tidy);
    expect(tidied.document.past.at(-1)!.kind).toBe("tidy");

    // The jester waits, begins later, and is made again from there.
    const next = [...KEPT, { type: "next" }, choose("jester", 3)] as const;
    const reviewed = run(START, ...next, ...act("b", 4, 3));
    const s = theaterReducer(reviewed, pull("b"));
    expect(s.document.draft).toMatchObject({ takeId: "b", startS: 4 });
    expect(s.session).toEqual({ ...reviewed.session, headS: 4 });
    expect(run(s, RETAKE).session.headS).toBe(4);

    for (const events of [
      [...next],
      [...next, { type: "record", headS: 3 } as const],
      [...next, ...record("b", 3)],
      [...REVIEW, { type: "keep" } as const],
      EXPORTING,
    ]) {
      const at = run(START, ...events);
      expect(theaterReducer(at, pull("a")), at.session.state).toBe(at);
      expect(theaterReducer(at, tidy), at.session.state).toBe(at);
    }
  });

  // Why this test matters: who is counted down for, recorded or decided about
  // must not leave meanwhile, and nobody is played who is not there any more.
  it("lets the actors be changed only where nobody acts or decides", () => {
    const { actorAdded, actorRemoved, actorRenamed, actorRecast } =
      theaterDocumentActions;
    const { figureChanged, textSet, textTyped } = theaterDocumentActions;
    const figure = { figureId: "f", heightM: 1, crownTop: 0, neck: 0.3 };
    const added = actorAdded({ actorId: "ada", name: "Ada", figure });
    const actions = [
      added,
      actorRenamed({ actorId: "king", name: "Bob" }),
      actorRecast({ actorId: "king", libraryId: "builtin:jester" }),
      textSet({
        parts: [{ lines: [{ id: "1", actorId: "king", text: "Oh." }] }],
      }),
      textTyped("Ada: Oh."),
      actorRemoved({ actorId: "king" }),
    ];
    const free = [[...KEPT, AR_ENDED], KEPT, [...KEPT, NEXT], PICKED];
    for (const events of free) {
      const s = run(START, ...events);
      for (const action of actions) {
        const next = theaterReducer(s, action);
        expect(next.document).not.toBe(s.document);
        const isGone = action.type === actorRemoved.type;
        expect(next.session).toEqual({
          ...s.session,
          ...(isGone && { actorId: null, pickedId: null }),
        });
        const busy = theaterReducer(s, purgeBegun());
        expect(theaterReducer(busy, action)).toBe(busy);
      }
      const grown = theaterReducer(s, added);
      const change = { heightM: 2 };
      const taller = figureChanged({ actorId: "ada", change });
      expect(theaterReducer(grown, taller)).not.toBe(grown);
    }
    const next = [...KEPT, NEXT, choose("jester", 3)] as const;
    for (const events of [
      ENTER,
      [...next],
      [...next, { type: "record", headS: 3 } as const],
      [...next, ...record("b", 3)],
      [...next, ...act("b", 4, 3)],
      [...REVIEW, { type: "keep" } as const],
      EXPORTING,
    ]) {
      const s = run(START, ...events);
      for (const action of actions) {
        expect(theaterReducer(s, action), s.session.state).toBe(s);
      }
    }
  });

  // Why this test matters: the takes of all the others are still on the
  // stage. Whoever leaves the choice must not lose the place of it.
  it("goes on with the takes of the others once the one played is gone", () => {
    const both = [
      ...[...KEPT, NEXT, choose("jester"), ...act("b"), ...keep("b")],
      NEXT,
    ];
    const { actorRemoved } = theaterDocumentActions;
    const s = theaterReducer(
      run(START, ...both),
      actorRemoved({ actorId: "jester" }),
    );
    const left = run(s, { type: "back" });
    expect(left.session).toMatchObject({
      ...{ state: "takes", actorId: null, stagePlaced: true },
    });
    expect(stepTheater(left, { type: "back" }).refusal).toMatch("nobody");
    const back = run(left, { type: "undo" });
    expect(statusesOf(back)).toEqual({ a: "kept", b: "kept" });
  });

  it("lets a voice be set where a figure may be pinned, and withdrawn anywhere", () => {
    // Why this test matters: a voice that fails is known only when a take of
    // it was made, and by then the next one may be recorded.
    const of = { actorId: "king", of: "voice" } as const;
    const { settingsSet, settingsWithdrawn } = theaterDocumentActions;
    const settings = { pitch: 4 };
    const s = theaterReducer(
      run(START, ...KEPT),
      settingsSet({ ...of, settings }),
    );
    expect(s.document.scene.actors[0]).toMatchObject({ voice: settings });
    const busy = [
      { type: "next" },
      choose("jester"),
      { type: "mic opened" },
      { type: "record", headS: 0 },
    ].reduce((at, event) => stepTheater(at, event as FlowEvent).state, s);
    expect(busy.session.state).toBe("countdown");
    const other = settingsSet({ ...of, settings: { pitch: 5 } });
    expect(theaterReducer(busy, other)).toBe(busy);
    const withdrawn = theaterReducer(busy, settingsWithdrawn(of));
    expect(withdrawn.document.scene.actors[0]).not.toHaveProperty("voice");
    expect(withdrawn.session).toEqual(busy.session);
  });

  it("brings no take back while files are being deleted", () => {
    // Why this test matters: the undo of a delete would put a take back into
    // the scene whose voice is being deleted right then.
    const befores: FlowEvent[][] = [
      [...PICKED, { type: "delete" }],
      [...UNDONE],
      [...REVIEW, RETAKE],
      RECOVERING,
      BINNED,
    ];
    for (const before of befores) {
      const s = theaterReducer(run(START, ...before), purgeBegun());
      for (const type of ["undo", "redo", "open bin"] as const) {
        expect(stepTheater(s, { type })).toEqual({
          state: s,
          refusal: "takes are being deleted",
        });
      }
      // Whatever came of it, the way back is open again.
      const over = theaterReducer(s, takesPurged({ takeIds: [] }));
      expect(over).toEqual(run(START, ...before));
      expect(theaterReducer(over, takesPurged({ takeIds: [] }))).toBe(over);
    }
  });

  it("goes on with everything else while files are being deleted", () => {
    // Why this test matters: a slow disk is no reason to wait with acting.
    const s = theaterReducer(run(START, ...PICKED), purgeBegun());
    const kept = run(s, { type: "delete" }, choose("jester"), ...act("b"));
    expect(run(kept, ...keep("b")).session.isPurging).toBe(true);
  });

  it("purges at any time", () => {
    // Why this test matters: the files are gone by then, so the entry must
    // not stay behind.
    const s = run(START, ...UNDONE);
    const purged = theaterReducer(s, takesPurged({ takeIds: ["a"] }));
    expect(statusesOf(purged)).toEqual({});
    expect(theaterReducer(purged, takesPurged({ takeIds: ["a"] }))).toBe(
      purged,
    );
  });
});
