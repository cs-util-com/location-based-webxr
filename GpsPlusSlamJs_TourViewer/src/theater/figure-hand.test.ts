// @vitest-environment jsdom
/**
 * Why these tests matter: a finger that nothing answers looks like a page
 * that is broken. Whoever touches a figure has to see that it was taken, or
 * to read why not, and must be able to get at each one of several who stand
 * in one another. Afterwards the log has to tell which of these it was.
 */
import { Blob as NodeBlob, File as NodeFile } from "node:buffer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  storedScene,
  theaterBed,
  writeScene,
} from "../test-support/theater-bed";
import { fingersOn, type Fingers } from "../test-support/theater-fingers";
import { theaterPhone, type TheaterPhone } from "../test-support/theater-phone";
import { keptTakes } from "../theater-document";
import { SETTLE_MS } from "./figure-hand";
import { dockView, stripModel } from "./page-view";
import { sheetView } from "./sheet-view";
import {
  createTheaterDirector,
  type TheaterDirector,
} from "./theater-director";
import type { FlowState } from "./theater-session-slice";

let bed: ReturnType<typeof theaterBed>;
let phone: TheaterPhone;
let director: TheaterDirector;
let fingers: Fingers;

const s = () => director.getState();
const state = () => s().theater.session.state;
const until = (wanted: FlowState) =>
  vi.waitFor(() => expect(state()).toBe(wanted), { interval: 5 });
const words = () => dockView(s(), director.headS(), director.isPlaying()).text;
const held = () => s().page.selectedId;
const pins = (actorId: string) =>
  stripModel(s()).dots.filter((dot) => dot.actorId === actorId);
type Placed = Parameters<TheaterPhone["figure"]["update"]>[0];
const placed = (actorId = "king"): Placed => {
  phone.run(0.1);
  return phone.figureOf(`builtin:${actorId}`).update.mock.lastCall![0];
};
const xOf = (actorId = "king"): number => placed(actorId).feet[0];
const tap = (actorId = "king"): void =>
  fingers.tap(fingers.on(xOf(actorId), 0.5));
/** Beside everybody. */
const NOBODY = { x: -10_000, y: 300 };

/** What the log says of the room, without its times. */
function logged(kind: "room touch" | "room gesture"): object[] {
  const { pages } = JSON.parse(director.logText()) as {
    pages: { entries: Record<string, unknown>[] }[];
  };
  return pages.flatMap(({ entries }) =>
    entries.filter((entry) => entry["kind"] === kind),
  );
}

async function enter(): Promise<void> {
  await director.start({} as HTMLElement);
  phone.run(0.1);
  director.act("place");
}
/** Records a take from the scene's start, which waits for a decision. */
async function act(actorId: string, seconds = 3): Promise<void> {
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
}
async function perform(actorId: string, seconds = 3): Promise<void> {
  await act(actorId, seconds);
  director.act("keep");
  await until("kept");
}
/** The takes are open at the first second of the scene. */
function openTakes(): void {
  if (state() !== "takes") director.toggle();
  expect(state()).toBe("takes");
  if (director.isPlaying()) director.playPause();
  director.seek(1);
  phone.run(0.1);
}
/** Whoever is at hand goes to `x`. */
function dragTo(actorId: string, x: number): void {
  const [from, up, z] = placed(actorId).feet;
  fingers.grab({ x: 1000, y: 1500 });
  fingers.pull(from, x, z, up);
  fingers.up();
}

async function openPage(search = ""): Promise<void> {
  phone = theaterPhone(bed.page());
  director = createTheaterDirector(phone.device, search);
  const room = document.createElement("div");
  document.body.replaceChildren(room);
  director.room.listen(room);
  fingers = fingersOn(room, phone);
  await director.open();
  await enter();
}

beforeEach(async () => {
  // Those of jsdom cannot be read.
  vi.stubGlobal("Blob", NodeBlob);
  vi.stubGlobal("File", NodeFile);
  bed = theaterBed();
  await openPage();
});
afterEach(() => {
  phone.leaveAr();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a finger that takes nobody", () => {
  it.each(["tap", "drag", "two fingers"])(
    "is told what comes first while a take waits: %s",
    async (how) => {
      await act("king");
      // It is played at once.
      await vi.waitFor(() => expect(director.isPlaying()).toBe(true));
      phone.run(0.5);
      const at = fingers.on(xOf(), 0.5);
      if (how === "tap") fingers.tap(at);
      else if (how === "drag") {
        fingers.grab(at);
        fingers.up();
      } else {
        fingers.down(at);
        fingers.down({ x: at.x + 60, y: at.y }, 2);
        fingers.up();
        fingers.up(2);
      }
      expect(words()).toBe("Keep the take first, then you can move the King.");
      expect(state()).toBe("reviewing");
      expect(held()).toBe(null);
      expect(logged("room touch")).toMatchObject([
        { state: "reviewing", is: how, met: "king", refused: "reviewing" },
      ]);
      // What was said is over with the next step.
      director.act("keep");
      await until("kept");
      expect(words()).toBe(
        "The King's take is saved. Tap a figure to move it.",
      );
    },
  );

  it("is not answered beside everybody, only written down", async () => {
    await act("king");
    const before = words();
    fingers.tap(NOBODY);
    expect(words()).toBe(before);
    expect(logged("room touch")).toMatchObject([
      { is: "tap", met: null, others: 0, refused: "reviewing" },
    ]);
  });

  it("is told to take somebody first when two of them land beside", async () => {
    await perform("king");
    openTakes();
    phone.run(0.5);
    fingers.down({ x: 100, y: 1900 });
    fingers.down({ x: 200, y: 1900 }, 2);
    fingers.up();
    fingers.up(2);
    expect(words()).toBe("Tap a figure first, then drag or pinch.");
    expect(logged("room touch")).toMatchObject([
      { is: "two fingers", met: null, refused: "nobody at hand" },
    ]);
  });

  // Why this test matters: a tap on "Keep" that comes twice must not open
  // the takes, and nobody could tell afterwards why a tap did nothing.
  it("came right after another question: it was meant for that", async () => {
    await perform("king");
    const x = xOf();
    director.act("next");
    phone.run(0.1);
    fingers.down(fingers.on(x, 0.5));
    fingers.up();
    expect(held()).toBe(null);
    expect(logged("room touch")).toMatchObject([
      { met: "king", refused: "too soon" },
    ]);
    phone.run(SETTLE_MS / 1000 + 0.1);
    fingers.down(fingers.on(x, 0.5));
    fingers.up();
    expect(held()).toBe("king");
    expect(logged("room touch")[1]).toMatchObject({ refused: null });
  });

  it("changes nobody while a sheet is open, and a tap turns it", async () => {
    await perform("king");
    await perform("jester");
    openTakes();
    tap("king");
    director.act("open sheet");
    await vi.waitFor(() => expect(director.isPlaying()).toBe(true));
    phone.run(0.6);
    const sheet = () => sheetView(s());
    expect(sheet()).toMatchObject({ name: "King" });
    const x = xOf("jester");
    expect(x - xOf("king")).toBeGreaterThan(3);
    const before = xOf("king");
    fingers.grab(fingers.on(before, 0.5));
    fingers.pull(before, before + 5);
    fingers.up();
    fingers.down({ x: 100, y: 300 });
    fingers.down({ x: 200, y: 300 }, 2);
    fingers.move({ x: 400, y: 300 }, 2);
    phone.run(0.1);
    fingers.up(2);
    fingers.up();
    expect(sheet()).toMatchObject({ name: "King" });
    tap("jester");
    expect(sheet()).toMatchObject({ name: "Jester" });
    // A tap beside everybody changes nothing.
    fingers.tap(NOBODY);
    expect(sheet()).toMatchObject({ name: "Jester" });
    const { scene } = s().theater.document;
    expect(keptTakes(scene).every((take) => take.pins === undefined)).toBe(
      true,
    );
    expect(stripModel(s()).dots).toEqual([]);
  });
});

describe("a figure that is touched", () => {
  it("is at hand at once, says how it is moved, and has its name on it", async () => {
    await perform("king");
    expect(director.room.tag()).toBe(null);
    tap();
    // From "kept", in one tap.
    expect(state()).toBe("takes");
    expect(held()).toBe("king");
    if (director.isPlaying()) director.playPause();
    phone.run(0.1);
    expect(words()).toMatch(/Drag anywhere to /);
    const tag = director.room.tag()!;
    expect(tag.text).toBe("King");
    // Over his head.
    const { feet } = placed();
    const [feetAt, headAt] = [0, 1.5].map((up) => fingers.on(feet[0], up));
    expect(Math.abs(tag.at.x - feetAt!.x)).toBeLessThan(60);
    expect(tag.at.y).toBeLessThan(headAt!.y);
  });

  // Why this test matters: a giant that could only be taken where a king would
  // stand looks like one that cannot be moved.
  it("can be touched as large as it is drawn, also one of the play's own", async () => {
    await perform("king");
    openTakes();
    const met = () => logged("room touch").at(-1);
    fingers.tap(fingers.on(xOf() + 3, 0.5));
    expect(met()).toMatchObject({ is: "tap", met: null });
    const { sceneId } = s().page;
    phone.leaveAr();
    phone.page.die();
    const scene = await storedScene(bed.disk, sceneId!);
    const giant = { figureId: "giant", heightM: 10, crownTop: 0, neck: 0.3 };
    const [king, ...others] = scene.actors;
    await writeScene(bed.disk, sceneId!, {
      ...scene,
      figures: [giant],
      actors: [{ ...king!, libraryId: "own:giant" }, ...others],
    });
    await openPage();
    openTakes();
    const { update } = phone.figureOf("own:giant");
    await vi.waitFor(() => {
      phone.run(0.1);
      expect(update).toHaveBeenCalled();
    });
    const { feet } = update.mock.lastCall![0];
    fingers.tap(fingers.on(feet[0] + 3, 0.5));
    expect(met()).toMatchObject({ is: "tap", met: "king" });
  });

  // Why this test matters: whoever is not sure whether a figure can be touched
  // presses longer than one taps, and must not be left without an answer.
  it("is taken by a slow press, too", async () => {
    await perform("king");
    openTakes();
    phone.run(0.5);
    const spot = fingers.on(xOf(), 0.5);
    fingers.down(spot);
    await new Promise((done) => setTimeout(done, 450));
    phone.run(0.1);
    fingers.up();
    expect(held()).toBe("king");
    expect(words()).toMatch(/^Drag anywhere to /);
    expect(logged("room touch")).toMatchObject([
      { is: "press", met: "king", refused: null },
    ]);
  });

  it("is not taken by a finger that the browser took away", async () => {
    await perform("king");
    openTakes();
    phone.run(0.5);
    fingers.down(fingers.on(xOf(), 0.5));
    fingers.lose();
    expect(held()).toBe(null);
    expect(logged("room touch")).toMatchObject([{ is: "rest", met: "king" }]);
  });

  // Why this test matters: a drag that takes and moves in one could mean
  // anybody of those who stand there.
  it("is only taken by the first drag, and moved by the next", async () => {
    await perform("king");
    openTakes();
    const before = xOf();
    const drag = () => {
      fingers.grab(fingers.on(before, 0.5));
      fingers.pull(before, before + 2);
      fingers.up();
      phone.run(0.5);
    };
    phone.run(0.5);
    drag();
    expect(held()).toBe("king");
    expect(xOf()).toBeCloseTo(before, 6);
    expect(words()).toMatch(/^Drag anywhere to /);
    drag();
    expect(xOf()).toBeCloseTo(before + 2, 6);
    expect(logged("room touch")).toMatchObject([
      { is: "drag", met: "king", refused: null },
      { is: "drag", met: "king", refused: null },
    ]);
    expect(logged("room gesture")).toMatchObject([
      { actorId: "king", changes: "move", isMade: true },
    ]);
  });

  it("gives way to the next one who stands there, and to all in turn", async () => {
    // One that is led hangs from the hand of a phone that is held so high, and
    // does not stand in the others.
    phone.leaveAr();
    phone.page.die();
    await openPage("?lead=0");
    for (const actorId of ["king", "jester", "squirrel"]) {
      await perform(actorId);
    }
    openTakes();
    const x = xOf("king");
    for (const actorId of ["jester", "squirrel"]) {
      tap(actorId);
      expect(held()).toBe(actorId);
      dragTo(actorId, x);
      expect(xOf(actorId)).toBeCloseTo(x, 6);
    }
    fingers.tap(NOBODY);
    expect(held()).toBe(null);
    // Low, where the smallest of them is, too.
    const there = fingers.on(x, 0.1);
    const seen = Array.from({ length: 4 }, () => {
      fingers.tap(there);
      return held();
    });
    expect(new Set(seen.slice(0, 3))).toEqual(
      new Set(["king", "jester", "squirrel"]),
    );
    expect(seen[3]).toBe(seen[0]);
    expect(words()).toMatch(/Tap again for the next one who stands here\.$/);
    expect(logged("room touch").at(-1)).toMatchObject({ others: 2 });
  });
});

describe("a name on the strip", () => {
  const nameTap = (actorId: string) =>
    stripModel(s()).lanes.find((lane) => lane.actorId === actorId)!.tap;

  // Why this test matters: a figure behind the person, or one that fills the
  // whole picture, is met by no finger.
  it("takes the figure at hand, also one that is not on yet", async () => {
    await perform("king");
    await perform("jester");
    openTakes();
    expect(nameTap("king")).toBe("select");
    director.pick("king");
    expect(held()).toBe("king");
    expect(state()).toBe("takes");
    expect(words()).toBe(
      "Drag anywhere to move the King. Tap the name again to play it.",
    );
    expect(nameTap("king")).toBe("play");
    expect(nameTap("jester")).toBe("select");
    director.pick("jester");
    expect(held()).toBe("jester");
    director.pick("jester");
    expect(state()).toBe("ready");
    expect(s().theater.session.actorId).toBe("jester");
  });

  it("goes to where that one comes on", async () => {
    await perform("king", 4);
    director.act("next");
    director.seek(3);
    director.pick("jester");
    director.act("record");
    await until("countdown");
    phone.run(3.1);
    phone.run(1);
    phone.speak();
    director.take.press();
    phone.run(0.6);
    director.act("keep");
    await until("kept");
    openTakes();
    director.seek(0);
    director.pick("jester");
    expect(director.headS()).toBeCloseTo(3, 1);
    expect(words()).toMatch(/^Drag anywhere to move the Jester\./);
  });

  // Why this test matters: "Who do you play next?" is answered by a name.
  it("answers the question who is played next", async () => {
    await perform("king");
    director.act("next");
    expect(state()).toBe("choosing");
    expect(nameTap("king")).toBe("play");
    expect(nameTap("jester")).toBe("add");
    director.pick("king");
    expect(state()).toBe("ready");
  });
});

describe("the figure at hand", () => {
  beforeEach(async () => {
    await perform("king");
    openTakes();
    tap();
    phone.run(0.5);
  });

  /** Two fingers that go up together by so many px. */
  function liftBy(px: number): void {
    const at = [
      { x: 900, y: 1500 },
      { x: 1100, y: 1500 },
    ];
    at.forEach((spot, i) => fingers.down(spot, i + 1));
    // It counts from where it is clear that they lift.
    for (const up of [30, 30 + px]) {
      at.forEach(({ x, y }, i) => fingers.move({ x, y: y - up }, i + 1));
      phone.run(0.1);
    }
    [1, 2].forEach((id) => fingers.up(id));
  }

  it("is lifted, and stays as high when it is moved on", () => {
    liftBy(60);
    const [x, up] = placed().feet;
    expect(up).toBeGreaterThan(0.2);
    expect(words()).toMatch(/^The height is held by the pin at 0:01/);
    expect(logged("room gesture")).toMatchObject([
      { changes: "lift", isMade: true },
    ]);
    dragTo("king", x + 2);
    expect(placed().feet[0]).toBeCloseTo(x + 2, 6);
    expect(placed().feet[1]).toBeCloseTo(up, 6);
  });

  // Why this test matters: the way from pin to pin may go up. The ring and the
  // finger would keep to the level that the figure has left.
  it("is held on the level on which a hand has stopped it", async () => {
    liftBy(120);
    const [, high] = placed().feet;
    director.seek(2.5);
    phone.run(0.6);
    liftBy(-120);
    director.seek(1);
    phone.run(0.1);
    director.playPause();
    await vi.waitFor(() => expect(director.isPlaying()).toBe(true));
    phone.run(0.2);
    expect(placed().feet[1]).toBeLessThan(high);
    fingers.down({ x: 1000, y: 1500 });
    phone.run(0.6);
    fingers.move({ x: 1000, y: 1520 });
    phone.run(0.1);
    expect(director.isPlaying()).toBe(false);
    const [x, up, z] = placed().feet;
    fingers.pull(x, x + 1, z, up);
    expect(placed().feet[0]).toBeCloseTo(x + 1, 6);
    expect(placed().feet[1]).toBeCloseTo(up, 6);
    fingers.up();
  });

  // Why this test matters: a sofa or what the phone takes for one must not
  // stop a hand. Whoever moves a figure sees best where it belongs.
  it("goes as low as the hand wants, also below the floor", () => {
    liftBy(60);
    const [, up] = placed().feet;
    liftBy(-20);
    const [, lower] = placed().feet;
    expect(lower).toBeLessThan(up - 0.05);
    expect(lower).toBeGreaterThan(0);
    liftBy(-160);
    const [x, under] = placed().feet;
    expect(under).toBeLessThan(-0.2);
    // And it can be moved about down there, and be lifted out again.
    dragTo("king", x + 2);
    expect(placed().feet[0]).toBeCloseTo(x + 2, 6);
    expect(placed().feet[1]).toBeCloseTo(under, 6);
    liftBy(300);
    expect(placed().feet[1]).toBeGreaterThan(0);
  });

  it("shows by how much it goes up or down", () => {
    liftBy(60);
    const at = [900, 1100];
    at.forEach((x, i) => fingers.down({ x, y: 1300 }, i + 1));
    for (const y of [1330, 1360]) {
      at.forEach((x, i) => fingers.move({ x, y }, i + 1));
      phone.run(0.1);
    }
    expect(director.room.tag()?.text).toMatch(/^-0\.\d\d m$/);
    for (const y of [1330, 1280]) {
      at.forEach((x, i) => fingers.move({ x, y }, i + 1));
      phone.run(0.1);
    }
    expect(director.room.tag()?.text).toMatch(/^\+0\.\d\d m$/);
  });

  it("asks for no surface, whatever a hand does", () => {
    phone.stage.surfaceBelow.mockClear();
    dragTo("king", xOf() + 2);
    liftBy(60);
    phone.run(1);
    for (const [point] of phone.stage.surfaceBelow.mock.calls)
      expect(point).toBe(null);
  });

  it("can be moved while it is not in the picture, and that is said", () => {
    const seen = phone.stage.view()!;
    // The person has turned round.
    const viewProjection = seen.viewProjection.map((v) => -v);
    phone.stage.view.mockReturnValue({ ...seen, viewProjection });
    phone.run(0.1);
    expect(director.room.tag()).toMatchObject({
      text: "The King is not in the picture",
      at: { x: seen.widthPx / 2 },
    });
    const before = placed().feet;
    fingers.grab({ x: 1000, y: 1000 });
    fingers.move({ x: 1000, y: 800 });
    phone.run(0.1);
    fingers.up();
    const after = placed().feet;
    // Up on the screen is where the person looks now.
    expect(after[2] - before[2]).toBeGreaterThan(0.3);
    expect(pins("king")).toHaveLength(1);
    expect(words()).toBe("Pinned. The whole path of the King moved along.");
  });

  // Why this test matters: the other hand is free while one finger drags. What
  // it asks for must not get the change that was meant for this moment.
  it.each(["another name", "another moment", "a pin"])(
    "is let go of when the strip is asked for %s",
    async (what) => {
      await perform("jester");
      openTakes();
      tap("king");
      phone.run(0.5);
      dragTo("king", xOf() + 1);
      const [pin] = pins("king");
      const { scene } = s().theater.document;
      const before = xOf();
      fingers.grab({ x: 1000, y: 1500 });
      fingers.pull(before, before + 2);
      expect(director.hand.isHeld()).toBe(true);
      if (what === "another name") director.pick("jester");
      else if (what === "another moment") director.seek(2);
      else director.hand.goTo(pin!);
      expect(director.hand.isHeld()).toBe(false);
      fingers.move({ x: 1300, y: 1500 });
      phone.run(0.1);
      fingers.up();
      expect(s().theater.document.scene).toBe(scene);
    },
  );

  // Why this test matters: a log is given to others. It says what happened,
  // and not where in somebody's home.
  it("leaves no place in the log", () => {
    dragTo("king", xOf() + 3);
    for (const kind of ["room touch", "room gesture"] as const) {
      const entries = logged(kind);
      expect(entries.length).toBeGreaterThan(0);
      for (const entry of entries) {
        const numbers = Object.entries(entry).flatMap(([name, value]) =>
          typeof value === "number" ? [name] : [],
        );
        expect(numbers.filter((name) => name !== "others")).toHaveLength(1);
      }
    }
  });
});
