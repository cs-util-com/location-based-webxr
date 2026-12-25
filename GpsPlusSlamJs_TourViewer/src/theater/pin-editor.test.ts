// @vitest-environment jsdom
/**
 * Why these tests matter: a person corrects by hand what they can act only
 * once. A pin that is not found again, not saved, or that takes a kept take
 * with it costs that take, and a hand on a figure must do nothing while
 * somebody acts.
 */
import { Blob as NodeBlob, File as NodeFile } from "node:buffer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { theaterBed } from "../test-support/theater-bed";
import { fingersOn, type Fingers } from "../test-support/theater-fingers";
import { theaterPhone, type TheaterPhone } from "../test-support/theater-phone";
import { keptTakes, parseTheaterScene } from "../theater-document";
import { dockView, stripModel } from "./page-view";
import { TILT_MOST } from "./pin-edit";
import { bubbleView } from "./pin-view";
import {
  createTheaterDirector,
  type TheaterDirector,
} from "./theater-director";
import type { FlowState } from "./theater-session-slice";

let bed: ReturnType<typeof theaterBed>;
let phone: TheaterPhone;
let director: TheaterDirector;
let fingers: Fingers;
/** Beside everybody. */
const NOWHERE = -10_000;

const s = () => director.getState();
const state = () => s().theater.session.state;
const doc = () => s().theater.document;
const until = (wanted: FlowState) =>
  vi.waitFor(() => expect(state()).toBe(wanted), { interval: 5 });
const dock = () => dockView(s(), director.headS(), director.isPlaying());
const labels = () => dock().acts.map((act) => act.label);
const dots = () => stripModel(s()).dots;
const bubble = () => bubbleView(s(), director.headS(), director.isPlaying());
const settled = () =>
  vi.waitFor(
    async () => {
      const before = phone.page.steps.length;
      for (let i = 0; i < 20; i++) await Promise.resolve();
      expect(phone.page.steps.length).toBe(before);
    },
    { interval: 5 },
  );
/** The scene as the next page would find it. */
async function onDisk() {
  const [sceneId] = (await bed.disk.list("")).folders;
  const file = await bed.disk.read(`${sceneId}/scene.json`);
  return parseTheaterScene(JSON.parse(await new Response(file).text()));
}

/** The feet of the king as he is seen now. */
function feet(): readonly number[] {
  phone.run(0.1);
  return phone.figure.update.mock.lastCall![0].feet;
}
/** Taps whoever stands at `x`. */
const tapAt = (x: number) => fingers.tap(fingers.on(x));
/** The king is at hand, and a finger on him begins to move. */
function grab(): number {
  const [x] = feet();
  if (s().page.selectedId !== "king") tapAt(x!);
  fingers.grab(fingers.on(x!));
  return x!;
}
/** Drags the king by so many metres. */
function dragBy(metres: number): void {
  const x = grab();
  fingers.pull(x, x + metres / 2);
  fingers.pull(x + metres / 2, x + metres);
  fingers.up();
}

async function enter(): Promise<void> {
  await director.start({} as HTMLElement);
  phone.run(0.1);
  director.act("place");
}
/** Records and keeps a take of `seconds` from the scene's start. */
async function perform(actorId: string, seconds: number): Promise<void> {
  if (state() === "kept") director.act("next");
  director.seek(0);
  director.pick(actorId);
  director.act("record");
  await until("countdown");
  phone.run(3);
  if (state() === "countdown") phone.run(0.1);
  for (let i = 0; i < seconds; i++) {
    phone.run(1);
    phone.speak(i);
  }
  director.take.press();
  phone.run(0.6);
  expect(state()).toBe("reviewing");
  director.act("keep");
  await until("kept");
}
/** The takes are open and `seconds` of the scene have passed. */
async function openAt(seconds: number): Promise<void> {
  if (state() !== "takes") director.toggle();
  expect(state()).toBe("takes");
  await settled();
  director.seek(seconds);
  phone.run(0.1);
}

beforeEach(async () => {
  // Those of jsdom cannot be read.
  vi.stubGlobal("Blob", NodeBlob);
  vi.stubGlobal("File", NodeFile);
  bed = theaterBed();
  phone = theaterPhone(bed.page());
  director = createTheaterDirector(phone.device, "");
  const room = document.createElement("div");
  document.body.replaceChildren(room);
  director.room.listen(room);
  fingers = fingersOn(room, phone);
  await director.open();
});
afterEach(() => {
  phone.leaveAr();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a figure that is dragged", () => {
  beforeEach(async () => {
    await enter();
    await perform("king", 6);
    await openAt(2);
  });

  it("moves with its whole way, as one step that is saved once, at the end", async () => {
    const writes = () =>
      phone.page.steps.filter((step) => /write .*scene\.json/.test(step));
    const n = writes().length;
    const before = grab();
    for (let i = 1; i <= 6; i++) {
      fingers.pull(before + (i - 1) / 2, before + i / 2);
      expect(feet()[0]).toBeCloseTo(before + i / 2, 6);
    }
    await settled();
    // Nothing is decided while the finger is down.
    expect(doc().past).toHaveLength(1);
    expect(writes()).toHaveLength(n);
    fingers.up();
    await settled();
    expect(doc().past).toHaveLength(2);
    expect(writes()).toHaveLength(n + 1);
    expect((await onDisk()).actors[0]!.base).toMatchObject({ atS: 2 });
    expect(feet()[0]).toBeCloseTo(before + 3, 6);
    expect(dock().text).toBe("Pinned. The whole path of the King moved along.");
    director.seek(5);
    expect(feet()[0]).toBeCloseTo(before + 3 + 3, 1);
  });

  it("finds a pin again at the moment it was made at", async () => {
    // Why this test matters: a time that is rounded on one way only gives a
    // second pin right beside the first, and the figure jumps between them.
    for (const [i, atS] of [1.2345678, 3.3333333, 4.9].entries()) {
      director.seek(atS);
      dragBy(3);
      expect(dots()).toHaveLength(i + 1);
      expect(dock().text).toMatch(/^Pinned/);
    }
    for (const n of [0, 2, 1]) {
      const dot = dots()[n]!;
      director.seek(0);
      director.hand.goTo(dot);
      expect(director.headS()).toBeCloseTo(dot.sceneS, 9);
      expect(bubble()).toMatchObject({ is: "pin" });
      dragBy(1);
      expect(dots()).toHaveLength(3);
      expect(dock().text).toMatch(/^Moved the pin at 0:0/);
    }
    // The same on the way through the disk.
    await settled();
    const scene = await onDisk();
    expect(scene.takes[0]!.pins).toHaveLength(2);
  });

  it("says that it gets a pin of its own where one of a take that is gone holds it", async () => {
    // Why this test matters: the old pin stays, and the next take that it
    // moves shows it again. Who reads that it was moved looks for it there.
    const first = keptTakes(doc().scene)[0]!.takeId;
    // Away from where the phone acts next.
    dragBy(-3);
    director.hand.letGo();
    director.act("done");
    // In the place of the first one.
    await perform("king", 3);
    await openAt(0);
    const [dot] = dots();
    expect(doc().scene.actors[0]!.base).toMatchObject({ takeId: first });
    expect(keptTakes(doc().scene).map((one) => one.takeId)).not.toContain(
      first,
    );
    director.hand.goTo(dot!);
    phone.run(0.1);
    expect(dock().text).toBe(
      "This pin is from a take that is gone. Drag anywhere to set a new one here.",
    );
    dragBy(1);
    expect(dock().text).toMatch(
      /^Pinned at 0:0\d, in place of the pin from a take that is gone\.$/,
    );
    expect(keptTakes(doc().scene)[0]!.pins).toHaveLength(1);
    dragBy(1);
    expect(dock().text).toMatch(/^Moved the pin at 0:0/);
  });

  it("stands where it was put while the finger rests and the phone moves", () => {
    const before = grab();
    fingers.pull(before, before + 1);
    // Another picture under the same finger.
    const seen = phone.stage.view()!;
    const { viewProjection: m } = seen;
    const by = [...m];
    // The camera goes two metres to the left.
    for (const i of [0, 1, 2, 3]) by[12 + i] = m[12 + i]! + 2 * m[i]!;
    const eye = { ...seen.eye, x: seen.eye.x - 2 };
    phone.stage.view.mockReturnValue({ ...seen, eye, viewProjection: by });
    expect(feet()[0]).toBeCloseTo(before + 1, 6);
    fingers.up();
    expect(phone.stage.heightAt).toHaveBeenLastCalledWith(null);
    expect(feet()[0]).toBeCloseTo(before + 1, 6);
  });

  // Why: the phone sees the table some frames after the finger is there.
  it("goes up onto a table that is seen while the finger rests", () => {
    const before = grab();
    fingers.pull(before, before + 1);
    expect(feet()[1]).toBeCloseTo(0, 6);
    const drawnAt = () => fingers.on(feet()[0]!, feet()[1], feet()[2]);
    const seen = drawnAt();
    phone.stage.heightAt.mockReturnValue(0.7);
    expect(feet()[1]).toBeCloseTo(0.7, 6);
    expect(drawnAt().x).toBeCloseTo(seen.x, 3);
    expect(drawnAt().y).toBeCloseTo(seen.y, 3);
    fingers.up();
    expect(feet()[1]).toBeCloseTo(0.7, 6);
  });

  // Why: a hand never rests, and each change makes the whole way anew.
  it("moves in steps of a millimetre, and loses none on the way", () => {
    const before = grab();
    fingers.pull(before, before + 1);
    const [at] = feet();
    fingers.pull(before + 1, before + 1.0006);
    expect(feet()[0]).toBe(at);
    fingers.pull(before + 1.0006, before + 1.0012);
    expect(feet()[0]! - at!).toBeCloseTo(0.0012, 6);
  });

  // Why this test matters: a figure that is too near to be hit well is moved
  // from wherever there is room for a finger.
  it("goes along with a finger that lands anywhere once it is at hand", () => {
    const [before] = feet();
    tapAt(before!);
    fingers.grab({ x: 1900, y: 300 });
    fingers.pull(before!, before! + 2);
    expect(feet()[0]).toBeCloseTo(before! + 2, 6);
    fingers.up();
    expect(dots()).toHaveLength(1);
  });

  it("waits where it was while the finger points nowhere", () => {
    const before = grab();
    fingers.pull(before, before + 1);
    const horizon = { x: 1000, y: 5 };
    fingers.move(horizon);
    expect(feet()[0]).toBeCloseTo(before + 1, 6);
    fingers.up();
    expect(dots()).toHaveLength(1);
  });

  it("says that no surface was seen where it was let go", () => {
    // Why this test matters: it keeps its height then, and beside a table it
    // hangs in the air. The person has to know that the phone did not see it.
    const before = grab();
    phone.stage.isSurfaceSeen.mockReturnValue(false);
    fingers.pull(before, before + 2);
    fingers.up();
    expect(dock().text).toBe(
      "Pinned. The whole path of the King moved along. No surface was seen there, so it keeps its height.",
    );
    phone.stage.isSurfaceSeen.mockReturnValue(true);
    dragBy(1);
    expect(dock().text).toBe("Moved the pin at 0:02.");
  });

  it("says that the finger pointed too far away, also when nothing came of it", () => {
    const FAR = { x: 1000, y: 5 };
    grab();
    fingers.move(FAR);
    phone.run(0.1);
    fingers.up();
    expect(dots()).toHaveLength(0);
    expect(dock().text).toBe("That is too far away. The King stays here.");
    const before = grab();
    fingers.pull(before, before + 1);
    fingers.move(FAR);
    phone.run(0.1);
    fingers.up();
    expect(dots()).toHaveLength(1);
    expect(dock().text).toBe(
      "Pinned. The whole path of the King moved along. Your finger was too far away at the end.",
    );
  });

  it.each(["cancel", "hide the page", "leave AR", "press undo"])(
    "is where it was after: %s",
    (how) => {
      const { scene } = doc();
      const before = grab();
      fingers.pull(before, before + 3);
      expect(feet()[0]).toBeCloseTo(before + 3, 6);
      if (how === "cancel") fingers.lose();
      if (how === "hide the page") director.left();
      if (how === "press undo") director.act("undo");
      if (how === "leave AR") phone.leaveAr();
      fingers.up();
      expect(doc().scene.actors).toEqual(scene.actors);
      if (how === "leave AR" || how === "press undo") return;
      expect(feet()[0]).toBeCloseTo(before, 6);
    },
  );

  it("is told when the change cannot be written, and is written later", async () => {
    phone.page.failOf = /scene\.json/;
    dragBy(3);
    await settled();
    expect(s().page.trouble).toMatch(/not|room/);
    expect((await onDisk()).actors[0]!.base).toBeUndefined();
    phone.page.failOf = null;
    dragBy(1);
    await settled();
    expect(s().page.trouble).toBe(null);
    expect((await onDisk()).actors[0]!.base).toBeDefined();
  });

  it("goes back by an undo, to the moment and the figure of the change", async () => {
    const [before] = feet();
    dragBy(3);
    director.hand.letGo();
    director.seek(5);
    director.act("undo");
    expect(director.headS()).toBeCloseTo(2, 9);
    expect(s().page.selectedId).toBe("king");
    expect(dock().text).toBe("Undone: a pin of the King at 0:02.");
    expect(feet()[0]).toBeCloseTo(before!, 6);
    await settled();
    expect((await onDisk()).actors[0]!.base).toBeUndefined();
    director.seek(0);
    director.act("redo");
    expect(director.headS()).toBeCloseTo(2, 9);
    expect(dock().text).toBe("Done again: a pin of the King at 0:02.");
    expect(feet()[0]).toBeCloseTo(before! + 3, 6);
  });

  it("stops the scene, on a pin when one is right there", async () => {
    dragBy(3);
    director.playPause();
    await vi.waitFor(() => expect(director.isPlaying()).toBe(true));
    phone.run(0.2);
    expect(bubble()).toBe(null);
    // Not by a finger that only lands.
    fingers.down(fingers.on(70));
    expect(director.isPlaying()).toBe(true);
    fingers.move(fingers.on(71));
    phone.run(0.1);
    expect(director.isPlaying()).toBe(false);
    expect(director.headS()).toBeCloseTo(2, 9);
    const [x] = feet();
    fingers.pull(x!, x! + 1);
    expect(feet()[0]).toBeCloseTo(x! + 1, 6);
    fingers.up();
    expect(dots()).toHaveLength(1);
  });
});

describe("a hand on a figure", () => {
  it("means nothing while somebody acts or decides", async () => {
    // Why this test matters: the person is the figure and holds the phone. A
    // thumb on the picture must not open anything over a take.
    await enter();
    await perform("king", 3);
    director.act("next");
    director.pick("jester");
    director.act("record");
    await until("countdown");
    const isRefused = () => {
      const [x] = phone.figure.update.mock.lastCall![0].feet;
      tapAt(x);
      fingers.grab(fingers.on(x));
      fingers.pull(x, x + 1);
      fingers.up();
      expect(s().page.selectedId).toBe(null);
      expect(doc().past).toHaveLength(1);
    };
    isRefused();
    phone.run(3.2);
    expect(state()).toBe("recording");
    isRefused();
    phone.speak(1);
    director.take.press();
    phone.run(0.6);
    expect(state()).toBe("reviewing");
    isRefused();
    phone.page.holdOf = /take\.json/;
    director.act("keep");
    expect(state()).toBe("saving");
    isRefused();
    phone.page.release();
    await until("kept");
  });

  it("opens the takes from where the next one waits", async () => {
    await enter();
    await perform("king", 3);
    phone.run(0.1);
    tapAt(feet()[0]!);
    expect(state()).toBe("takes");
    expect(s().page.selectedId).toBe("king");
    director.act("let go");
    expect(s().page.selectedId).toBe(null);
    // His name takes him at hand, too, and the next tap on it plays him.
    director.pick("king");
    expect(s().page.selectedId).toBe("king");
    director.pick("king");
    expect(state()).toBe("ready");
    tapAt(feet()[0]!);
    expect(state()).toBe("takes");
  });

  it("does not end the warning that the recordings may be cleared", async () => {
    // Why this test matters: it is said once, right after a Keep, where a
    // figure stands in the room to be touched. Nobody has read it by then.
    phone.device.persist.mockResolvedValue(false);
    await enter();
    await perform("king", 3);
    const isTold = () => dock().text.includes("may clear recordings");
    await vi.waitFor(() => expect(isTold()).toBe(true));
    tapAt(feet()[0]!);
    expect(state()).toBe("takes");
    director.toggle();
    await perform("jester", 2);
    expect(isTold()).toBe(true);
    // A button of that state answers it.
    director.act("next");
    await perform("squirrel", 2);
    expect(isTold()).toBe(false);
  });

  it("lets go of a picked take, and a picked take of the figure", async () => {
    await enter();
    await perform("king", 3);
    await openAt(1);
    const { takeId } = keptTakes(doc().scene)[0]!;
    director.select(takeId);
    tapAt(feet()[0]!);
    expect(s().theater.session.pickedId).toBe(null);
    expect(labels()).toContain("Done");
    director.select(takeId);
    expect(s().page.selectedId).toBe(null);
    tapAt(feet()[0]!);
    expect(s().page.selectedId).toBe("king");
    // Beside it: nobody.
    tapAt(NOWHERE);
    expect(s().page.selectedId).toBe(null);
  });

  it("is offered by a pause, unless a take is picked", async () => {
    await enter();
    await perform("king", 3);
    await openAt(1);
    const pause = async () => {
      director.playPause();
      await vi.waitFor(() => expect(director.isPlaying()).toBe(true));
      phone.run(0.2);
      director.playPause();
    };
    director.select(keptTakes(doc().scene)[0]!.takeId);
    await pause();
    expect(s().page.selectedId).toBe(null);
    director.select(keptTakes(doc().scene)[0]!.takeId);
    await pause();
    expect(s().page.selectedId).toBe("king");
  });
});

describe("at a pin", () => {
  beforeEach(async () => {
    await enter();
    await perform("king", 4);
    await perform("jester", 4);
    await openAt(2);
    director.hand.goTo({ actorId: "king", sceneS: 2 });
    phone.run(0.1);
  });
  const pin = () => doc().scene.actors[0]!.base!;

  it("is pinned as it stands", () => {
    const [x] = feet();
    expect(bubble()).toEqual({ is: "free" });
    director.hand.pinHere();
    expect(bubble()).toMatchObject({ is: "pin", canLook: true });
    expect(dock().text).toBe("Held as it is at 0:02.");
    expect(feet()[0]).toBeCloseTo(x!, 6);
  });

  it("looks at whom the person touches, and no more", () => {
    director.hand.pinHere();
    director.hand.ask("look");
    expect(bubble()).toMatchObject({
      ...{ is: "look", name: "King" },
      others: [{ actorId: "jester", name: "Jester" }],
    });
    expect(dock().text).toBe("");
    const jester = phone.figureOf("builtin:jester").update.mock.lastCall![0];
    // Whoever is asked for the way does not look at themselves.
    tapAt(feet()[0]!);
    expect(pin().lookAt).toBe(null);
    tapAt(jester.feet[0]);
    expect(pin().lookAt).toBe("jester");
    expect(bubble()).toMatchObject({ is: "pin", looksAt: "Jester" });
    expect(doc().past).toHaveLength(4);
    director.hand.lookAt(null);
    expect(pin().lookAt).toBe(null);
    director.hand.ask("look");
    tapAt(NOWHERE);
    expect(s().page).toMatchObject({ pinAsk: null, selectedId: "king" });
    expect(doc().past).toHaveLength(5);
  });

  it("tilts the head as far as the knob goes, as one step", () => {
    director.hand.pinHere();
    director.hand.ask("tilt");
    const { length } = doc().past;
    for (const x of [0.2, 0.6, 1]) director.hand.tilt({ x, y: 0 });
    // The pad must not go from under the finger.
    expect(director.hand.isHeld()).toBe(false);
    director.hand.tilted();
    expect(Math.abs(pin().roll)).toBeCloseTo(TILT_MOST);
    expect(pin().nod).toBeCloseTo(0);
    expect(doc().past).toHaveLength(length + 1);
    // The knob is where it was let go, and the question still open.
    expect(director.hand.knob().x).toBeCloseTo(1);
    expect(bubble()).toEqual({ is: "tilt" });
  });

  /** Two fingers on a level line; `apart` px between them, turned by `deg`
   *  clockwise. */
  const pair = (apart: number, deg = 0) => {
    const [x, y] = [
      (apart / 2) * Math.cos((deg * Math.PI) / 180),
      (apart / 2) * Math.sin((deg * Math.PI) / 180),
    ];
    return [
      { x: 1000 - x, y: 300 - y },
      { x: 1000 + x, y: 300 + y },
    ] as const;
  };
  const land = (): void =>
    pair(200).forEach((at, i) => fingers.down(at, i + 1));
  const go = (apart: number, deg = 0): void => {
    pair(apart, deg).forEach((at, i) => fingers.move(at, i + 1));
    phone.run(0.1);
  };
  const lift = (): void => [1, 2].forEach((id) => fingers.up(id));

  it("is sized by two fingers, as one step", () => {
    const { length } = doc().past;
    expect(director.room.tag()?.text).toBe("King");
    land();
    // The size counts from where it is clear that they size.
    go(220);
    go(275);
    expect(director.room.tag()?.text).toBe("125 %");
    go(330);
    expect(director.room.tag()?.text).toBe("150 %");
    expect(director.hand.isHeld()).toBe(true);
    lift();
    expect(director.hand.isHeld()).toBe(false);
    expect(director.room.tag()?.text).toBe("King");
    expect(pin().size).toBeCloseTo(1.5, 6);
    expect(pin()).toMatchObject({ turn: 0, shift: [0, 0, 0] });
    expect(doc().past).toHaveLength(length + 1);
    expect(dock().text).toBe("The size is held by the pin at 0:02.");
    // Fingers that only rest make no pin.
    land();
    lift();
    expect(doc().past).toHaveLength(length + 1);
  });

  it("is turned by two fingers, as one step", () => {
    const { length } = doc().past;
    land();
    for (const deg of [11, 31, 51, 71]) go(200, deg);
    // They turn it by half of what they turn.
    expect(director.room.tag()?.text).toBe("30°");
    lift();
    // Clockwise on the screen is to the right, seen from above.
    expect(pin().turn).toBeCloseTo(-Math.PI / 6, 6);
    expect(pin()).toMatchObject({ size: 1, shift: [0, 0, 0] });
    expect(doc().past).toHaveLength(length + 1);
    expect(dock().text).toBe("The turn is held by the pin at 0:02.");
  });

  // Why this test matters: a finger moves in jumps, so the way back to the
  // start can go from 125 % to nothing at once. A size that nobody sees any
  // more must not be stored.
  it("keeps nothing of two fingers that go back to where they began", () => {
    const { length } = doc().past;
    land();
    for (const apart of [220, 275, 220]) go(apart);
    expect(director.room.tag()?.text).toBe("100 %");
    lift();
    expect(doc().past).toHaveLength(length);
    // The same fingers may go on from there.
    land();
    for (const apart of [220, 275, 220, 242]) go(apart);
    lift();
    expect(pin().size).toBeCloseTo(1.1, 6);
  });

  it("is removed, and comes back by an undo", () => {
    director.hand.pinHere();
    director.hand.remove();
    expect(dots()).toHaveLength(0);
    expect(dock().text).toBe("Removed the pin at 0:02.");
    director.act("undo");
    expect(dots()).toHaveLength(1);
  });

  it("says no more of a change when the play head moves on", () => {
    director.hand.pinHere();
    director.hand.ask("tilt");
    director.seek(3);
    expect(s().page).toMatchObject({ pinAsk: null, note: null });
    expect(dock().text).toBe(
      "Drag anywhere to put the King where it belongs at 0:03.",
    );
  });
});

describe("a base whose take is deleted", () => {
  // Why this test matters: it still moves the takes that are left.
  it("is a dot on the next take, and is removed there", async () => {
    await enter();
    await perform("king", 2);
    const first = keptTakes(doc().scene)[0]!.takeId;
    director.act("next");
    director.pick("king");
    director.seek(5);
    director.act("record");
    await until("countdown");
    phone.run(3.2);
    phone.speak(1);
    phone.run(1);
    director.take.press();
    phone.run(0.6);
    director.act("keep");
    await until("kept");
    await openAt(1);
    dragBy(3);
    director.select(first);
    director.act("delete");
    const [dot] = dots();
    expect(dots()).toHaveLength(1);
    expect(dot!.sceneS).toBeCloseTo(keptTakes(doc().scene)[0]!.startS, 9);
    expect(dot!.takeId).not.toBe(first);
    director.hand.goTo(dot!);
    const [x] = feet();
    expect(bubble()).toMatchObject({ is: "pin" });
    director.hand.remove();
    expect(dots()).toHaveLength(0);
    expect(feet()[0]).toBeCloseTo(x! - 3, 3);
    await settled();
    expect((await onDisk()).actors[0]!.base).toBeUndefined();
    director.act("undo");
    expect(dots()).toHaveLength(1);
    expect(director.headS()).toBeCloseTo(dot!.sceneS, 9);
  });
});

describe("a pin and a Keep that is still written", () => {
  // Why these tests matter: AR may end in the middle of a Keep, and a slow
  // disk still writes that when the person is back and pins a figure. What
  // lands last is what the next page finds.
  it.each([
    ["lands", null],
    ["fails", /take\.json/],
  ])("keeps both when the Keep %s after the pin", async (_, failOf) => {
    await enter();
    await perform("king", 3);
    director.act("next");
    director.pick("jester");
    director.act("record");
    await until("countdown");
    phone.run(3.2);
    phone.speak(1);
    director.take.press();
    phone.run(0.6);
    await settled();
    phone.page.holdOf = /write .*take\.json/;
    director.act("keep");
    expect(state()).toBe("saving");
    phone.leaveAr();
    await enter();
    expect(state()).toBe("recovering");
    // Not while a take waits.
    fingers.grab(fingers.on(70));
    fingers.up();
    expect(s().page.selectedId).toBe(null);
    director.act("discard");
    director.toggle();
    director.seek(1);
    // His take is read anew.
    await vi.waitFor(() => {
      phone.run(0.1);
      expect(phone.figure.object.visible).toBe(true);
    });
    dragBy(3);
    const { base } = doc().scene.actors[0]!;
    expect(base).toBeDefined();
    phone.page.failOf = failOf;
    phone.page.release();
    await settled();
    phone.page.failOf = null;
    await settled();
    const scene = await onDisk();
    expect(scene.actors[0]!.base).toEqual(base);
    expect(scene.takes.map((take) => take.status)).toEqual(["kept", "dropped"]);
  });
});
