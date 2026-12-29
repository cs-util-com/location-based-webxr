/**
 * Why these tests matter: a person speaks the lines of a small figure and
 * leads it in the same take. What they saw it do has to be what plays, and
 * nothing that the room or the leading does may cost them the voice.
 */
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { wayThrough, type HandWay } from "../test-support/puppet-hands";
import { openLast, theaterBed } from "../test-support/theater-bed";
import { theaterPhone, type TheaterPhone } from "../test-support/theater-phone";
import { keptTakes, type ActorBase } from "../theater-document";
import { DEFAULT_SETTINGS } from "./lead-settings";
import { boxesOf } from "./made-room";
import { dockView, takingView } from "./page-view";
import { createRoomMesh, type Point } from "./room-mesh";
import {
  createTheaterDirector,
  type TheaterDirector,
} from "./theater-director";
import type { FlowState } from "./theater-session-slice";

const SEAT_M = 0.45;
const ROOM = createRoomMesh(
  boxesOf([
    { from: [-2, -0.1, -2], to: [2, 0, 2] },
    { from: [0.25, 0, -0.6], to: [0.7, SEAT_M, -0.15] },
  ]),
);
const [FREE, BEFORE, OVER] = [
  [0, 0.8],
  [0.47, 0.1],
  [0.47, -0.37],
] as const;
const at = ([x, z]: readonly [number, number], y: number): Point => [x, y, z];
/** The count, then a walk to the chair, a duck and a jump onto it. */
const LEAP = wayThrough([
  [3, at(FREE, 0.2)],
  [4.5, at(BEFORE, 0.1)],
  [5, at(BEFORE, -0.12)],
  [5.3, at(BEFORE, -0.12)],
  [5.7, at(OVER, SEAT_M + 0.25)],
  [7, at(OVER, SEAT_M + 0.1)],
]);
/** From there back to the floor. */
const DOWN = wayThrough([
  [3, at(OVER, SEAT_M + 0.1)],
  [5, at(FREE, 0.2)],
]);

let bed: ReturnType<typeof theaterBed>;
let phone: TheaterPhone;
let director: TheaterDirector;
const s = () => director.getState();
const state = () => s().theater.session.state;
const kept = () => keptTakes(s().theater.document.scene);
const until = (wanted: FlowState) =>
  vi.waitFor(() => expect(state()).toBe(wanted), { interval: 5 });
const squirrel = () => phone.figureOf("builtin:squirrel");
const seen = () => squirrel().update.mock.lastCall![0];

async function openPage(search = ""): Promise<void> {
  phone = theaterPhone(bed.page());
  director = createTheaterDirector(phone.device, search);
  await director.open();
}
async function enter(): Promise<void> {
  await director.start({} as HTMLElement);
  phone.run(0.1);
  director.act("place");
}
/** The mesh is there for the page from `fromS` after the next count begins. */
let meshFrom = 0;
let countedAt = 0;
function hold(way: HandWay): void {
  countedAt = phone.x;
  phone.poseAt = (timeS): Pose => {
    const [x, y, z] = way(timeS - countedAt).at;
    return {
      position: [x, y, z + DEFAULT_SETTINGS.aheadM],
      rotation: [0, 0, 0, 1],
    };
  };
}
interface Drawn {
  readonly t: number;
  readonly feet: Point;
}
/** Counts and records `seconds` with a voice; gives where the figure was seen
 *  in each frame of the take. */
async function record(way: HandWay, seconds: number): Promise<Drawn[]> {
  director.act("record");
  await until("countdown");
  hold(way);
  phone.run(3);
  if (state() === "countdown") phone.run(0.1);
  expect(state()).toBe("recording");
  const beganS = phone.x;
  const drawn: Drawn[] = [{ t: 0, feet: seen().feet }];
  for (let i = 0; i < 10 * seconds; i++) {
    phone.run(0.1);
    drawn.push({ t: phone.x - beganS, feet: seen().feet });
    if (i % 10 === 9) phone.speak(i);
  }
  return drawn;
}
function end(): void {
  director.take.press();
  phone.run(0.6);
  expect(state()).toBe("reviewing");
}
async function keep(): Promise<void> {
  director.act("keep");
  await until("kept");
}
/** How far the figure is at most from where it was led, played from the
 *  scene's second `startS` on, metres. */
async function farFrom(
  drawn: readonly Drawn[],
  startS: number,
  fromS = 0,
): Promise<number> {
  await vi.waitFor(() => {
    const { draft } = s().theater.document;
    for (const { takeId } of [...kept(), ...(draft ? [draft] : [])]) {
      expect(s().page.takes[takeId]).toBe("ready");
    }
  });
  let far = 0;
  for (const { t, feet } of drawn) {
    if (t < fromS) continue;
    director.seek(startS + t);
    phone.run(0.1);
    const is = seen().feet;
    far = Math.max(far, Math.hypot(...feet.map((v, i) => v - is[i]!)));
  }
  return far;
}
const logOf = (kind: string): Record<string, unknown>[] =>
  (
    JSON.parse(director.logText()) as {
      pages: { entries: Record<string, unknown>[] }[];
    }
  ).pages
    .flatMap(({ entries }) => entries)
    .filter((entry) => entry["kind"] === kind);
async function voiceChunks(): Promise<number> {
  const { takeId } = s().theater.document.draft!;
  let chunks = -1;
  await vi.waitFor(async () => {
    const [sceneId] = (await bed.disk.list("")).folders;
    const { files } = await bed.disk.list(`${sceneId}/${takeId}`);
    expect(files).toContain("take.json");
    chunks = files.filter((name) => name.startsWith("voice-")).length;
  });
  return chunks;
}

beforeEach(async () => {
  bed = theaterBed();
  await openPage();
  meshFrom = 0;
  phone.stage.room.mockImplementation(() =>
    phone.x - countedAt >= meshFrom ? { room: ROOM, builtS: 0 } : null,
  );
});
afterEach(() => {
  phone.leaveAr();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a figure that is led while its lines are spoken", () => {
  it("is seen where it is led, in the count and in the take, and played there", async () => {
    await enter();
    director.pick("squirrel");
    const drawn = await record(LEAP, 5);
    // From the floor onto the chair, by way of a duck.
    expect(drawn[0]!.feet[1]).toBeCloseTo(0, 6);
    expect(drawn.at(-1)!.feet[1]).toBeCloseTo(SEAT_M, 6);
    const squashes = squirrel().update.mock.calls.map(
      ([placed]) => placed.led?.squash ?? 0,
    );
    expect(Math.max(...squashes)).toBeGreaterThan(0.5);
    end();
    expect(s().theater.document.draft).toMatchObject({ isLed: true });
    expect(await farFrom(drawn, 0)).toBeLessThan(0.001);
    await keep();
    expect(await farFrom(drawn, 0)).toBeLessThan(0.001);
  });

  it("begins anew with a second take, and that one goes on from it", async () => {
    // Why this test matters: a walk that is still at the end of the last take
    // would fly through the room, and by a joint for a carried figure the
    // second one would begin beside the first.
    await enter();
    director.pick("squirrel");
    await record(LEAP, 5);
    end();
    director.act("retake");
    const second = await record(LEAP, 5);
    end();
    expect(await farFrom(second, 0)).toBeLessThan(0.001);
    await keep();
    const [first] = kept();
    director.act("next");
    director.select(first!.takeId);
    director.seek(first!.lengthS);
    director.act("continue");
    const more = await record(DOWN, 3);
    expect(more[0]!.feet[1]).toBeCloseTo(SEAT_M, 6);
    end();
    const { draft } = s().theater.document;
    expect(draft).toMatchObject({ isLed: true, continuesId: first!.takeId });
    // It was begun on the same spot of the chair: nothing is moved. In its
    // first 0.3 s it comes out of the take before.
    expect(await farFrom(more, draft!.startS, 0.3)).toBeLessThan(0.001);
    expect(await farFrom(more, draft!.startS)).toBeLessThan(0.01);
    expect(more.at(-1)!.feet[1]).toBeCloseTo(0, 6);
  });

  it("is seen in the room where it is, also when it plays elsewhere", async () => {
    // Why this test matters: the person looks at the chair in their room. A
    // figure that is drawn where the play will put it cannot be led there.
    phone.page.die();
    const page = bed.page();
    const scene = await openLast(page);
    const base: ActorBase = {
      ...{ atS: 0, shift: [0, 0, -3], turn: 0, size: 1, nod: 0, roll: 0 },
      ...{ lookAt: null, takeId: "another", around: [0, 0, 0] },
    };
    const actors = scene.scene.actors.map((actor) =>
      actor.actorId === "squirrel" ? { ...actor, base } : actor,
    );
    await scene.saveScene({ ...scene.scene, actors });
    page.die();
    await openPage();
    await enter();
    director.pick("squirrel");
    const drawn = await record(LEAP, 2);
    expect(drawn[0]!.feet[2]).toBeCloseTo(0.8, 2);
    end();
    const there = drawn.map(({ t, feet: [x, y, z] }): Drawn => {
      return { t, feet: [x, y, z - 3] };
    });
    expect(await farFrom(there, 0)).toBeLessThan(0.001);
  });

  it("says in the count how it is led, and nothing more in the take", async () => {
    await enter();
    director.pick("squirrel");
    director.act("record");
    await until("countdown");
    hold(LEAP);
    const words = () => takingView(s(), director.take.leftS(), 0).count?.words;
    expect(words()).toMatch(/press down to duck, swing up to jump\.$/);
    phone.run(3);
    expect(words()).toBeUndefined();
  });
});

describe("the depth of the room", () => {
  const isRead = () => phone.stage.readRoom.mock.lastCall![0];

  it("is asked for as AR starts, and read only for whoever leads", async () => {
    // Why this test matters: depth and mesh warm the phone. Those who only
    // watch, or act a person, must not pay for it.
    await enter();
    expect(phone.device.openAr.mock.lastCall![2]).toBe(true);
    phone.run(0.1);
    expect(isRead()).toBe(false);
    director.pick("king");
    phone.run(0.1);
    expect(isRead()).toBe(false);
    director.toggle();
    director.pick("squirrel");
    phone.run(0.1);
    // Before the count, so that the chair is known by then.
    expect(state()).toBe("ready");
    expect(isRead()).toBe(true);
    await record(LEAP, 1);
    expect(isRead()).toBe(true);
    end();
    phone.run(0.1);
    expect(isRead()).toBe(false);
    director.act("retake");
    phone.run(0.1);
    expect(isRead()).toBe(true);
  });

  it("may be refused: it stands on what is seen below the hand", async () => {
    phone.stage.room.mockReturnValue(null);
    phone.stage.surfaceBelow.mockImplementation((point) => {
      if (point === null) return null;
      const [x, , z] = point;
      return x > 0.25 && z < -0.15 ? SEAT_M : 0;
    });
    await enter();
    director.pick("squirrel");
    const drawn = await record(LEAP, 5);
    expect(drawn.at(-1)!.feet[1]).toBeCloseTo(SEAT_M, 6);
    // Asked on in the take, right over the hand.
    const [x, , z] = phone.stage.surfaceBelow.mock.lastCall![0]!;
    expect(x).toBeCloseTo(OVER[0]);
    expect(z).toBeCloseTo(OVER[1]);
    end();
    phone.run(0.1);
    expect(phone.stage.surfaceBelow).toHaveBeenLastCalledWith(null);
    expect(await farFrom(drawn, 0)).toBeLessThan(0.001);
    expect(logOf("take led")).toMatchObject([
      { standsOn: "hit", surfaceFrom: "hit", meshAgeAtEndS: null },
    ]);
  });

  it("may be all there is not: it stands on the floor, and that is said", async () => {
    phone.stage.room.mockReturnValue(null);
    phone.stage.surfaceBelow.mockReturnValue(null);
    await enter();
    director.pick("squirrel");
    const drawn = await record(LEAP, 2);
    expect(drawn[0]!.feet[1]).toBe(0);
    end();
    expect(dockView(s(), 0).text).toMatch(/No surface was seen below/);
    expect(logOf("surface")).toMatchObject([{ isFound: false }]);
  });

  it("may come only during the take, which does not wait", async () => {
    phone.stage.surfaceBelow.mockReturnValue(null);
    meshFrom = 4;
    await enter();
    director.pick("squirrel");
    const drawn = await record(LEAP, 5);
    expect(drawn.at(-1)!.feet[1]).toBeCloseTo(SEAT_M, 6);
    end();
    expect(await farFrom(drawn, 0)).toBeLessThan(0.001);
    const [entry] = logOf("take led");
    expect(entry).toMatchObject({
      ...{ standsOn: "floor", surfaceFrom: "mesh", meshAgeAtStartS: null },
    });
    expect(entry!["surfaceS"]).toBeCloseTo(4, 0);
  });
});

describe("a phone that finds its place anew in a led take", () => {
  it("goes on when it says by how much it was off", async () => {
    await enter();
    director.pick("squirrel");
    const drawn = await record(LEAP, 2);
    phone.loseSpace(true);
    phone.run(1);
    phone.speak(1);
    expect(state()).toBe("recording");
    end();
    expect(await farFrom(drawn, 0)).toBeLessThan(0.001);
  });

  it("ends with all of the voice and the way when it does not", async () => {
    await enter();
    director.pick("squirrel");
    const drawn = await record(LEAP, 3);
    phone.loseSpace(false);
    expect(state()).toBe("recovering");
    expect(await voiceChunks()).toBeGreaterThanOrEqual(3);
    expect(s().theater.document.draft).toMatchObject({ isLed: true });
    expect(await farFrom(drawn, 0)).toBeLessThan(0.001);
  });
});

describe("a room that breaks", () => {
  it.each([
    ["in the first frame of the count", 0, undefined],
    ["in the take", 4.5, true],
  ])("%s leaves the voice whole", async (_, fromS, isLed) => {
    // Why this test matters: the lines are spoken once.
    phone.stage.room.mockImplementation(() => {
      if (phone.x - countedAt < fromS) return { room: ROOM, builtS: 0 };
      throw new Error("no mesh");
    });
    await enter();
    director.pick("squirrel");
    await record(LEAP, 4);
    end();
    expect(await voiceChunks()).toBeGreaterThanOrEqual(4);
    expect(s().theater.document.draft!.isLed).toBe(isLed);
    expect(logOf("error")).toMatchObject([{ where: "lead a figure" }]);
    await keep();
    expect(kept()).toHaveLength(1);
  });
});
