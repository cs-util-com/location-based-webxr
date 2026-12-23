// Tests for the made-up takes of the theater-flow prototypes and for the
// clock that plays earlier takes while a new one is recorded.
import { describe, expect, it } from "vitest";

import { BENCH, surfaceAt } from "./fake-room.js";
import {
  CHARACTERS,
  LEVEL_HZ,
  createPlayer,
  createTake,
  exportScene,
  saveTake,
  sceneLength,
  startingScene,
  takeFrame,
  takeStateAt,
  takesOn,
  talkFrame,
} from "./fake-takes.js";
import { HALF } from "./room-plan.js";

const king = createTake({ character: "king", startS: 2, lengthS: 6, place: { x: 1, z: -1, yaw: 0.5 } });
const ids = (takes) => takes.map((t) => t.id);

describe("a take as data", () => {
  it("survives being written to a file and read back", () => {
    // Why this test matters: the real page stores takes; a take that needed a
    // live object would show a flow that recovery and export cannot have.
    const read = JSON.parse(JSON.stringify(king));
    expect(takeStateAt(read, 4.3)).toEqual(takeStateAt(king, 4.3));
  });

  it("has a voice that speaks, pauses and spans the whole take", () => {
    // Why this test matters: a level that never drops shows a mouth that never
    // closes, and a curve shorter than the take ends in silence.
    expect(king.levels.length).toBe(6 * LEVEL_HZ + 1);
    expect(Math.min(...king.levels)).toBe(0);
    expect(Math.max(...king.levels)).toBeLessThanOrEqual(1);
    const frames = new Set(king.levels.map(talkFrame));
    expect([...frames].sort()).toEqual(["idle", "talk-a", "talk-b"]);
  });

  it("starts where and the way it was acted, for every character", () => {
    // Why this test matters: the promise of the play is that a figure appears
    // where the person stood; an offset puts the jester inside the king.
    for (const character of Object.keys(CHARACTERS)) {
      const place = { x: 1, z: -2, yaw: 0.7 };
      const state = takeStateAt(createTake({ character, startS: 3, lengthS: 5, place }), 3);
      for (const key of ["x", "z", "yaw"]) expect(state.place[key], character).toBeCloseTo(place[key], 1);
    }
  });

  it("walks forward along its own look and stays near its place", () => {
    // Why this test matters: a straight walk leaves the room in three seconds,
    // and one with a wrong sign moves backwards.
    const take = createTake({ character: "king", lengthS: 60, place: { x: 0, z: 0, yaw: 0 } });
    expect(takeStateAt(take, 0.2).place.z).toBeLessThan(-0.1);
    for (let t = 0; t <= 60; t += 0.5) {
      const { x, z } = takeStateAt(take, t).place;
      expect(Math.hypot(x, z)).toBeLessThan(2);
    }
  });

  it("stays on the raised place it was acted on, all the way through", () => {
    // Why this test matters: a squirrel is acted on a bench; a height lost in
    // the file or in playback drops it to the floor, and a hop that leads off
    // the bench leaves it in the air.
    const place = { x: BENCH.x, y: BENCH.y, z: BENCH.z, yaw: 1 };
    const take = JSON.parse(JSON.stringify(createTake({ character: "squirrel", lengthS: 12, place })));
    expect(take.place).toEqual(place);
    for (let t = 0; t <= 12; t += 0.25) {
      const at = takeStateAt(take, t).place;
      expect(at.y).toBe(BENCH.y);
      expect(surfaceAt(at.x, at.z), `at ${t} s`).toBe(BENCH.y);
    }
    expect(createTake({ character: "king", lengthS: 1, place: { x: 0, z: 0, yaw: 0 } }).place.y).toBe(0);
  });

  /** Everywhere a take acted at (x, z) gets to in 12 s, for looks all round. */
  const ways = (character, { x, y = 0, z }) =>
    Array.from({ length: 12 }, (_, i) => (i * Math.PI) / 6).map((yaw) => {
      const take = createTake({ character, lengthS: 12, place: { x, y, z, yaw } });
      return Array.from({ length: 121 }, (_, i) => takeStateAt(take, i / 10).place);
    });
  /** The middle, each edge and each corner of a ground, `gap` inside it. */
  const edgesOf = (ground, gap) =>
    [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((k) => ({ x: ground.x + i * (ground.w / 2 - gap), z: ground.z + k * (ground.d / 2 - gap) })));

  it("starts beside a wall and stays in the room", () => {
    // Why this test matters: a figure that walks through the wall is gone from
    // the scene, though its take was acted in full. The phone gets as near to
    // a wall as 0.3 m.
    const room = { x: 0, z: 0, w: 2 * HALF.x, d: 2 * HALF.z };
    for (const character of ["king", "squirrel"]) {
      for (const spot of [{ x: -2.7, z: 0 }, ...edgesOf(room, 0.3)]) {
        const all = ways(character, spot);
        const what = `${character} from ${spot.x}, ${spot.z}`;
        expect(Math.max(...all.map(([{ x, z }]) => Math.hypot(x - spot.x, z - spot.z))), what).toBeLessThan(0.005);
        expect(Math.max(...all.flat().map(({ x }) => Math.abs(x))), what).toBeLessThan(HALF.x - 0.25);
        expect(Math.max(...all.flat().map(({ z }) => Math.abs(z))), what).toBeLessThan(HALF.z - 0.25);
      }
    }
  });

  it("starts at the bench's edge and stays on the bench", () => {
    // Why this test matters: off the bench the figure keeps the bench's height
    // and hops through the air. A look at the bench gives spots up to 0.01 m
    // from its edge.
    for (const gap of [0.01, 0.1]) {
      for (const spot of edgesOf(BENCH, gap)) {
        const all = ways("squirrel", { ...spot, y: BENCH.y });
        const what = `from ${spot.x}, ${spot.z}`;
        expect(Math.max(...all.map(([{ x, z }]) => Math.hypot(x - spot.x, z - spot.z))), what).toBeLessThan(0.005);
        expect(all.flat().filter(({ x, y, z }) => y !== BENCH.y || surfaceAt(x, z) !== BENCH.y), what).toEqual([]);
      }
    }
  });
});

describe("what a review has to show", () => {
  it("covers every spot the figure stands on, the start included", () => {
    // Why this test matters: aimed at the start alone, a figure that walks
    // leaves the screen while its take is judged.
    for (const character of Object.keys(CHARACTERS)) {
      const take = createTake({ character, lengthS: 7, place: { x: 1, y: 0.4, z: -1, yaw: 0.8 } });
      const frame = takeFrame(take);
      expect(frame).toMatchObject({ y: 0.4, yaw: 0.8, sizeM: CHARACTERS[character].sizeM });
      for (let t = 0; t <= 7; t += 0.1) {
        const { x, z } = takeStateAt(take, t).place;
        expect(Math.hypot(x - frame.x, z - frame.z), character).toBeLessThan(frame.reachM + 0.05);
      }
    }
  });
});

describe("which takes play at a moment", () => {
  it("plays a take from its start and leaves the figure standing after it", () => {
    // Why this test matters: the jester's new take may be longer than the
    // king's; a king who vanishes in the middle of it looks like a fault to
    // the person still acting, and a review that ends on nothing looks lost.
    expect(takesOn([king], 1.99)).toEqual([]);
    for (const t of [2, 8, 8.01, 60]) expect(takesOn([king], t), `at ${t} s`).toEqual([king]);
  });

  it("holds the last pose with a closed mouth", () => {
    // Why this test matters: a level held from the middle of a word leaves
    // the figure standing with its mouth open for the rest of the scene.
    const loud = { ...king, levels: king.levels.map(() => 1) };
    expect(takeStateAt(loud, 7.9).frame).toBe("talk-b");
    const { level, frame, ...rest } = takeStateAt(loud, 20);
    expect({ level, frame }).toEqual({ level: 0, frame: "idle" });
    expect(rest.place.x).toBeCloseTo(takeStateAt(loud, 7.9999).place.x, 3);
  });

  it("never shows one character twice where two of its takes meet", () => {
    // Why this test matters: with takes back to back, both hold the shared
    // moment, and a stop there would show two kings.
    const next = createTake({ character: "king", startS: 8, lengthS: 2 });
    const jester = createTake({ character: "jester", startS: 0, lengthS: 8 });
    expect(ids(takesOn([king, next, jester], 8))).toEqual([next.id, jester.id]);
    // A gap between the two is held by the first.
    const later = createTake({ character: "king", startS: 11, lengthS: 2 });
    expect(ids(takesOn([king, later], 10))).toEqual([king.id]);
    expect(ids(takesOn([king, later], 11))).toEqual([later.id]);
    expect(ids(takesOn([king, later], 20))).toEqual([later.id]);
  });
});

describe("the player", () => {
  it("stops exactly at the scene's end and says so once", () => {
    // Why this test matters: a variant moves on at the end; a second report
    // would skip its next state.
    const player = createPlayer([king]);
    expect(sceneLength([king])).toBe(8);
    player.play(7.9);
    expect(player.tick(0.05)).toBe(false);
    expect(player.tick(0.5)).toBe(true);
    expect(player.time).toBe(8);
    expect(ids(player.on())).toEqual([king.id]);
    expect(player.tick(0.5)).toBe(false);
  });

  it("runs on past the earlier takes while a new one is recorded", () => {
    // Why this test matters: the jester may talk longer than the king; the
    // recording must not end because the king's take does.
    const player = createPlayer([king]);
    player.play(0, Infinity);
    expect(player.tick(20)).toBe(false);
    expect(player.time).toBe(20);
    expect(player.playing).toBe(true);
  });

  it("stands still while paused and goes on from there", () => {
    // Why this test matters: retaking from the play head needs the time the
    // person stopped at.
    const player = createPlayer([king]);
    player.play(3);
    player.pause();
    player.tick(1);
    expect(player.time).toBe(3);
    player.play();
    player.tick(1);
    expect(player.time).toBe(4);
  });

  it("goes to no time before the scene and plays only the takes it has now", () => {
    // Why this test matters: before 0 nobody is on stage and the room is empty;
    // and a dropped take that stayed would still act beside its retake.
    const player = createPlayer([king]);
    player.seek(-3);
    expect(player.time).toBe(0);
    const jester = createTake({ character: "jester", lengthS: 9 });
    player.setTakes([jester]);
    player.seek(5);
    expect(ids(player.on())).toEqual([jester.id]);
  });
});

describe("how a page starts", () => {
  it("starts empty, and with a cut-off take when the address asks for one", () => {
    // Why this test matters: a tab cannot be cut off by hand and come back, so
    // the recovery is only ever seen if the page can start in it.
    expect(startingScene("")).toEqual({ stage: null, takes: [], interrupted: null });
    const { stage, takes, interrupted } = startingScene("?interrupt=1");
    expect(stage).not.toBeNull();
    expect(takes.map((t) => t.character)).toEqual(["king"]);
    expect(interrupted.take.character).toBe("jester");
    expect(interrupted.take.lengthS).toBeGreaterThan(0);
  });

  it("fails once with a reason when the address asks for it, then works", async () => {
    // Why this test matters: each variant has to show a failed save and that
    // trying again helps; without a switch nobody ever sees that state.
    const failing = { search: "?fail=save", delayMs: 0 };
    await expect(saveTake(king, failing)).rejects.toThrow(/storage/);
    await expect(saveTake(king, failing)).resolves.toBe(king);
    const file = await exportScene([king], { search: "", delayMs: 0 });
    expect(file.name).toMatch(/^\d{4}-\d{2}-\d{2}-\d{4}-scene-1-take\.zip$/);
  });
});
