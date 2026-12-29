/**
 * Why these tests matter: a person acts a take once. From the first tap to
 * the zip nothing they recorded may be lost, shown as kept when it is not, or
 * hidden behind something else, and nothing may start without them.
 */
import { BlobReader, BlobWriter, ZipReader } from "@zip.js/zip.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ledRecording, recordLedTake } from "../test-support/led-takes";
import { theaterPhone, type TheaterPhone } from "../test-support/theater-phone";
import {
  openLast,
  record,
  storedScene,
  theaterBed,
  writeScene,
} from "../test-support/theater-bed";
import { FakeRecorder } from "../test-support/theater-recorder";
import { keptTakes, type ActorBase } from "../theater-document";
import { sizeIn } from "./characters";
import { playOf } from "./scene-folder";
import { placeFigure } from "./figure-place";
import { dockView, stripModel } from "./page-view";
import { startView } from "./start-view";
import { interpolatePose } from "./pose-track";
import { sheetView } from "./sheet-view";
import { readTake } from "./take-files";
import {
  createTheaterDirector,
  type TheaterDirector,
} from "./theater-director";
import type { FlowState } from "./theater-session-slice";
import { READY_VOICES } from "./voice/voice-settings";

let bed: ReturnType<typeof theaterBed>;
let phone: TheaterPhone;
let director: TheaterDirector;
const overlay = {} as HTMLElement;

const s = () => director.getState();
const state = (): FlowState => s().theater.session.state;
const kept = () => keptTakes(s().theater.document.scene);
const draft = () => s().theater.document.draft;
const OFTEN = { interval: 5 };
const until = (wanted: FlowState) =>
  vi.waitFor(() => expect(state()).toBe(wanted), OFTEN);
const dock = () => dockView(s(), director.headS());
const labels = () => dock().acts.map((act) => act.label);
const start = () => startView(s());
/** What the page wrote so far is on the disk. */
const settled = () =>
  vi.waitFor(async () => {
    const before = phone.page.steps.length;
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(phone.page.steps.length).toBe(before);
  }, OFTEN);

/** A page on the same phone storage as the last one. */
async function openPage(search = ""): Promise<void> {
  phone = theaterPhone(bed.page());
  director = createTheaterDirector(phone.device, search);
  await director.open();
}
async function enter(): Promise<void> {
  await director.start(overlay);
  expect(state()).toBe("placing");
  phone.run(0.1);
}
/** Into AR, with the king chosen. */
async function ready(): Promise<void> {
  await enter();
  director.act("place");
  director.pick("king");
  expect(state()).toBe("ready");
}
/** Acts and keeps a take of `seconds` from the scene's start. */
async function perform(actorId: string, seconds: number): Promise<void> {
  if (state() === "kept") director.act("next");
  director.seek(0);
  director.pick(actorId);
  await act(seconds);
  await keep();
}
/** Where the figure of a kept take has to stand at its second `t`: the
 *  movement that is on the disk, by the rule for a figure of its size. */
async function mappedFeet(
  actorId: string,
  t: number,
): Promise<readonly number[]> {
  const { takeId } = kept().find((take) => take.actorId === actorId)!;
  const [sceneId] = (await bed.disk.list("")).folders;
  const stored = (await readTake((name) =>
    bed.disk.read(`${sceneId}/${takeId}/${name}`),
  ))!;
  const poseAt = (at: number) =>
    interpolatePose(stored.track, at, { hold: true })!;
  const size = sizeIn(undefined, `builtin:${actorId}`);
  return placeFigure(poseAt(0), size, stored.start.stand)(poseAt(t)).feet;
}
/** Acts a take of `seconds`, up to its end. From its begin on the writes
 *  `failOf` matches fail. */
async function act(
  seconds: number,
  end: "hold" | "open" = "hold",
  failOf: RegExp | null = null,
): Promise<void> {
  director.act("record");
  await until("countdown");
  phone.run(3);
  // Those who play along are heard a moment later.
  if (state() === "countdown") phone.run(0.1);
  expect(state()).toBe("recording");
  phone.page.failOf = failOf;
  for (let i = 0; i < seconds; i++) {
    phone.run(1);
    phone.speak(i);
  }
  if (end !== "hold") return;
  director.take.press();
  phone.run(0.6);
  expect(state()).toBe("reviewing");
}
async function keep(): Promise<void> {
  director.act("keep");
  await until("kept");
}
/** The page is gone without a word, as after a crash. */
const crash = () => phone.page.die();

/** Takes of these many seconds that a page recorded before it was gone, and
 *  the next page. */
async function leaveBehind(...seconds: number[]): Promise<void> {
  crash();
  const page = bed.page();
  const scene = await openLast(page);
  for (const slices of seconds) await record(scene, slices);
  await scene.flush();
  page.die();
  await openPage();
}

beforeEach(async () => {
  bed = theaterBed();
  await openPage();
});
afterEach(() => {
  phone.leaveAr();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("starting AR", () => {
  it("asks for the microphone first, so that no question appears in AR", async () => {
    await enter();
    const { openMic, openAr } = phone.device;
    expect(openMic.mock.invocationCallOrder[0]).toBeLessThan(
      openAr.mock.invocationCallOrder[0]!,
    );
    expect(phone.closeMic).toHaveBeenCalledTimes(1);
    expect(openMic).toHaveBeenCalledWith(true);
    expect(director.logText()).toContain('"answer":"granted"');
    expect(director.logText()).toContain("hit-test");
  });

  it("leaves the voice as it is where the address asks for that", async () => {
    crash();
    await openPage("?voice=raw");
    await enter();
    expect(phone.device.openMic).toHaveBeenCalledWith(false);
  });

  it("does not start without a microphone, and says why", async () => {
    phone.device.openMic.mockRejectedValueOnce(
      new DOMException("no", "NotAllowedError"),
    );
    await director.start(overlay);
    expect(phone.device.openAr).not.toHaveBeenCalled();
    expect(start()).toMatchObject({ isBad: true });
    expect(start().text).toMatch(/not allowed/);
    expect(phone.context.state).toBe("suspended");
    await enter();
  });

  it("asks for another tap when the question took too long", async () => {
    // Why this test matters: the browser starts AR only shortly after a tap.
    // Asked too late it refuses, which reads as a broken phone.
    phone.device.isTapFresh.mockReturnValueOnce(false);
    await director.start(overlay);
    expect(phone.device.openAr).not.toHaveBeenCalled();
    expect(start()).toMatchObject({ isBad: false });
    expect(start().text).toMatch(/once more/);
    expect(phone.context.state).toBe("suspended");
  });

  it("says that AR did not start, and can be asked again", async () => {
    phone.device.openAr.mockRejectedValueOnce(new Error("no session"));
    await director.start(overlay);
    expect(start().text).toMatch(/AR did not start/);
    expect(state()).toBe("not-in-ar");
    // Nobody hears a scene on the start page: a sound that runs on there only
    // costs the phone's battery.
    expect(phone.context.state).toBe("suspended");
    await enter();
    expect(phone.context.state).toBe("running");
  });
});

describe("one character", () => {
  it("is recorded, looked at, kept, and there again on the next day", async () => {
    await ready();
    await act(3);
    expect(draft()!.lengthS).toBeCloseTo(3);
    await keep();
    expect(kept()).toHaveLength(1);
    crash();
    await openPage();
    expect(kept()).toHaveLength(1);
    expect(draft()).toBe(null);
    await enter();
    director.act("place");
    expect(state()).toBe("takes");
  });

  it("shows during the count where the figure will stand", async () => {
    await ready();
    phone.run(0.1);
    expect(phone.figure.update).not.toHaveBeenCalled();
    director.act("record");
    await until("countdown");
    phone.run(1);
    const [placed] = phone.figure.update.mock.lastCall!;
    expect(placed.feet[0]).toBeCloseTo(phone.x);
    phone.run(2);
    await until("recording");
    phone.figure.update.mockClear();
    phone.run(1);
    // The person is the figure: it would stand in the camera.
    expect(phone.figure.update).not.toHaveBeenCalled();
  });

  it("speaks and moves as soon as the take can be played", async () => {
    await ready();
    const from = phone.x + 3;
    await act(3);
    await vi.waitFor(() => expect(phone.context.started).toHaveLength(1));
    expect(phone.context.started[0]).toMatchObject({ offset: 0 });
    expect(director.isPlaying()).toBe(true);
    phone.run(2);
    expect(director.headS()).toBeCloseTo(1.9, 0);
    const [placed, , mouth] = phone.figure.update.mock.lastCall!;
    expect(placed.feet[0]).toBeCloseTo(from + director.headS(), 0);
    expect(mouth).not.toBe("idle");
    phone.run(3);
    expect(director.isPlaying()).toBe(false);
  });

  it("does not begin to speak after the person went on", async () => {
    await ready();
    await act(2);
    director.act("retake");
    await settled();
    expect(phone.context.started).toHaveLength(0);
    expect(state()).toBe("retake");
  });

  it("does not begin to speak late, after the play head was moved", async () => {
    await ready();
    await act(2);
    await keep();
    crash();
    await openPage();
    await enter();
    director.act("place");
    // The take is still being read.
    director.playPause();
    director.seek(1);
    await vi.waitFor(() =>
      expect(Object.values(s().page.takes)).toEqual(["ready"]),
    );
    await settled();
    expect(director.isPlaying()).toBe(false);
    expect(phone.context.started).toHaveLength(0);
  });

  it("comes back after a retake, and replaces only what is kept", async () => {
    await ready();
    await act(2);
    const first = draft()!.takeId;
    director.act("retake");
    await act(3);
    const second = draft()!.takeId;
    director.act("bring back");
    expect(draft()!.takeId).toBe(first);
    director.act("bring back");
    expect(draft()!.takeId).toBe(second);
    await keep();
    expect(kept().map((take) => take.takeId)).toEqual([second]);
  });

  it("is played again from its start by the button of the strip", async () => {
    await ready();
    await act(2);
    await keep();
    phone.context.started.length = 0;
    director.playPause();
    await vi.waitFor(() => expect(director.isPlaying()).toBe(true));
    expect(phone.context.started).toHaveLength(1);
    director.playPause();
    expect(director.isPlaying()).toBe(false);
    director.seek(1);
    expect(director.headS()).toBe(1);
  });

  it("is made again in its place", async () => {
    await ready();
    await act(2);
    await keep();
    const [old] = kept();
    director.act("next");
    director.select(old!.takeId);
    expect(labels()).toEqual(["Continue here", "Retake", "Delete"]);
    director.act("retake picked");
    expect(director.headS()).toBe(old!.startS);
    await act(1);
    await keep();
    expect(kept()).toHaveLength(1);
    expect(kept()[0]!.takeId).not.toBe(old!.takeId);
  });

  it("begins the next take where the last one of the character ends", async () => {
    await ready();
    await act(2);
    await keep();
    director.act("next");
    director.pick("king");
    expect(director.headS()).toBeCloseTo(kept()[0]!.lengthS);
    // The figure of the last take would stand in the way, on the very spot.
    director.act("record");
    await until("countdown");
    phone.run(3);
    await until("recording");
    phone.figure.update.mockClear();
    phone.run(1);
    expect(phone.figure.update).not.toHaveBeenCalled();
  });
});

describe("a second character", () => {
  const king = () => phone.figureOf("builtin:king");
  const jester = () => phone.figureOf("builtin:jester");
  /** The second of the king's take that is heard now. */
  const kingS = (): number => {
    const { when, offset } = phone.context.started.at(-1)!;
    return Math.max(0, phone.context.currentTime - when) + offset;
  };
  const feetOf = (figure: ReturnType<typeof king>) =>
    figure.update.mock.lastCall![0].feet;

  async function kingThenJester(): Promise<void> {
    await enter();
    director.act("place");
    await perform("king", 4);
    director.act("next");
    director.seek(0);
    director.pick("jester");
    expect(dock().text).toBe(
      "From 0:00, while the King plays. Tap a figure to move it.",
    );
    phone.context.started.length = 0;
  }

  it("is recorded while the first one plays, each voice at its figure", async () => {
    // Why this test matters: this is the scene. The jester answers what he
    // hears and walks around whom he sees, so the king has to be where he was
    // acted and as far as his voice.
    await kingThenJester();
    director.act("record");
    await until("countdown");
    phone.run(1);
    // The king stands at his start, still silent, and the jester at the
    // phone: the scene begins with the take, and nothing is before it.
    const [voice] = phone.context.started;
    expect(voice).toMatchObject({ offset: 0 });
    expect(voice!.when - phone.context.currentTime).toBeCloseTo(2.05, 6);
    expect(director.headS()).toBe(0);
    expect(king().object.visible).toBe(true);
    expect(feetOf(king())[0]).toBeCloseTo((await mappedFeet("king", 0))[0]!);
    expect(feetOf(jester())[0]).toBeCloseTo(phone.x);
    phone.run(2.1);
    await until("recording");
    expect(phone.context.started).toHaveLength(1);
    for (let second = 0; second < 3; second++) {
      phone.run(1);
      phone.speak(second);
      const t = kingS();
      expect(t).toBeGreaterThan(second + 0.8);
      const feet = await mappedFeet("king", t);
      feetOf(king()).forEach((v, i) => expect(v).toBeCloseTo(feet[i]!, 2));
      // His voice comes from there, as heard by the phone.
      const { value } = phone.context.panners.at(-1)!.positionX;
      expect(value).toBeCloseTo(feet[0]! - phone.x, 1);
      expect(king().update.mock.lastCall![2]).not.toBe("idle");
      // The person is the jester: he would stand in the camera.
      expect(jester().object.visible).toBe(false);
    }
    expect(director.isPlaying()).toBe(true);

    director.take.press();
    phone.run(0.6);
    expect(state()).toBe("reviewing");
    phone.context.started.length = 0;
    await vi.waitFor(() => expect(phone.context.started).toHaveLength(2));
    phone.run(1);
    expect(king().object.visible).toBe(true);
    expect(jester().object.visible).toBe(true);
    await keep();
    expect(kept().map((take) => take.actorId)).toEqual(["king", "jester"]);
    expect(kept().map((take) => take.startS)).toEqual([0, 0]);
    expect(labels()).toEqual(["Next character"]);
  });

  it("logs by how much its recorder began beside what was heard", async () => {
    // Why this test matters: this is how a phone tells whether the wait for
    // its loudspeaker was right.
    await kingThenJester();
    phone.context.outputLatency = 0.3;
    director.act("record");
    await until("countdown");
    // 0.35 s until he is heard, and the recorder comes 0.05 s after that.
    phone.run(3.3);
    expect(state()).toBe("countdown");
    phone.run(0.1);
    expect(state()).toBe("recording");
    const { pages } = JSON.parse(director.logText()) as {
      pages: { entries: Record<string, unknown>[] }[];
    };
    const entry = pages
      .at(-1)!
      .entries.filter(({ kind }) => kind === "recorder started")
      .at(-1);
    expect(entry).toMatchObject({ outputLatencyS: 0.3 });
    expect(entry!["offsetS"]).toBeCloseTo(0.05, 6);
    expect(s().theater.session.headS).toBe(0);
  });

  it.each([1.2, 5])(
    "is recorded beside a sound that is said to come %s s late",
    async (outputLatency) => {
      // Why this test matters: some browsers name a delay that no loudspeaker
      // has. A wait and a clock that take it differently never meet, and the
      // count begins again for ever.
      await kingThenJester();
      phone.context.outputLatency = outputLatency;
      director.act("record");
      await until("countdown");
      phone.run(4.2);
      expect(state()).toBe("recording");
    },
  );

  it.each([
    ["before", true],
    ["during", false],
  ])(
    "hears the first one although a call stopped the sound %s the count",
    async (_, isBefore) => {
      // Why this test matters: a phone that is silent and says nothing leaves
      // the jester alone with a king who stands still.
      await kingThenJester();
      if (isBefore) await phone.context.suspend();
      director.act("record");
      await until("countdown");
      if (!isBefore) await phone.context.suspend();
      const inCount = phone.context.state;
      expect(inCount).toBe(isBefore ? "running" : "suspended");
      phone.run(3.1);
      // Where the sound's clock stood still the count begins anew with it.
      expect(state()).toBe(isBefore ? "recording" : "countdown");
      if (!isBefore) phone.run(3.6);
      await until("recording");
      expect(phone.context.state).toBe("running");
      expect(phone.context.started).toHaveLength(isBefore ? 1 : 2);
      expect(phone.context.started.at(-1)!.stoppedAt).toBe(null);
    },
  );

  it("starts at the second that is heard as it begins", async () => {
    await kingThenJester();
    director.seek(2);
    director.act("record");
    await until("countdown");
    // One second of silence, then the king plays the two before the take.
    expect(phone.context.started[0]).toMatchObject({ offset: 0 });
    phone.run(2);
    expect(director.headS()).toBeCloseTo(0.95, 6);
    expect(feetOf(king())[0]).toBeCloseTo((await mappedFeet("king", 0.95))[0]!);
    phone.run(1.1);
    await until("recording");
    expect(kingS()).toBeCloseTo(2.05, 6);
    expect(s().theater.session.headS).toBe(2);
    phone.run(1);
    phone.speak(1);
    // Past his end the king stands where he stopped, his mouth shut, and the
    // jester goes on.
    phone.run(2);
    phone.speak(2);
    expect(king().object.visible).toBe(true);
    expect(king().update.mock.lastCall![2]).toBe("idle");
    const [endX] = await mappedFeet("king", 4);
    expect(Math.abs(feetOf(king())[0] - endX!)).toBeLessThan(0.05);
    expect(state()).toBe("recording");
    expect(director.headS()).toBeCloseTo(5, 0);
  });

  it.each([
    ["a tap", () => director.take.cancel()],
    ["the page being left", () => director.left()],
  ])(
    "is not talked over by the first after %s ends the count",
    async (_, ends) => {
      // Why this test matters: a scene that plays on by itself would be in the
      // next take's microphone.
      await kingThenJester();
      director.seek(2.5);
      director.act("record");
      await until("countdown");
      phone.run(2);
      expect(director.isPlaying()).toBe(true);
      expect(director.headS()).toBeCloseTo(1.45, 6);
      ends();
      expect(state()).toBe("ready");
      expect(director.isPlaying()).toBe(false);
      // The next count begins where this one did, not where it was left.
      expect(director.headS()).toBe(2.5);
      expect(phone.context.started[0]!.stoppedAt).not.toBe(null);
      await settled();
      expect(kept()).toHaveLength(1);
      expect(draft()).toBe(null);
    },
  );

  it("still plays along after the king was made again", async () => {
    await kingThenJester();
    await act(2);
    await keep();
    const old = kept().find((take) => take.actorId === "king")!;
    director.act("next");
    director.select(old.takeId);
    director.act("retake picked");
    expect(dock().text).toBe(
      "From 0:00, while the Jester plays. The old take stays until you keep the new one. Tap a figure to move it.",
    );
    king().update.mockClear();
    phone.context.started.length = 0;
    await act(2, "open");
    // Nobody meets themselves: the old king is neither heard nor seen.
    expect(phone.context.started).toHaveLength(1);
    expect(jester().object.visible).toBe(true);
    phone.run(0.1);
    expect(king().object.visible).toBe(false);
  });
});

describe("a small figure that is carried", () => {
  beforeEach(async () => {
    crash();
    await openPage("?lead=0");
  });
  const squirrel = () => phone.figureOf("builtin:squirrel");
  async function squirrelOver(surface: number | null): Promise<void> {
    phone.stage.surfaceBelow.mockImplementation((point) => point && surface);
    if (state() === "not-in-ar") {
      await enter();
      director.act("place");
    }
    director.pick("squirrel");
    director.act("record");
    await until("countdown");
    phone.run(1);
  }

  it("stands on the bench in front of the phone, in the count and for good", async () => {
    await squirrelOver(0.45);
    const [asked] = phone.stage.surfaceBelow.mock.lastCall!;
    expect(asked).toEqual([phone.x, 1.5, -0.4]);
    expect(squirrel().update.mock.lastCall![0].feet).toEqual([
      phone.x,
      0.45,
      -0.4,
    ]);
    phone.run(2);
    await until("recording");
    phone.run(1);
    phone.speak();
    phone.run(0.1);
    // Nobody asks the phone any more once the take runs.
    expect(phone.stage.surfaceBelow).toHaveBeenLastCalledWith(null);
    director.take.press();
    phone.run(0.6);
    await vi.waitFor(() => expect(director.isPlaying()).toBe(true));
    phone.run(0.5);
    expect(squirrel().update.mock.lastCall![0].feet[1]).toBeCloseTo(0.45);
    expect(dock().text).not.toMatch(/surface/);
  });

  it("stands on the floor where no surface is seen, and that is said once", async () => {
    for (const times of [1, 0]) {
      await squirrelOver(null);
      phone.run(2);
      await until("recording");
      phone.run(1);
      phone.speak();
      director.take.press();
      phone.run(0.6);
      expect(state()).toBe("reviewing");
      const said = dock().text.match(/No surface was seen below the Squirrel/g);
      expect(said ?? []).toHaveLength(times);
      await keep();
      expect(squirrel().update.mock.lastCall![0].feet[1]).toBe(0);
      director.act("next");
    }
  });

  it("costs no depth, and nobody leads it", async () => {
    // Why this test matters: this is the way to compare with, and the way out
    // for a phone that gets too warm.
    await squirrelOver(0.45);
    phone.run(2);
    await until("recording");
    phone.run(1);
    const { calls } = phone.device.openAr.mock;
    expect(calls.map(([, , asksDepth]) => asksDepth)).toEqual([false]);
    expect(phone.stage.readRoom).not.toHaveBeenCalledWith(true);
    expect(phone.stage.room).not.toHaveBeenCalled();
    expect(s().theater.session).not.toHaveProperty("isLed");
  });

  it("asks for no surface for the king", async () => {
    await ready();
    director.act("record");
    await until("countdown");
    phone.run(1);
    for (const [point] of phone.stage.surfaceBelow.mock.calls) {
      expect(point).toBe(null);
    }
  });
});

describe("changing the scene", () => {
  async function both(): Promise<void> {
    await enter();
    director.act("place");
    await perform("king", 2);
    await perform("jester", 1);
    director.act("next");
  }
  const actors = () => kept().map((take) => take.actorId);

  it("takes a take out, back in and out again, and the disk follows", async () => {
    // Why this test matters: a delete is one tap on a phone held in one hand.
    await both();
    const [king] = kept();
    director.act("undo");
    director.act("redo");
    expect(actors()).toEqual(["king", "jester"]);
    director.select(king!.takeId);
    expect(labels()).toEqual(["Continue here", "Retake", "Delete"]);
    director.act("delete");
    expect(actors()).toEqual(["jester"]);
    expect(labels()).toEqual([
      "Export the scene",
      "Move the stage",
      "Undo delete King",
    ]);
    director.act("undo");
    expect(actors().sort()).toEqual(["jester", "king"]);
    expect(labels()).toEqual([
      "Export the scene",
      "Move the stage",
      "Undo keep Jester",
      "Redo delete King",
    ]);
    director.act("redo");
    expect(actors()).toEqual(["jester"]);
    await settled();
    crash();
    await openPage();
    // A page's history ends with it; its takes do not.
    expect(actors()).toEqual(["jester"]);
    await enter();
    director.act("place");
    expect(labels()).toEqual([
      "Export the scene",
      "Move the stage",
      "Bring back a take",
    ]);
  });

  // Why this test matters: a page that is not seen gets no frames, and each
  // frame gives the browser what is heard next. Playing on without them would
  // go silent in the middle.
  it("does not play on, nor begin, while the page is hidden", async () => {
    await both();
    director.seek(0);
    director.playPause();
    await vi.waitFor(() => expect(director.isPlaying()).toBe(true));
    director.left();
    expect(director.isPlaying()).toBe(false);
    director.returned();
    expect(director.isPlaying()).toBe(false);
    phone.context.started.length = 0;
    director.playPause();
    director.left();
    await settled();
    expect(director.isPlaying()).toBe(false);
    expect(phone.context.started).toEqual([]);
  });

  it("lets a deleted take be heard and seen no more", async () => {
    await both();
    director.select(kept()[0]!.takeId);
    director.act("delete");
    phone.context.started.length = 0;
    director.seek(0);
    director.playPause();
    await vi.waitFor(() => expect(phone.context.started).toHaveLength(1));
    phone.run(0.5);
    expect(phone.figureOf("builtin:king").object.visible).toBe(false);
    expect(phone.figureOf("builtin:jester").object.visible).toBe(true);
  });
});

describe("a take that was cut off", () => {
  it.each([
    ["the page is left", () => director.left()],
    ["the phone loses its place for good", () => phone.loseSpace(false)],
    [
      "the microphone ends",
      () => phone.mic.track.dispatchEvent(new Event("ended")),
    ],
    [
      "the recorder fails",
      () =>
        FakeRecorder.last.dispatchEvent(
          Object.assign(new Event("error"), { error: new Error("x") }),
        ),
    ],
  ])("waits for its decision when %s", async (_name, happens) => {
    await ready();
    await act(2, "open");
    happens();
    expect(state()).toBe("recovering");
    expect(dock().text).toMatch(
      /^The .*\. The King's take is safe up to there: 0:02\.$/,
    );
    director.act("watch");
    await keep();
    expect(kept()).toHaveLength(1);
  });

  it("is not called safe because the place is lost afterwards", async () => {
    await ready();
    await act(2, "open");
    director.left();
    phone.loseSpace(false);
    expect(state()).toBe("recovering");
    expect(dock()).toMatchObject({ isBad: true });
    expect(dock().text).toMatch(/lost its place/);
    expect(dock().text).not.toMatch(/safe/);
  });

  it("without a voice is said to be lost, not safe", async () => {
    await ready();
    await act(0, "open");
    phone.run(1);
    director.left();
    await vi.waitFor(() => expect(dock().text).toMatch(/gave no sound/));
    expect(dock().text).not.toMatch(/safe/);
    expect(labels()).toEqual(["Discard"]);
  });

  it("goes on when the phone finds its place by a known step", async () => {
    await ready();
    await act(1, "open");
    phone.loseSpace(true);
    expect(state()).toBe("recording");
    expect(director.logText()).toContain("space reset");
  });

  it("waits outside of AR when AR ends, and is asked about in the next one", async () => {
    await ready();
    await act(2, "open");
    phone.leaveAr();
    expect(state()).toBe("not-in-ar");
    expect(start().text).toContain("1 take waits for your decision");
    await enter();
    director.act("place");
    expect(state()).toBe("recovering");
    expect(dock().text).toContain("waits for your decision");
  });

  it("is offered by the next page after a crash", async () => {
    await ready();
    await act(2, "open");
    await settled();
    crash();
    await openPage();
    expect(start().text).toContain("1 take waits for your decision");
    await enter();
    director.act("place");
    expect(state()).toBe("recovering");
    director.act("watch");
    await vi.waitFor(() => expect(director.isPlaying()).toBe(true));
    await keep();
    expect(kept()).toHaveLength(1);
  });

  it("offers the next one in the same moment in which one is discarded", async () => {
    // Why this test matters: with a moment in between, a tap meant for the
    // first answers the question about the second.
    await leaveBehind(1, 2, 3);
    expect(start().text).toContain("3 takes wait");
    await enter();
    director.act("place");
    const seen: string[] = [];
    for (const _ of [1, 2, 3]) {
      expect(state()).toBe("recovering");
      seen.push(draft()!.takeId);
      director.act("discard");
    }
    expect(new Set(seen).size).toBe(3);
    expect(state()).toBe("retake");
    expect(draft()).toBe(null);
  });

  it("does not put another one before a person who makes one again", async () => {
    await leaveBehind(1, 2);
    await enter();
    director.act("place");
    director.act("watch");
    director.act("retake");
    expect(state()).toBe("retake");
    await act(1);
    await keep();
    director.act("next");
    expect(state()).toBe("recovering");
  });

  it("says what is missing of how its figure was led, and is kept all the same", async () => {
    // Why this test matters: the person sees their squirrel leave the chair on
    // its own. The page is the only one who knows that it was not them.
    for (const lost of [null, "led-5.f32"]) {
      crash();
      bed = theaterBed();
      const page = bed.page();
      const scene = await openLast(page);
      const { takeId } = await recordLedTake(scene, ledRecording(30));
      await scene.flush();
      page.die();
      if (lost) await bed.disk.remove(`${scene.sceneId}/${takeId}/${lost}`);
      await openPage();
      await enter();
      director.act("place");
      expect(state()).toBe("recovering");
      await vi.waitFor(
        () => expect(s().page.takes[takeId]).toBe("ready"),
        OFTEN,
      );
      const words = "Some of how the Squirrel was led is missing";
      expect(dock().text.includes(words)).toBe(lost !== null);
      director.act("watch");
      expect(dock().text.includes(words)).toBe(lost !== null);
      await keep();
      expect(kept()).toMatchObject([{ takeId, isLed: true, lengthS: 8 }]);
      await settled();
      const file = await bed.disk.read(`${scene.sceneId}/play.json`);
      expect(JSON.parse(await file!.text())).toMatchObject({ version: 6 });
    }
  });

  it("without a voice is never offered, and its folder is cleared away", async () => {
    await ready();
    await act(0, "open");
    await settled();
    crash();
    await openPage();
    expect(start().text).toBe("Nothing is recorded yet.");
    const [sceneId] = (await bed.disk.list("")).folders;
    await vi.waitFor(async () =>
      expect((await bed.disk.list(sceneId!)).folders).toEqual([]),
    );
  });
});

describe("a take that a tap ended", () => {
  // Why these tests matter: the last word of a scene is often a short one
  // after a long silence. Whatever the page thinks of the sound, all that was
  // acted up to the tap belongs to the take.
  const RATE = 1000;
  /** The sound of a take: `loudAt` says how loud its second `t` is. */
  const soundOf = (seconds: number, loudAt: (t: number) => number) => () => ({
    rate: RATE,
    samples: Float32Array.from(
      { length: seconds * RATE },
      (_, i) => loudAt(i / RATE) * Math.sin(i),
    ),
  });

  it.each([
    ["a word that ends at the tap, after room noise", 20, 0.45, 20],
    ["a sound that ends before the movement", 6, 0, 4],
  ])("is kept whole with %s", async (_name, seconds, wordS, soundS) => {
    phone.context.decode = soundOf(soundS, (t) =>
      t >= seconds - wordS ? 0.3 : 0.004,
    );
    await ready();
    await act(seconds);
    const { takeId } = draft()!;
    await vi.waitFor(() => expect(s().page.takes[takeId]).toBe("ready"));
    await keep();
    const about = expect.closeTo(seconds, 5) as unknown;
    expect(kept()[0]!.lengthS).toEqual(about);
    expect(s().page.lengths[takeId]).toEqual(about);
    crash();
    await openPage();
    expect(kept()[0]!.lengthS).toEqual(about);
  });

  it("is kept also when the phone never says what is in its voice", async () => {
    phone.context.decodeAudioData = () => new Promise(() => undefined);
    await ready();
    await act(3);
    await keep();
    expect(kept()[0]!.lengthS).toBeCloseTo(3);
  });
});

/** A page on whose disk an actor was moved by `shift` from `around`. */
async function openMoved(
  actorId: string,
  { shift, around }: Pick<ActorBase, "shift" | "around">,
): Promise<void> {
  crash();
  const page = bed.page();
  const scene = await openLast(page);
  const base: ActorBase = {
    ...{ atS: 0, shift, turn: 0, size: 1, nod: 0, roll: 0, lookAt: null },
    ...{ takeId: "another", around },
  };
  const actors = scene.scene.actors.map((actor) =>
    actor.actorId === actorId ? { ...actor, base } : actor,
  );
  await scene.saveScene({ ...scene.scene, actors });
  page.die();
  await openPage();
}

describe("a take acted after its figure was moved", () => {
  // Why these tests matter: a squirrel acted over the real sofa would float at
  // double height. It is decided once, or a later pin would move this take.
  it.each([
    ["at the new place stays as it is", 60, true],
    ["at the old place goes along", 1000, undefined],
  ])("%s", async (_, movedM, asActed) => {
    await openMoved("king", { shift: [movedM, 0, 0], around: [0, 0, 0] });
    await ready();
    // The phone is some 55 m from the middle.
    expect(phone.x).toBeGreaterThan(50);
    await act(2);
    await keep();
    expect(kept()[0]!.asActed).toBe(asActed);
    crash();
    await openPage();
    expect(kept()[0]!.asActed).toBe(asActed);
  });

  it.each([
    ["on what it was put on stays there", 0.45, true],
    ["on the floor below goes up with it", 0, undefined],
  ])("%s", async (_, surfaceY, asActed) => {
    await openMoved("squirrel", { shift: [0, 0.45, 0], around: [55, 0, 0] });
    phone.stage.surfaceBelow.mockImplementation((point) => point && surfaceY);
    await enter();
    director.act("place");
    await perform("squirrel", 2);
    expect(kept()[0]!.asActed).toBe(asActed);
  });

  it("is judged by where it is played when what it went on from is gone", async () => {
    // Why this test matters: the person had walked on meanwhile. Where they
    // stood says nothing about where the figure is.
    await ready();
    await perform("king", 4);
    director.act("next");
    const older = kept()[0]!.takeId;
    director.select(older);
    director.seek(2);
    director.act("continue");
    // The old place is nearer to the figure, the new one to the person.
    const midwayM = 57;
    expect(phone.x).toBeGreaterThan(midwayM);
    await act(2);
    await settled();
    crash();
    const [sceneId] = (await bed.disk.list("")).folders;
    await bed.disk.remove(`${sceneId}/play.json`);
    await bed.disk.remove(`${sceneId}/${older}`);
    const moved = { shift: [2 * midwayM, 0, 0], around: [0, 0, 0] } as const;
    await openMoved("king", moved);
    await enter();
    director.act("place");
    expect(draft()).toMatchObject({ joint: {} });
    director.act("watch");
    await keep();
    expect(kept().map(({ asActed }) => asActed)).toEqual([undefined]);
  });
});

describe("going on from a take", () => {
  // Why these tests matter: a good beginning cannot be acted again. Until the
  // new end is safe the old take has to stay whole, on the disk above all.

  /** The king acted 4 s; from its second 2 on he is played anew. */
  async function goOn(seconds = 2): Promise<void> {
    await ready();
    await perform("king", 4);
    director.act("next");
    await goOnFrom(2, seconds);
  }
  async function goOnFrom(
    headS: number,
    seconds: number,
    failOf: RegExp | null = null,
  ): Promise<void> {
    director.select(kept().at(-1)!.takeId);
    director.seek(headS);
    director.act("continue");
    expect(state()).toBe("ready");
    phone.page.failOf = failOf;
    await act(seconds, "hold", failOf);
  }
  const spans = () => kept().map((take) => [take.startS, take.lengthS]);
  const about = (n: number): unknown => expect.closeTo(n, 5);
  const CUT = [
    [about(0), about(2)],
    [about(2), about(2)],
  ];
  const WHOLE = [[0, about(4)]];
  /** How long the takes of the scene on the disk are. */
  async function stored(): Promise<unknown[]> {
    const [sceneId] = (await bed.disk.list("")).folders;
    const scene = await storedScene(bed.disk, sceneId!);
    return keptTakes(scene).map((take) => [take.startS, take.lengthS]);
  }

  it("cuts it only when the new one is kept, and is there on the next day", async () => {
    await goOn();
    expect(spans()).toEqual(WHOLE);
    expect(dock().text).toContain(
      "goes on from 0:02 and replaces the rest of the take before it",
    );
    await settled();
    expect(await stored()).toEqual(WHOLE);
    await keep();
    expect(spans()).toEqual(CUT);
    const [first, second] = kept();
    expect(second!.continuesId).toBe(first!.takeId);
    crash();
    await openPage();
    expect(spans()).toEqual(CUT);
    expect(kept()[1]).toEqual(second);
    // Known before AR has read a take.
    const behind = "What was recorded behind the end of 1 take is not in it";
    await vi.waitFor(() => expect(start().zipNote).toContain(behind));
  });

  it("comes back with the take it goes on from when the scene's file is gone", async () => {
    // Why this test matters: offered before the older one, it would forget
    // whom it goes on from, stand where it was acted and replace all of the
    // older take.
    await goOn();
    await keep();
    await settled();
    crash();
    const [sceneId] = (await bed.disk.list("")).folders;
    await bed.disk.remove(`${sceneId}/play.json`);
    await openPage();
    expect(kept()).toEqual([]);
    await enter();
    director.act("place");
    for (const isLast of [false, true]) {
      expect(state()).toBe("recovering");
      director.act("watch");
      await keep();
      if (!isLast) director.act("next");
    }
    expect(spans()).toEqual(CUT);
    const [older, next] = kept();
    expect(next).toMatchObject({ continuesId: older!.takeId });
    expect(next!.joint).toBeDefined();
  });

  it("goes back in one step, or lets the rest come back, and that too", async () => {
    await goOn();
    await keep();
    director.act("open and export");
    await until("exported");
    director.act("done");
    director.act("undo");
    expect(spans()).toEqual(WHOLE);
    director.act("redo");
    expect(spans()).toEqual(CUT);
    crash();
    await openPage();
    await enter();
    director.act("place");
    await settled();
    // No undo leads there any more.
    expect(labels()).not.toContain("Undo keep King");
    director.select(kept()[0]!.takeId);
    await vi.waitFor(() => expect(labels()).toContain("Bring back the rest"));
    expect(dock().text).toContain("Its rest would replace 1 other take.");
    director.act("bring rest");
    expect(spans()).toEqual(WHOLE);
    expect(labels()).toContain("Undo the longer take of the King");
    await settled();
    expect(await stored()).toEqual(WHOLE);
    director.act("undo");
    expect(spans()).toEqual(CUT);
  });

  it("goes on at the very end of a take that was played to its end", async () => {
    await ready();
    await perform("king", 3);
    director.act("next");
    await goOnFrom(3.04, 2);
    await keep();
    expect(spans()[0]).toEqual([0, expect.closeTo(3, 5)]);
    expect(kept()[1]!.startS).toBeCloseTo(3, 5);
    expect(kept()[1]!.continuesId).toBe(kept()[0]!.takeId);
  });

  it("leaves the old take whole when the new one is dropped", async () => {
    await goOn();
    director.act("retake");
    director.act("bring back");
    expect(draft()!.continuesId).toBe(kept()[0]!.takeId);
    director.act("retake");
    await settled();
    expect(spans()).toEqual(WHOLE);
    expect(await stored()).toEqual(WHOLE);
    crash();
    await openPage();
    await enter();
    director.act("place");
    director.act("open bin");
    expect(state()).toBe("reviewing");
    await keep();
    expect(spans()).toEqual(CUT);
  });

  /** Every change of the disk from the tap on Continue to the kept take, and
   *  how many came before it. */
  async function cleanRun(): Promise<{ first: number; steps: string[] }> {
    await ready();
    await perform("king", 4);
    director.act("next");
    await settled();
    const first = phone.page.steps.length;
    await goOnFrom(2, 2);
    await keep();
    await settled();
    expect(await stored()).toEqual(CUT);
    return { first, steps: phone.page.steps.slice(first) };
  }

  it("loses neither take when the page is gone at any moment", async () => {
    const { first, steps } = await cleanRun();
    expect(steps.length).toBeGreaterThan(8);
    const ends = { cut: 0, waits: 0, whole: 0 };
    for (let n = 0; n <= steps.length; n++) {
      phone.leaveAr();
      bed = theaterBed();
      await openPage();
      await ready();
      await perform("king", 4);
      director.act("next");
      await settled();
      phone.page.dieAt = first + n;
      // The dead page may get stuck anywhere; what counts is the next one.
      await goOnFrom(2, 2).catch(() => undefined);
      if (state() === "reviewing") director.act("keep");
      await settled();
      crash();
      await openPage();
      const at = `died before ${steps[n]}`;
      const isCut = kept().length === 2;
      const waiting = draft();
      expect(spans(), at).toEqual(isCut ? CUT : WHOLE);
      expect(isCut && waiting !== null, at).toBe(false);
      const olderId = kept()[0]!.takeId;
      expect(waiting?.continuesId ?? olderId, at).toBe(olderId);
      ends[isCut ? "cut" : waiting === null ? "whole" : "waits"] += 1;
      if (waiting !== null) {
        await enter();
        director.act("place");
        director.act("watch");
        await keep();
      }
      // What was found is joined in its place, whatever length it had.
      const isOn = isCut || waiting !== null;
      const joint = [kept()[0]!.lengthS, kept().at(-1)!.startS];
      expect(joint, at).toEqual(isOn ? [about(2), about(2)] : [about(4), 0]);
    }
    // Each of the three ends was met.
    expect(Math.min(...Object.values(ends))).toBeGreaterThan(0);
  }, 60_000);

  it("keeps the old take whole while any one write fails", async () => {
    const { steps } = await cleanRun();
    // Without the names of the folders, which are others the next time.
    const writes = new Set(
      steps.map((text) => text.replaceAll(".", "\\.").replace(/ .*\//, " .*/")),
    );
    expect(writes).toContain("write .*/play\\.json");
    let unrecorded = 0;
    let refused = 0;
    for (const write of writes) {
      phone.leaveAr();
      bed = theaterBed();
      await openPage();
      await ready();
      await perform("king", 4);
      director.act("next");
      await settled();
      const failOf = new RegExp(`^${write}$`);
      await goOnFrom(2, 2, failOf).catch(() => undefined);
      const isRecorded = state() === "reviewing";
      // Where it could not even begin nothing was acted, and it says so.
      expect(isRecorded || dock().isBad, write).toBe(true);
      if (!isRecorded) {
        unrecorded += 1;
        phone.page.failOf = null;
        await act(2);
      }
      expect(await stored(), write).toEqual(WHOLE);
      director.act("keep");
      await vi.waitFor(() => expect(state()).not.toBe("saving"));
      await settled();
      const isRefused = state() === "reviewing";
      expect(spans(), write).toEqual(isRefused ? WHOLE : CUT);
      expect(await stored(), write).toEqual(isRefused ? WHOLE : CUT);
      phone.page.failOf = null;
      if (isRefused) {
        refused += 1;
        await keep();
      }
      await settled();
      expect(spans(), write).toEqual(CUT);
      expect(await stored(), write).toEqual(CUT);
    }
    expect(refused).toBeGreaterThan(1);
    expect(unrecorded).toBeGreaterThan(0);
  }, 60_000);
});

describe("keeping a take", () => {
  it("is asked with the word that the microphone was silent", async () => {
    // Why this test matters: a phone call mutes the microphone and ends
    // nothing; the take looks like any other.
    await ready();
    phone.mutes = { timesMuted: 1, mutedAtEnd: true };
    await act(2);
    expect(dock().text).toMatch(/microphone was silent/);
    expect(director.logText()).toContain('"timesMuted":1,"mutedAtEnd":true');
    phone.mutes = { timesMuted: 0, mutedAtEnd: false };
    director.act("retake");
    await act(2);
    expect(dock().text).not.toMatch(/microphone was silent/);
  });

  it("is refused for one without a voice, whatever the page knows", async () => {
    await ready();
    await act(0, "open");
    director.take.press();
    phone.run(0.6);
    director.act("keep");
    await until("reviewing");
    expect(kept()).toHaveLength(0);
    expect(dock().text).toMatch(/gave no sound/);
    await vi.waitFor(() => expect(labels()).toEqual(["Retake"]));
  });

  it("says when there is no room, keeps nothing half, and works when there is", async () => {
    await ready();
    await act(2, "open", /write/);
    director.take.press();
    phone.run(0.6);
    await settled();
    expect(s().page.trouble).toMatch(/room/);
    director.act("keep");
    await vi.waitFor(() => expect(dock()).toMatchObject({ isBad: true }));
    expect(state()).toBe("reviewing");
    expect(dock().text).toMatch(/room/);
    phone.page.failOf = null;
    await keep();
    expect(s().page.trouble).toBe(null);
    crash();
    await openPage();
    expect(kept()).toHaveLength(1);
  });

  it("is not done when only its voice cannot be written", async () => {
    // Why this test matters: the scene file is small and may still find room.
    // It must not name a take that is not whole on the disk.
    await ready();
    await act(2, "open", /write [^/]+\/[^/]+\//);
    director.take.press();
    phone.run(0.6);
    director.act("keep");
    await vi.waitFor(() => expect(dock()).toMatchObject({ isBad: true }));
    expect(state()).toBe("reviewing");
    expect(kept()).toHaveLength(0);
    await settled();
    crash();
    await openPage();
    expect(kept()).toHaveLength(0);
  });

  it("stays undone on the disk too when only the scene cannot be written", async () => {
    // Why this test matters: the page says that the take waits. What is
    // written later must say the same, or the next page shows a take as kept
    // that this one still asked about.
    await ready();
    await act(1);
    await keep();
    const [before] = kept();
    director.act("next");
    director.pick("king");
    await act(1);
    await settled();
    phone.page.failOf = /write [^/]+\/play\.json/;
    director.act("keep");
    await vi.waitFor(() => expect(dock()).toMatchObject({ isBad: true }));
    expect(state()).toBe("reviewing");
    phone.leaveAr();
    phone.page.failOf = null;
    await director.writeAgain();
    expect(s().page.trouble).toBe(null);
    crash();
    await openPage();
    expect(kept()).toEqual([before]);
    expect(draft()).not.toBe(null);
  });

  it.each([
    ["comes too late", null],
    ["fails", /take\.json/],
  ])("stays done when an earlier Keep %s after it", async (_, failOf) => {
    // Why this test matters: a slow disk still writes the first take when AR
    // is entered again and another take is kept. What the first Keep then
    // writes knows nothing of the second take: written last, the next page
    // asks again about a take that this one showed as kept.
    await ready();
    const { page } = phone;
    const scenes: string[] = [];
    const { write } = page.files;
    page.files.write = async (path, data) => {
      await write(path, data);
      if (path.endsWith("/play.json")) scenes.push(data as string);
    };
    page.holdOf = /write .*take\.json/;
    await act(1);
    await settled();
    director.act("keep");
    expect(state()).toBe("saving");
    phone.leaveAr();
    await enter();
    director.act("place");
    director.act("discard");
    page.holdOf = null;
    director.pick("king");
    await act(1);
    await settled();
    const second = draft()!.takeId;
    page.holdOf = /write .*play\.json/;
    director.act("keep");
    await settled();
    expect(state()).toBe("saving");
    page.failOf = failOf;
    page.release(/take\.json/);
    await settled();
    page.failOf = null;
    page.release();
    await until("kept");
    await settled();
    const asKept = scenes.map((text) => {
      const { scene } = playOf(text, () => undefined);
      return keptTakes(scene).some((take) => take.takeId === second);
    });
    expect(asKept).toContain(true);
    // A page may be gone between any two writes.
    expect(asKept.slice(asKept.indexOf(true))).not.toContain(false);
    crash();
    await openPage();
    expect(kept().map((take) => take.takeId)).toEqual([second]);
  });

  it("tells once that the browser may clear the recordings", async () => {
    phone.device.persist.mockResolvedValue(false);
    await ready();
    await act(1);
    await keep();
    expect(dock().text).toMatch(/may clear/);
    expect(labels()).toEqual(["Next character", "Export the scene"]);
    director.act("next");
    director.pick("king");
    await act(1);
    await keep();
    expect(dock().text).not.toMatch(/may clear/);
  });

  it("shows a kept take whose files are gone, and plays the others", async () => {
    // Why this test matters: a crash in the middle of a deletion or a full
    // disk leaves a scene that names what is not there.
    await ready();
    await act(2);
    await keep();
    director.act("next");
    director.pick("king");
    await act(2);
    await keep();
    const [gone] = kept();
    crash();
    const [sceneId] = (await bed.disk.list("")).folders;
    await bed.disk.remove(`${sceneId}/${gone!.takeId}`);
    await openPage();
    await enter();
    director.act("place");
    await vi.waitFor(() =>
      expect(stripModel(s()).blocks.map((b) => b.isMissing)).toEqual([
        true,
        false,
      ]),
    );
    director.playPause();
    await vi.waitFor(() => expect(phone.context.started).toHaveLength(1));
    phone.run(1);
    director.select(gone!.takeId);
    expect(dock().text).toMatch(/cannot be read/);
  });
});

describe("the sheet of a character", () => {
  const [, HIGH, , BIG] = READY_VOICES;
  const sheet = () => sheetView(s());
  const stored = async () => {
    await settled();
    const [sceneId] = (await bed.disk.list("")).folders;
    const { actors } = await storedScene(bed.disk, sceneId!);
    return actors.find((actor) => actor.actorId === "king")!.voice;
  };
  /** What sounds now and was not told to stop. */
  const sounding = () =>
    phone.context.started.filter((one) => one.stoppedAt === null).at(-1)!;
  /** The next voice is made, and heard from the next frame on. */
  async function made(): Promise<void> {
    await vi.waitFor(() => expect(phone.voices.open).not.toEqual([]), OFTEN);
    phone.voices.answer();
    await vi.waitFor(() => expect(sheet()?.isMaking ?? false).toBe(false));
    phone.run(0.1);
  }
  /** It cannot be made: the worker dies, and the one after it, too. */
  async function dies(): Promise<void> {
    await vi.waitFor(() => expect(phone.voices.open).not.toEqual([]), OFTEN);
    phone.voices.die();
    phone.voices.die();
    await vi.waitFor(() => expect(s().page.reason).not.toBeNull(), OFTEN);
    phone.run(0.1);
  }
  /** Into the king's sheet, with his take of four seconds. */
  async function open(): Promise<void> {
    await enter();
    director.act("place");
    if (kept().length === 0) {
      await perform("king", 4);
      director.act("next");
    }
    director.hand.goTo({ actorId: "king", sceneS: 0 });
    director.act("open sheet");
    await vi.waitFor(() => expect(director.isPlaying()).toBe(true), OFTEN);
    phone.run(0.2);
  }

  it("lets a chosen voice be heard while it plays on, one step and stored", async () => {
    await open();
    expect(sheet()).toMatchObject({ name: "King", readyId: "unchanged" });
    const own = sounding();
    phone.run(1);
    director.sheet.sound(HIGH!.settings);
    phone.run(0.1);
    expect(sheet()).toMatchObject({ readyId: "high", isMaking: true });
    expect(sounding()).toBe(own);
    await made();
    const high = sounding();
    expect(high.buffer).not.toBe(own.buffer);
    expect(high.offset).toBeGreaterThan(1);
    expect(high.offset - high.when).toBeCloseTo(own.offset - own.when, 6);
    expect(await stored()).toMatchObject({ pitch: HIGH!.settings.pitch });
    // Taken back in one step, and heard at once.
    director.act("undo");
    phone.run(0.1);
    expect(director.isPlaying()).toBe(true);
    expect(sounding().buffer).toBe(own.buffer);
    expect(sheet()).toMatchObject({ readyId: "unchanged", canRedo: true });
    expect(await stored()).toBeUndefined();
  });

  it("goes back to the voice before when one cannot be made, and says so", async () => {
    await open();
    director.sheet.sound(HIGH!.settings);
    phone.run(0.1);
    await made();
    const { buffer } = sounding();
    director.sheet.sound(BIG!.settings);
    phone.run(0.1);
    await dies();
    expect(sheet()).toMatchObject({
      readyId: "high",
      trouble: "That voice could not be made. You still hear the one before.",
    });
    expect(sounding().buffer).toBe(buffer);
    expect(await stored()).toMatchObject({ pitch: HIGH!.settings.pitch });
    expect(director.logText()).toContain("voice failed");
    // The next try is a new one, and the words are over.
    director.sheet.sound(BIG!.settings);
    phone.run(0.1);
    expect(sheet()!.trouble).toBe("");
    phone.voices.open = phone.voices.open.slice(-1);
    await made();
    expect(sounding().buffer).not.toBe(buffer);
  });

  it("keeps a voice that came with the scene, also when it cannot be made", async () => {
    // Why this test matters: a phone that fails once would throw away what
    // was chosen on another day.
    await open();
    director.sheet.sound(HIGH!.settings);
    await settled();
    crash();
    await openPage();
    await open();
    await dies();
    expect(s().page.reason).toMatch(/^The changed voice of the King cannot/);
    expect(sheet()).toMatchObject({ readyId: "high" });
    expect(await stored()).toMatchObject({ pitch: HIGH!.settings.pitch });
    const { buffer } = sounding();
    // The chosen one is tapped once more.
    phone.voices.open = [];
    director.sheet.sound(HIGH!.settings);
    phone.run(0.1);
    expect(sheet()).toMatchObject({ trouble: "", isMaking: true });
    await made();
    expect(sounding().buffer).not.toBe(buffer);
  });

  it("takes no take from the disk when it fails while one is kept", async () => {
    // Why this test matters: a take is on the disk before the page counts it
    // as kept. A scene that is written in between knows nothing of it, and
    // written last the next page asks about a take that this one showed as
    // kept, and has the voice that was withdrawn.
    await open();
    director.sheet.sound(HIGH!.settings);
    phone.run(0.1);
    await vi.waitFor(() => expect(phone.voices.open).not.toEqual([]), OFTEN);
    director.sheet.close();
    director.seek(0);
    director.pick("jester");
    await act(1);
    await settled();
    phone.page.holdOf = /write [^/]+\/play\.json/;
    director.act("keep");
    await settled();
    expect(state()).toBe("saving");
    phone.voices.die();
    phone.voices.die();
    await vi.waitFor(() => expect(s().page.reason).not.toBeNull(), OFTEN);
    await settled();
    phone.page.release();
    await until("kept");
    expect(await stored()).toBeUndefined();
    const before = kept().map((take) => take.takeId);
    expect(before).toHaveLength(2);
    crash();
    await openPage();
    expect(kept().map((take) => take.takeId)).toEqual(before);
    expect(draft()).toBeNull();
  });

  it("is closed by Done, and by the end of AR", async () => {
    await open();
    director.sheet.close();
    expect(sheet()).toBeNull();
    expect(director.isPlaying()).toBe(false);
    expect(labels()).toEqual(["Done", "Voice", "Undo keep King"]);
    director.act("open sheet");
    director.sheet.sound(HIGH!.settings);
    phone.run(0.1);
    director.sheet.own(true);
    phone.leaveAr();
    expect(sheet()).toBeNull();
    expect(phone.voices.terminated).toBe(true);
    expect(s().page).toMatchObject({ making: [], isOwnVoice: false });
    await enter();
    director.act("place");
    expect(sheet()).toBeNull();
  });

  it("lets go of the own voice when another one is given to the character", async () => {
    // Why this test matters: the button to hold may be of no use then, and a
    // browser may not say any more when the finger leaves it. The changed
    // voice would never be heard again.
    await open();
    const own = () => s().page.isOwnVoice;
    director.sheet.sound(HIGH!.settings);
    phone.run(0.1);
    await made();
    const high = sounding().buffer;
    director.sheet.own(true);
    director.sheet.sound(BIG!.settings);
    expect(own()).toBe(false);
    phone.run(0.1);
    director.sheet.own(true);
    await dies();
    expect(own()).toBe(false);
    expect(sounding().buffer).toBe(high);
    director.sheet.own(true);
    director.act("undo");
    expect(own()).toBe(false);
  });

  it("does not hide why a take was cut off when a voice fails, and says it afterwards", async () => {
    // Why this test matters: a person has to know that a take was cut before
    // they keep it or act it again.
    await open();
    director.sheet.sound(HIGH!.settings);
    phone.run(0.1);
    await vi.waitFor(() => expect(phone.voices.open).not.toEqual([]), OFTEN);
    director.sheet.close();
    director.pick("jester");
    await act(2, "open");
    director.left();
    const { text } = dock();
    expect(text).toMatch(/^The page was left\./);
    phone.voices.die();
    phone.voices.die();
    const told = () => director.logText().includes("voice failed");
    await vi.waitFor(() => expect(told()).toBe(true), OFTEN);
    expect(dock()).toMatchObject({ text, isBad: false });
    director.act("watch");
    expect(dock().text).toMatch(/^That voice could not be made\./);
    // Once.
    await keep();
    expect(dock().text).not.toMatch(/voice/);
  });

  it("lets go of the own voice when the page is hidden", async () => {
    await open();
    director.sheet.sound(HIGH!.settings);
    director.sheet.own(true);
    director.left();
    expect(s().page.isOwnVoice).toBe(false);
    expect(director.isPlaying()).toBe(false);
  });
});

describe("what is handed over", () => {
  const entries = async (n: number): Promise<string[]> => {
    const reader = new ZipReader(new BlobReader(phone.files[n]!.blob));
    return (await reader.getEntries()).map((entry) => entry.filename);
  };

  it("is the scene with every take and the log", async () => {
    await ready();
    await act(1);
    await keep();
    director.act("open and export");
    await until("exported");
    const [file] = phone.files;
    expect(file!.name).toMatch(/^\d{4}-\d\d-\d\d-\d{4}-theater-/);
    expect(dock().text).toContain(file!.name);
    const names = await entries(0);
    expect(names).toEqual(expect.arrayContaining(["play.json", "log.json"]));
    expect(names.some((n) => n.startsWith(kept()[0]!.takeId))).toBe(true);
    director.act("done");
    expect(state()).toBe("takes");
  });

  it("is what was spoken, with how it is changed beside it", async () => {
    // Why this test matters: a voice can be changed again only from what was
    // recorded.
    await ready();
    await act(1);
    await keep();
    director.act("next");
    director.hand.goTo({ actorId: "king", sceneS: 0 });
    director.act("open sheet");
    director.sheet.sound(READY_VOICES[2]!.settings);
    director.sheet.close();
    director.act("let go");
    director.toggle();
    director.toggle();
    director.act("export");
    await until("exported");
    const reader = new ZipReader(new BlobReader(phone.files[0]!.blob));
    const files = await reader.getEntries();
    const read = async (name: string): Promise<Blob> => {
      const entry = files.find(({ filename }) => filename === name)!;
      if (entry.directory) throw new Error(`${name} is a folder`);
      return entry.getData(new BlobWriter());
    };
    const text = await (await read("play.json")).text();
    const { scene } = playOf(text, () => undefined);
    const { pitch } = READY_VOICES[2]!.settings;
    expect(scene.actors[0]!.voice).toMatchObject({ pitch });
    const { takeId } = kept()[0]!;
    const voice = await read(`${takeId}/voice-0.webm`);
    // One slice of a second, as `act` spoke it.
    expect([...new Uint8Array(await voice.arrayBuffer())]).toEqual([0]);
  });

  it("holds no take that was dropped, replaced or deleted", async () => {
    // Why this test matters: whoever hands the file on hands on a voice. What
    // the person threw away is not to travel with it.
    await enter();
    director.act("place");
    await perform("king", 1);
    const replaced = kept()[0]!.takeId;
    director.act("next");
    director.select(replaced);
    director.act("retake picked");
    await act(1);
    const dropped = draft()!.takeId;
    director.act("retake");
    await act(1);
    await keep();
    await perform("jester", 1);
    await perform("squirrel", 1);
    const [king, jester, squirrel] = kept().map((take) => take.takeId);
    director.act("next");
    director.select(jester!);
    director.act("delete");
    director.act("export");
    await until("exported");
    const names = await entries(0);
    const folders = new Set(
      names.filter((n) => n.includes("/")).map((n) => n.split("/")[0]),
    );
    expect([...folders].sort()).toEqual([king, squirrel].sort());
    expect(new Set([replaced, dropped, king, jester, squirrel]).size).toBe(5);
  });

  it("says so when the file did not leave the page", async () => {
    await ready();
    await act(1);
    await keep();
    phone.device.handOver.mockResolvedValueOnce(false);
    director.act("open and export");
    await vi.waitFor(() => expect(dock().isBad).toBe(true));
    expect(state()).toBe("takes");
    expect(dock().text).toMatch(/not saved/);
  });

  it("can be saved without AR, with the takes that nobody decided about", async () => {
    await ready();
    await act(1, "open");
    phone.leaveAr();
    expect(start().zipNote).toContain("1 take you have not decided about");
    await director.saveZip();
    expect(start().text).toContain(phone.files[0]!.name);
    expect((await entries(0)).some((n) => n.includes("/"))).toBe(true);
  });

  it("is the log alone, by one tap, also when no scene opens", async () => {
    crash();
    phone = theaterPhone(bed.page());
    phone.device.files.mockRejectedValue(new Error("no files here"));
    director = createTheaterDirector(phone.device, "");
    await director.open();
    expect(start().text).toBe("no files here");
    expect(start().log.isDisabled).toBe(false);
    await director.saveLog();
    const [file] = phone.files;
    expect(file!.name).toMatch(/^\d{4}-.*\.json$/);
    expect(await file!.blob.text()).toContain("no files here");
  });
});

describe("a scene", () => {
  it("in another tab is not opened twice", async () => {
    const mine = director;
    phone = theaterPhone(bed.page());
    director = createTheaterDirector(phone.device, "");
    await director.open();
    expect(start()).toMatchObject({ does: "retry" });
    expect(start().text).toMatch(/another tab/);
    expect(mine.getState().page.scene.is).toBe("open");
  });
});

it("warns without ending anything when the stage may have moved", async () => {
  await ready();
  await act(1);
  await keep();
  phone.loseSpace(false);
  expect(state()).toBe("kept");
  expect(dock().text).toMatch(/lost its place/);
  director.act("next");
  expect(dock().isBad).toBe(false);
});

it("moves the stage while nobody has acted on it", async () => {
  await enter();
  director.act("place");
  expect(labels()).toEqual(["Move the stage"]);
  director.act("move stage");
  expect(state()).toBe("placing");
  expect(phone.stage.unplace).toHaveBeenCalled();
});

describe("the stage of a scene that has takes", () => {
  // Why these tests matter: the person sets the whole play down by its ghosts.
  // A stage that is put elsewhere than they stood, or that is lost on the way
  // back, moves every figure at once.
  /** The next day: the king's take is there, and AR begins. */
  async function again(): Promise<void> {
    await ready();
    await act(2);
    await keep();
    crash();
    await openPage();
    await enter();
  }
  const aimed = () => phone.stage.aim.mock.lastCall?.[0] ?? null;
  const ghosts = async () => {
    await vi.waitFor(() => {
      phone.run(0.1);
      expect(aimed()).not.toBeNull();
    });
    phone.run(0.1);
  };

  it("is looked for with the middle of its play on the ring", async () => {
    await again();
    const waits = () => dock().acts[0]!.isDisabled;
    await ghosts();
    const [x, y, z] = await mappedFeet("king", 0);
    expect(aimed()).toEqual([expect.closeTo(x!, 6), expect.closeTo(z!, 6)]);
    expect(y).toBeDefined();
    expect(waits()).toBe(false);
    expect(dock().text).toMatch(/Walk around the ring/);
    expect(phone.context.started).toEqual([]);
    director.act("place");
    expect(state()).toBe("takes");
  });

  it("cannot be put down before its ghosts are known", async () => {
    // Why: it would lie around another point than the one they show.
    await ready();
    await act(2);
    await keep();
    crash();
    await openPage();
    phone.page.holdOf = null;
    const readable = phone.page.files.read;
    let goOn: () => void = () => undefined;
    const isFree = new Promise<void>((resolve) => (goOn = resolve));
    vi.spyOn(phone.page.files, "read").mockImplementation(async (path) => {
      if (path.includes("pose-")) await isFree;
      return readable(path);
    });
    await enter();
    phone.run(0.3);
    expect(dock().acts[0]).toMatchObject({ isDisabled: true });
    goOn();
    await ghosts();
    expect(dock().acts[0]).toMatchObject({ isDisabled: false });
  });

  it("is moved with its ghosts, or left where it was", async () => {
    await again();
    await ghosts();
    director.act("place");
    await settled();
    const { stage } = phone;
    stage.unplace.mockClear();
    director.act("move stage");
    expect(state()).toBe("placing");
    // In the same moment: the old stage is not seen once more.
    expect(aimed()).not.toBeNull();
    director.act("leave stage");
    expect(state()).toBe("takes");
    expect(stage.stay).toHaveBeenCalledOnce();
    director.act("move stage");
    stage.place.mockReturnValueOnce(false);
    director.act("place");
    expect(state()).toBe("placing");
    director.act("place");
    expect(state()).toBe("takes");
    expect(stage.unplace).not.toHaveBeenCalled();
  });

  it("stays while a figure is at hand", async () => {
    await again();
    await ghosts();
    director.act("place");
    await settled();
    phone.run(0.1);
    director.pick("king");
    director.act("move stage");
    expect(state()).toBe("takes");
  });

  it("is said to be off when the phone is lost while it is moved", async () => {
    await again();
    await ghosts();
    director.act("place");
    await settled();
    director.act("move stage");
    phone.loseSpace(false);
    expect(dock().text).toMatch(/lost its place/);
    director.act("place");
    expect(dock().isBad).toBe(false);
  });
});

it("waits for a floor", async () => {
  phone.stage.hasSurface.mockReturnValue(false);
  await enter();
  expect(dock().acts[0]).toMatchObject({ isDisabled: true });
  phone.stage.hasSurface.mockReturnValue(true);
  phone.run(0.1);
  expect(dock().acts[0]).toMatchObject({ isDisabled: false });
});

it("keeps a log without a place, a turn or a sound", async () => {
  await ready();
  await act(2);
  await keep();
  const pages = (JSON.parse(director.logText()) as { pages: unknown[] }).pages;
  const text = JSON.stringify(pages);
  expect(text).toContain('"take stopped"');
  expect(text).toContain('"to":"kept"');
  expect(text).not.toMatch(/position|rotation|startPoint|"feet"/);
});

it("saves what is missing at a tap", async () => {
  await ready();
  await act(1, "open", /write/);
  phone.leaveAr();
  await vi.waitFor(() => expect(s().page.trouble).not.toBe(null));
  await director.writeAgain();
  expect(start().isBad).toBe(true);
  phone.page.failOf = null;
  await director.writeAgain();
  expect(s().page.trouble).toBe(null);
  expect(start().isBad).toBe(false);
});

describe("what is deleted for good", () => {
  const foldersOf = async (): Promise<readonly string[]> => {
    const [sceneId] = (await bed.disk.list("")).folders;
    return (await bed.disk.list(sceneId!)).folders;
  };
  /** A kept take, and one that was replaced by it. */
  async function twoTakes(): Promise<void> {
    await ready();
    await act(2);
    await keep();
    director.act("next");
    director.pick("king");
    director.toggle();
    director.select(kept()[0]!.takeId);
    director.act("retake picked");
    await act(1);
    await keep();
    phone.leaveAr();
    await settled();
  }

  // Why this test matters: a replaced take is somebody's voice and stays on
  // the phone. This is how a person gets rid of it, and of nothing else.
  it("is the bin, and no take of the scene", async () => {
    await twoTakes();
    expect(await foldersOf()).toHaveLength(2);
    director.ask("bin");
    expect(start().question?.text).toMatch(/^This deletes 1 take that you/);
    // Asked, and nothing done yet.
    await settled();
    expect(await foldersOf()).toHaveLength(2);
    await director.confirm();
    expect(start()).toMatchObject({
      text: "The bin is empty.",
      question: null,
      isBad: false,
    });
    expect(await foldersOf()).toEqual([kept()[0]!.takeId]);
    // Nothing leads back to it, here and on the next day.
    expect(s().theater.document.scene.takes).toHaveLength(1);
    await enter();
    director.act("place");
    // The first tap on his name takes his figure at hand.
    director.pick("king");
    director.pick("king");
    expect(labels()).toEqual(["Record the King"]);
    crash();
    await openPage();
    expect(start().text).toBe("The scene has 1 take.");
    expect(start().deletes.map(({ asks }) => asks)).toEqual(["scene"]);
  });

  // Why this test matters: a page that is opened again knows no undo. A take
  // that was replaced or deleted before must still be there to be heard, kept
  // and handed over, or it is lost though its files are on the phone.
  it("is not lost before that: a reload leaves the way back", async () => {
    await twoTakes();
    const [second] = kept();
    const first = s().theater.document.scene.takes[0]!.takeId;
    await enter();
    director.act("place");
    director.select(second!.takeId);
    director.act("delete");
    phone.leaveAr();
    await settled();
    crash();

    await openPage();
    expect(kept()).toEqual([]);
    expect(start().zipNote).toBe("");
    await enter();
    director.act("place");
    expect(labels()).toContain("Bring back a take");
    director.act("open bin");
    expect(state()).toBe("reviewing");
    expect(draft()?.takeId).toBe(second!.takeId);
    await vi.waitFor(() => expect(phone.context.started).toHaveLength(1));
    director.act("bring back");
    expect(draft()?.takeId).toBe(first);
    await keep();
    phone.leaveAr();
    await settled();

    // On the disk, too: with its voice, and the other one still in the bin.
    crash();
    await openPage();
    expect(kept().map((take) => take.takeId)).toEqual([first]);
    await director.saveZip();
    const zip = new ZipReader(new BlobReader(phone.files[0]!.blob));
    const names = (await zip.getEntries()).map((entry) => entry.filename);
    expect(names).toContain(`${first}/voice-0.webm`);
    expect(names.join()).not.toContain(second!.takeId);
    expect(await foldersOf()).toHaveLength(2);
    await enter();
    director.act("place");
    expect(labels()).toEqual([
      "Export the scene",
      "Move the stage",
      "Bring back a take",
    ]);
  });

  // Why this test matters: a page that ends between "Bring back" and "Keep"
  // must ask about the take again, as it was. Offered from its files alone it
  // would lose where it was put and where it was cut: only the play knows that.
  it("is not lost by a crash while it is looked at again", async () => {
    await twoTakes();
    const { scene } = s().theater.document;
    const pin = { atS: 0.5, turn: 1, size: 2, nod: 0, roll: 0, lookAt: null };
    const look = { lengthS: 1, pins: [{ ...pin, shift: [0, 1, 0] as const }] };
    const first = { ...scene.takes[0]!, ...look };
    const { takeId } = first;
    crash();
    const [sceneId] = (await bed.disk.list("")).folders;
    const old = { ...scene, takes: [first, scene.takes[1]!] };
    await writeScene(bed.disk, sceneId!, old);
    await openPage();
    await enter();
    director.act("place");
    director.act("open bin");
    for (let time = 0; time < 2; time++) {
      expect(draft()).toMatchObject({ takeId, ...look });
      await settled();
      crash();
      await openPage();
      const { takes } = s().theater.document.scene;
      expect(takes.map((take) => take.takeId)).not.toContain(takeId);
      expect(await foldersOf()).toHaveLength(2);
    }
  });

  // Why this test matters: a person who is told that a voice is gone must be
  // able to rely on it.
  it("says what could not be deleted, and can be asked again", async () => {
    await twoTakes();
    director.ask("bin");
    phone.page.failOf = /remove .*take-start/;
    await director.confirm();
    // The question stays, and what was said stands in it.
    expect(start()).toMatchObject({
      text: "1 take could not be deleted. Try again.",
      isBad: true,
      isSaid: true,
      question: { title: "Empty the bin?" },
    });
    expect(start().question?.yes.isDisabled).toBe(false);
    expect(await foldersOf()).toHaveLength(2);

    phone.page.failOf = /remove .*voice/;
    await director.confirm();
    expect(start().text).toBe(
      "The bin is empty. Some of the files are still on this phone. They are deleted when this page opens the next time.",
    );
    phone.page.failOf = null;
    await settled();
    crash();
    await openPage();
    await vi.waitFor(async () => expect(await foldersOf()).toHaveLength(1));
  });

  // Why this test matters: a page that ends between the files and the scene
  // leaves a name without files. Nothing is left to delete, and the bin must
  // still become empty.
  it("is a name in the bin whose files are gone already", async () => {
    await twoTakes();
    const [sceneId] = (await bed.disk.list("")).folders;
    const [first] = s().theater.document.scene.takes;
    crash();
    await bed.disk.remove(`${sceneId}/${first!.takeId}`);
    await openPage();
    director.ask("bin");
    await director.confirm();
    expect(start().text).toBe("The bin is empty.");
    expect(start().deletes.map(({ asks }) => asks)).toEqual(["scene"]);
    crash();
    await openPage();
    expect(start().deletes.map(({ asks }) => asks)).toEqual(["scene"]);
  });

  // Why this test matters: what this page cannot read can be the only copy of
  // a take. It goes only when somebody says so.
  it("is what cannot be read, only after a question", async () => {
    await leaveBehind(2);
    crash();
    const [sceneId] = (await bed.disk.list("")).folders;
    const [takeId] = await foldersOf();
    await bed.disk.write(`${sceneId}/${takeId}/take-start.json`, "{}");
    await openPage();
    await settled();
    expect(await foldersOf()).toEqual([takeId]);
    expect(start().text).toContain("1 recording cannot be read here.");
    director.ask("lost");
    await director.confirm();
    expect(start().text).toBe("The recording is deleted.");
    expect(await foldersOf()).toEqual([]);
    expect(start().deletes).toEqual([]);
    expect(start().zipNote).toBe("");
  });

  // Why this test matters: it is the way to start over, and it takes
  // everything, the take that nobody has decided about, too.
  it("is the whole scene, and the page goes on with a new one", async () => {
    await twoTakes();
    await enter();
    director.act("place");
    director.pick("king");
    director.pick("king");
    await act(1);
    phone.leaveAr();
    await settled();
    const [old] = (await bed.disk.list("")).folders;
    director.ask("scene");
    expect(start().question?.text).toContain("1 take you have not decided");
    await director.saveZip();
    expect(phone.files).toHaveLength(1);
    await director.confirm();
    expect(start()).toMatchObject({
      text: "The scene is deleted.",
      question: null,
      deletes: [],
      zipNote: "",
    });
    const folders = (await bed.disk.list("")).folders;
    expect(folders).toHaveLength(1);
    expect(folders).not.toContain(old);
    expect(draft()).toBeNull();

    // The new one is as good as the first.
    await ready();
    await act(1);
    await keep();
    expect(labels()).toEqual(["Next character"]);
    crash();
    await openPage();
    expect(start().text).toBe("The scene has 1 take.");
  });

  // Why this test matters: a scene that is still there must not look deleted,
  // nor one that is gone as if it could be played.
  it("is all or nothing when the disk refuses", async () => {
    await twoTakes();
    director.ask("scene");
    phone.page.failOf = /create .*scene-deleted/;
    await director.confirm();
    expect(start()).toMatchObject({
      text: "There is no room left on this phone. Free some space, then try again.",
      isBad: true,
      isSaid: true,
      question: { copied: "No copy saved yet" },
    });
    expect(kept()).toHaveLength(1);

    phone.page.failOf = /remove .*voice/;
    await director.confirm();
    expect(start().text).toBe(
      "The scene is deleted. Some of the files are still on this phone. They are deleted when this page opens the next time.",
    );
    expect(kept()).toEqual([]);
    phone.page.failOf = null;
    crash();
    await openPage();
    expect(start().text).toBe("Nothing is recorded yet.");
    expect((await bed.disk.list("")).folders).toHaveLength(1);
  });

  // Why this test matters: whoever reads that their voice is deleted does not
  // look for it any more. The page has to say what it knows, and no more.
  it.each([
    [
      1,
      "The scene could not be deleted. What was not saved before is gone. Try again.",
      1,
    ],
    [
      Infinity,
      "It is not certain that the scene is deleted. Open this page again to see whether it is still there.",
      0,
    ],
  ])(
    "is not told as done when the mark cannot be set nor looked for %s times",
    async (times, said, takes) => {
      await twoTakes();
      const [sceneId] = (await bed.disk.list("")).folders;
      const { files } = phone.page;
      const { list } = files;
      let left = times;
      files.list = (folder) =>
        folder === sceneId && left-- > 0
          ? Promise.reject(new Error("bad sector"))
          : list(folder);
      phone.page.failOf = /(create|remove) .*scene-deleted/;
      director.ask("scene");
      await director.confirm();
      expect(start().text).toContain(said);
      expect(start().text).not.toContain("The scene is deleted");
      expect(kept()).toHaveLength(takes);
      phone.page.failOf = null;
      files.list = list;
      crash();
      await openPage();
      expect(kept()).toHaveLength(1);
    },
  );

  // Why this test matters: an answer without a question is a slip, and a
  // question from before AR is not about what was recorded since.
  it("is nothing without a question", async () => {
    await twoTakes();
    await director.confirm();
    director.ask("scene");
    director.ask(null);
    await director.confirm();
    director.ask("scene");
    await enter();
    phone.leaveAr();
    expect(start().question).toBeNull();
    await director.confirm();
    expect(await foldersOf()).toHaveLength(2);
  });
});
