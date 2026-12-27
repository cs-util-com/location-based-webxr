/**
 * A figure is acted with the text of the play, on a whole page without the
 * browser. What is written here is what a creator would lose in the middle of
 * a take: their movement, their words, or the play that was there before.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { theaterBed, writeScene } from "../test-support/theater-bed";
import { theaterPhone, type TheaterPhone } from "../test-support/theater-phone";
import {
  NEW_SCENE,
  type NewTake,
  type TheaterScene,
} from "../theater-document";
import {
  createTheaterDirector,
  type TheaterDirector,
} from "./theater-director";

let bed: ReturnType<typeof theaterBed>;
let phone: TheaterPhone;
let director: TheaterDirector;
const overlay = {} as HTMLElement;
const theater = () => director.getState().theater;
const session = () => theater().session;
const scene = () => theater().document.scene;
const draft = () => theater().document.draft;
const kept = () => scene().takes.filter((take) => take.status === "kept");
const keptOf = (actorId: string): NewTake =>
  kept().find((take) => take.actorId === actorId)!;
const until = (state: string) =>
  vi.waitFor(() => expect(session().state).toBe(state));
const line = () => session().script?.at;

/** King, jester, king, jester. */
const WITH_TEXT: TheaterScene = {
  ...NEW_SCENE,
  parts: [
    {
      lines: ["king", "jester", "king", "jester"].map((actorId, i) => ({
        ...{ id: `l${i}`, actorId, text: "Who is there?" },
      })),
    },
  ],
};

/** What the page wrote so far is on the disk. */
const settled = () =>
  vi.waitFor(async () => {
    const before = phone.page.steps.length;
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(phone.page.steps.length).toBe(before);
  });

async function openPage(): Promise<void> {
  phone = theaterPhone(bed.page());
  director = createTheaterDirector(phone.device, "");
  await director.open();
}
async function count(actorId: string): Promise<void> {
  if (session().state === "not-in-ar") {
    await director.start(overlay);
    phone.run(0.1);
    director.act("place");
  }
  if (session().state === "kept") director.act("next");
  director.pick(actorId);
  director.act("record");
  await until("countdown");
}
/** Into the recording of `actorId`. */
async function begin(actorId: string): Promise<void> {
  await count(actorId);
  phone.run(3);
  expect(session().state).toBe("recording");
}
/** `seconds` go by, with the slices of the recorder. */
function act(seconds: number): void {
  phone.run(seconds);
  phone.speak();
}
async function keep(): Promise<void> {
  director.act("keep");
  await until("kept");
}
/** The king says both of his lines, for 2 s and 3 s, and the jester's pass. */
async function actKing(): Promise<void> {
  await begin("king");
  act(2);
  director.take.tap("said");
  while (line() === 1) act(0.1);
  act(3);
  director.take.tap("said");
  while (session().state === "recording") act(0.1);
}
/** The page is gone without a word, and opened again. */
async function crash(): Promise<void> {
  phone.page.die();
  await openPage();
}

beforeEach(async () => {
  bed = theaterBed();
  await writeScene(bed.disk, "00play000-text", WITH_TEXT);
  await openPage();
});
afterEach(() => {
  phone.leaveAr();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a figure that is acted with the text", () => {
  // Why this test matters: it is the whole way of the first one, who has
  // nobody to listen to, and it ends by itself after the last line.
  it("has its lines when the text is over", async () => {
    await actKing();
    expect(session().state).toBe("reviewing");
    expect(draft()).toMatchObject({ startS: 0, againId: null });
    expect(draft()!.lines!.map(({ lineId }) => lineId)).toEqual(["l0", "l2"]);
    await keep();
    await crash();
    expect(keptOf("king").lines).toHaveLength(2);
  });
});

describe("a line while AR draws no picture", () => {
  const [ROOM, VOICE] = [0.001, 0.1];
  /** The microphone hears a voice in these seconds of the context's clock. */
  let spoken: (readonly [fromS: number, toS: number])[] = [];
  const now = () => phone.context.currentTime;
  /** Time passes, and only the page's timer runs. */
  function stall(seconds: number): void {
    for (let i = 0; i < Math.round(seconds / 0.25); i++) {
      phone.wait(0.25);
      vi.advanceTimersByTime(250);
    }
  }
  beforeEach(async () => {
    spoken = [];
    const node = { connect: vi.fn(), disconnect: vi.fn() };
    Object.assign(phone.context, {
      createMediaStreamSource: () => node,
      createAnalyser: () => ({
        ...node,
        getFloatTimeDomainData(samples: Float32Array) {
          const firstS = now() - samples.length / 48_000;
          samples.forEach((_, i) => {
            const t = firstS + i / 48_000;
            const isVoice = spoken.some(([a, b]) => t >= a && t < b);
            samples[i] = isVoice ? VOICE : ROOM;
          });
        },
      }),
    });
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await begin("king");
  });
  afterEach(() => void vi.useRealTimers());
  const firstLine = async () => {
    const beganS = session().script!.beganS!;
    const zeroS = now() - director.take.ranS();
    director.take.tap("said");
    director.take.stop();
    await until("reviewing");
    const { fromS, toS } = draft()!.lines![0]!;
    return { fromS: fromS + zeroS, toS: toS + zeroS, beganS };
  };

  // Why this test matters: what is not measured is a rest, and a rest is
  // silent: the person would hear their line without its last words.
  it("is measured by the timer of the page", async () => {
    act(1);
    const at = now();
    spoken = [[at + 0.4, at + 1.9]];
    stall(4);
    const { fromS, toS } = await firstLine();
    expect(Math.abs(fromS - (at + 0.25))).toBeLessThan(0.05);
    expect(Math.abs(toS - (at + 2.1))).toBeLessThan(0.05);
  });

  // Why this test matters: a tap comes between two pictures, right behind the
  // last word.
  it("is measured up to the tap", async () => {
    const at = now() + 1;
    spoken = [[at - 0.5, at + 0.4]];
    act(1);
    phone.wait(0.5);
    const { toS } = await firstLine();
    expect(toS).toBeGreaterThan(at + 0.38);
  });
});

describe("a second figure", () => {
  beforeEach(async () => {
    await actKing();
    await keep();
  });

  // Why this test matters: this is what the text is for. The king speaks when
  // his line comes, however slow the jester is, and the play that is kept is
  // the one that was acted. It is one undo.
  it("hears the first one, who then speaks when his line comes", async () => {
    const before = { king: keptOf("king"), past: theater().document.past };
    await begin("jester");
    expect(line()).toBe(0);
    act(1);
    expect(phone.context.started.length).toBeGreaterThan(0);
    while (line() === 0) act(0.1);
    // Nobody hurries.
    act(7);
    expect(line()).toBe(1);
    director.take.tap("said");
    while (line() === 2) act(0.1);
    act(2);
    director.take.tap("said");
    await until("reviewing");
    expect(keptOf("king")).toEqual(before.king);
    await keep();
    const king = keptOf("king");
    const { lines } = keptOf("jester");
    expect(lines).toHaveLength(2);
    expect(king.pauses?.length).toBeGreaterThan(0);
    expect(king.lengthS).toBeGreaterThan(before.king.lengthS + 4);
    expect(theater().document.past).toHaveLength(before.past.length + 1);
    director.act("next");
    director.act("undo");
    expect(kept()).toEqual([before.king]);
  });

  /** The jester has said a line, and is in the middle of his second one. */
  async function halfway(): Promise<void> {
    await begin("jester");
    while (line() === 0) act(0.1);
    act(4);
    director.take.tap("said");
    while (line() === 2) act(0.1);
    act(1);
  }

  // Why this test matters: each is a way in which a take ends in the middle.
  // Without its lines nobody would find what was said again; with the king
  // moved and no jester beside him the play is broken.
  it.each<[string, () => unknown]>([
    ["Stop", () => director.take.stop()],
    ["a lost place", () => phone.loseSpace(false)],
    ["a page that is hidden", () => director.left()],
    ["the end of AR", () => phone.leaveAr()],
    [
      "a call that takes the microphone",
      () => phone.mic.track.dispatchEvent(new Event("ended")),
    ],
  ])("keeps what was said until %s", async (_name, end) => {
    const king = keptOf("king");
    await halfway();
    end();
    await vi.waitFor(() => expect(draft()).not.toBeNull());
    expect(draft()!.lines![0]).toMatchObject({ lineId: "l1" });
    expect(keptOf("king")).toEqual(king);
    await settled();
    await crash();
    // It waits again, with its lines, beside a king who has not moved.
    await vi.waitFor(() => expect(draft()?.lines?.[0]?.lineId).toBe("l1"));
    expect(kept()).toEqual([king]);
  });

  // Why this test matters: nothing says goodbye in a crash. The tape is there
  // up to its last second, and nobody else was moved.
  it("is offered as it was recorded after a crash in the middle", async () => {
    const king = keptOf("king");
    await halfway();
    const { takeId } = session();
    await settled();
    await crash();
    await vi.waitFor(() => expect(draft()?.takeId).toBe(takeId));
    expect(draft()).not.toHaveProperty("lines");
    expect(kept()).toEqual([king]);
  });

  // Why this test matters: a text begins at the beginning. A take that says
  // another second comes back there after a crash, behind the older one, and is
  // kept as its end instead of in its place.
  it("is offered from the first second on, wherever the play head was", async () => {
    const { takeId: olderId } = keptOf("king");
    director.toggle();
    director.select(olderId);
    director.seek(2);
    director.act("continue");
    expect(session()).toMatchObject({ headS: 2, continuesId: olderId });
    director.act("record");
    await until("countdown");
    phone.run(3);
    act(2);
    const { takeId } = session();
    await settled();
    await crash();
    await vi.waitFor(() => expect(draft()?.takeId).toBe(takeId));
    expect(draft()!.startS).toBe(0);
    expect(draft()).not.toHaveProperty("continuesId");
  });

  // Why this test matters: with a full disk the take cannot be kept, and then
  // nobody may have moved for it.
  it("moves nobody when it cannot be stored", async () => {
    const king = keptOf("king");
    await halfway();
    director.take.stop();
    await until("reviewing");
    phone.page.failOf = /./;
    director.act("keep");
    await until("reviewing");
    expect(kept()).toEqual([king]);
    expect(draft()?.lines).toBeDefined();
    phone.page.failOf = null;
    await keep();
    expect(kept()).toHaveLength(2);
  });

  // Why this test matters: a slip of the tongue is no reason to begin anew. It
  // stays on the tape and only the second try is heard.
  it("says a line again, and only the last try plays", async () => {
    await begin("jester");
    while (line() === 0) act(0.1);
    act(4);
    director.take.tap("again");
    expect(line()).toBe(1);
    act(3);
    director.take.tap("said");
    while (line() === 2) act(0.1);
    act(2);
    const ranS = director.take.ranS();
    director.take.stop();
    await until("reviewing");
    const { lines, lengthS } = draft()!;
    expect(lines!.map(({ lineId }) => lineId)).toEqual(["l1", "l3"]);
    expect(lines![0]!.toS - lines![0]!.fromS).toBeCloseTo(3, 1);
    expect(ranS - lengthS).toBeGreaterThan(3);
    const { takeId } = draft()!;
    await keep();
    const stored = await bed.disk.read(
      `${director.getState().page.sceneId}/${takeId}/take.json`,
    );
    const tape = JSON.parse(await stored!.text()) as { lengthS: number };
    expect(tape.lengthS).toBeCloseTo(ranS, 1);
  });

  // Why this test matters: the third minute is over in the middle of a word.
  // That line is on the tape, but the play ends with a whole one.
  it("ends with a whole line when the take is full, and says so", async () => {
    await begin("jester");
    while (line() === 0) act(0.1);
    act(4);
    director.take.tap("said");
    while (session().state === "recording") act(1);
    expect(session().state).toBe("reviewing");
    expect(draft()!.lines!.map(({ lineId }) => lineId)).toEqual(["l1"]);
    expect(draft()!.lengthS).toBeLessThan(15);
    expect(director.getState().page.reason).toMatch(/last line that was done/);
  });

  // Why this test matters: such a take has no line in it and counts as one
  // that was acted without the text. Nobody would look for the reason.
  it("says when the take was full before a line was done", async () => {
    await begin("jester");
    while (session().state === "recording") act(1);
    expect(draft()!.lines).toBeUndefined();
    expect(director.getState().page.reason).toMatch(/none of your lines/);
  });

  // Why this test matters: "Back" is a choice. It leaves the play as it was.
  it("moves nobody when it is not kept", async () => {
    const king = keptOf("king");
    await halfway();
    director.take.stop();
    await until("reviewing");
    director.act("retake");
    expect(kept()).toEqual([king]);
  });
});
