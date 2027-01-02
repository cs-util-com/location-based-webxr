import { PROGRESSIVE_RADII, SCORE_DISK_MAX_RADIUS } from "osm-h3";
import { describe, expect, it } from "vitest";

import type { DemoSnapshot } from "../demo-pipeline.js";
import type { CityUpdate, UpdateScene, UpdateStep } from "./protocol.js";
import { buildsWithThisPass, publishPass } from "./update-pass.js";

/**
 * What one pass sends, and when.
 *
 * WHY THESE TESTS MATTER. The areas are scored in a fraction of a second and
 * the houses of a cell take several. In one reply the user waits for the
 * houses to see the areas, and every value in it is right: only the order
 * says that something is wrong.
 */

const snapshot = { category: "walkable" } as unknown as DemoSnapshot;
const scene: UpdateScene = {
  city: { cells: ["own"], owed: 1 },
  slabs: { regions: [], frameOrigin: { lat: 0, lng: 0 } },
  underground: [],
};
const houses = { cells: ["own"], owed: 0 };

/** Runs a pass and lists what happened, in order. */
async function play(options: {
  readonly groundIsDue: boolean;
  readonly buildsNow: boolean;
  readonly ground?: () => Promise<void>;
  /** Better heights come while the houses are built. */
  readonly groundMoves?: boolean;
  /** What the build has ready before its end. */
  readonly housesAhead?: CityUpdate;
}) {
  const ground = { version: 1 };
  const events: string[] = [];
  const steps: UpdateStep[] = [];
  const run = publishPass({
    ...options,
    snapshot,
    send(step) {
      steps.push(step);
      events.push(`send ${Object.keys(step).join("+")}`);
    },
    async groundStands() {
      await options.ground?.();
      events.push("ground");
    },
    look() {
      events.push("look");
      return scene.city;
    },
    areas() {
      events.push("areas");
      const { slabs, underground } = scene;
      return { slabs, underground };
    },
    ground,
    build(send) {
      events.push("houses");
      if (options.housesAhead !== undefined) send(options.housesAhead);
      if (options.groundMoves === true) ground.version += 1;
      return Promise.resolve(houses);
    },
  });
  const reply = await run.catch((error: unknown) => error);
  return { events, steps, reply };
}

describe("publishPass", () => {
  it("sends the areas before it starts on the houses", async () => {
    const { events, steps, reply } = await play({
      groundIsDue: false,
      buildsNow: true,
    });
    expect(events).toEqual([
      "ground",
      "look",
      "areas",
      "send snapshot+scene",
      "houses",
    ]);
    expect(steps).toEqual([{ snapshot, scene }]);
    // The areas' buffers have moved to the page: a second copy would be empty.
    expect(reply).toEqual({ city: houses });
  });

  it("shows the flat map before the heights of the place are there", async () => {
    // WHY: the flat map stands on nothing, and a height download takes up to a
    // second. The 3D areas do wait, or they would hang over the new ground.
    const { events, steps } = await play({
      groundIsDue: true,
      buildsNow: true,
    });
    expect(events).toEqual([
      "send snapshot",
      "ground",
      "look",
      "areas",
      "send scene",
      "houses",
    ]);
    expect(steps).toEqual([{ snapshot }, { scene }]);
  });

  it("sends the houses on while their cell is still built", async () => {
    // WHY: the streets take as long again as the houses. The step brings no
    // areas: those are on screen, and their buffers have moved to the page.
    const housesAhead = { cells: ["own"], owed: 1 };
    const { events, steps } = await play({
      groundIsDue: false,
      buildsNow: true,
      housesAhead,
    });
    expect(events.slice(-2)).toEqual(["houses", "send scene"]);
    expect(steps.at(-1)).toEqual({ scene: { city: housesAhead } });
  });

  it("puts the areas on better heights that came while it built", async () => {
    // WHY: a pass in flight keeps the page from asking for a new one, and the
    // cells are built again for other heights, the areas only with a pass.
    // They would hang over the new ground, or lie under it, until the next tap.
    const { events, reply } = await play({
      groundIsDue: false,
      buildsNow: true,
      groundMoves: true,
    });
    expect(events.slice(-2)).toEqual(["houses", "areas"]);
    const { slabs, underground } = scene;
    expect(reply).toEqual({ city: houses, slabs, underground });
  });

  it("answers in one piece when it builds nothing", async () => {
    // WHY: a step costs the page a draw. Four of the five passes of a tap
    // have nothing to wait for.
    const { events, reply } = await play({
      groundIsDue: false,
      buildsNow: false,
    });
    expect(events).toEqual(["ground", "look", "areas"]);
    expect(reply).toEqual(scene);
  });

  it("shows the flat map first also when it builds nothing", async () => {
    // WHY: which pass builds the houses has no say in how long the heights
    // take, and the flat map does not need them.
    const { events, steps, reply } = await play({
      groundIsDue: true,
      buildsNow: false,
    });
    expect(events).toEqual(["send snapshot", "ground", "look", "areas"]);
    expect(steps).toEqual([{ snapshot }]);
    expect(reply).toEqual(scene);
  });

  it("neither draws nor builds for a place the user has left", async () => {
    // WHY: the wait for the heights is where a tap most often overtakes a
    // pass; going on would hold the worker for seconds.
    const left = new Error("superseded");
    const { events, reply } = await play({
      groundIsDue: true,
      buildsNow: true,
      ground: () => Promise.reject(left),
    });
    expect(events).toEqual(["send snapshot"]);
    expect(reply).toBe(left);
  });
});

describe("buildsWithThisPass", () => {
  const passes = (isHeld: (cell: string) => boolean) =>
    PROGRESSIVE_RADII.filter((radius) =>
      buildsWithThisPass(radius, ["own", "next"], isHeld),
    );

  it("leaves the houses to the last pass when every cell is held", () => {
    // WHY: built with the first one, the areas farther out wait for them.
    expect(passes(() => true)).toEqual([SCORE_DISK_MAX_RADIUS]);
  });

  it("does not let the houses wait for the download of the next cell", () => {
    // WHY: near a border that download can take a minute, and the city the
    // user stands in is there. Every pass may build then; one that finds
    // nothing due builds nothing.
    expect(passes((cell) => cell === "own")).toEqual([...PROGRESSIVE_RADII]);
  });

  it("builds with a pass that names no radius", () => {
    // WHY: such a caller asks once, and no wider pass would follow.
    expect(buildsWithThisPass(undefined, ["own"], () => true)).toBe(true);
  });
});
