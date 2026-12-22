/**
 * When the land around the city is asked for, and when it goes.
 *
 * Why these tests matter: it is a download for a view nobody asked for yet,
 * so it must not start in AR, with data saver on, or before the city; and it
 * is stitched to one ground, so beside any other it is a torn landscape.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { HeightfieldData } from "osm-h3";

import {
  createFarLandCycle,
  savesData,
  type DrawnGround,
} from "./far-land-cycle.js";
import type { FarLandMesh } from "./worker/far-land-mesh.js";

const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

function groundAt(x: number): DrawnGround {
  const field: HeightfieldData = {
    heights: new Float32Array(0),
    side: 0,
    extentM: 5568,
    centreEnu: { x, y: 0 },
    datum: 10,
    hasData: true,
    total: 0,
    reliefM: 0,
    nearReliefM: 0,
    missing: 0,
  };
  return { frameOrigin: { lat: 1, lng: 2 }, field };
}

function landAt(x: number): FarLandMesh {
  return {
    positions: new Float32Array(),
    normals: new Float32Array(),
    indices: new Uint32Array(),
    landIndices: 0,
    centreEnu: { x, y: 0 },
    datum: 10,
    extentM: 19968,
  };
}

function cycle(answer: () => Promise<FarLandMesh | undefined>) {
  const drawn: (FarLandMesh | undefined)[] = [];
  const warned: string[] = [];
  const signals: AbortSignal[] = [];
  let calls = 0;
  const it = createFarLandCycle({
    worker: {
      call: (_kind, _payload, { signal }) => {
        calls += 1;
        signals.push(signal);
        return answer();
      },
    },
    apply: (land) => drawn.push(land),
    warn: (message) => warned.push(message),
  });
  return { ...it, drawn, warned, signals, calls: () => calls };
}

describe("createFarLandCycle", () => {
  // WHY: waiting for the ring and the forests too, the land came up to a
  // minute after the first houses, which stood on a plate until then.
  it("is told in main.ts at the city's first part, not after the whole load", () => {
    const main = readFileSync(
      fileURLToPath(new URL("./main.ts", import.meta.url)),
      "utf8",
    );
    const firstPart = /if \(!centreDrawnNoted\) \{[^}]*\}/.exec(main)?.[0];
    expect(firstPart).toContain("farLand?.cityStands()");
  });

  // WHY: the city is what the user came for; the land must not take its
  // place in the queue for the network.
  it("asks only once the city stands", async () => {
    const land = landAt(0);
    const far = cycle(() => Promise.resolve(land));
    far.groundChanged(groundAt(0));
    expect(far.calls()).toBe(0);
    far.cityStands();
    await settle();
    expect(far.calls()).toBe(1);
    expect(far.drawn).toEqual([land]);
  });

  // WHY: AR's camera ends at 1 km; the download would be for nothing.
  it("asks for nothing in AR, and takes the land away", async () => {
    const far = cycle(() => Promise.resolve(landAt(0)));
    far.cityStands();
    far.groundChanged(groundAt(0));
    await settle();
    far.setAr(true);
    far.groundChanged(groundAt(0));
    await settle();
    expect(far.calls()).toBe(1);
    expect(far.drawn.at(-1)).toBeUndefined();
    far.setAr(false);
    await settle();
    expect(far.drawn.at(-1)).toBeDefined();
  });

  // WHY: a session that starts while the answer is on its way must not find
  // the land drawn behind it, nor pay for the rest of its download.
  it("stops the request in flight, and drops its answer", async () => {
    let answer: (land: FarLandMesh) => void = () => undefined;
    const far = cycle(() => new Promise((resolve) => (answer = resolve)));
    far.cityStands();
    far.groundChanged(groundAt(0));
    await settle();
    expect(far.signals[0]?.aborted).toBe(false);
    far.setAr(true);
    expect(far.signals[0]?.aborted).toBe(true);
    answer(landAt(0));
    await settle();
    expect(far.drawn).toEqual([]);
  });

  // WHY: a step during the download queues the next request, and the one AR
  // stops would hand over to it: a download in AR after all.
  it("does not start a waiting request in AR", async () => {
    const answers: ((land: FarLandMesh) => void)[] = [];
    const far = cycle(() => new Promise((resolve) => answers.push(resolve)));
    far.cityStands();
    far.groundChanged(groundAt(0));
    far.groundChanged(groundAt(48));
    far.setAr(true);
    answers[0]?.(landAt(0));
    await settle();
    expect(far.calls()).toBe(1);
  });

  // WHY: a session opened and left again quickly must not cost the land: the
  // request it stopped may still be ending when the next one is asked for.
  it("asks again when AR ends before the stopped request has", async () => {
    const answers: ((land: FarLandMesh) => void)[] = [];
    const far = cycle(() => new Promise((resolve) => answers.push(resolve)));
    far.cityStands();
    far.groundChanged(groundAt(0));
    far.setAr(true);
    far.setAr(false);
    answers[0]?.(landAt(0));
    await settle();
    expect(far.drawn).toEqual([]);
    answers[1]?.(landAt(0));
    await settle();
    expect(far.drawn).toHaveLength(1);
    expect(far.warned).toEqual([]);
  });

  // WHY: a missing tile is the ordinary failure, and it must show today's
  // view without a word to the user.
  it("draws nothing for a missing tile or a failed call", async () => {
    const missing = cycle(() => Promise.resolve(undefined));
    missing.cityStands();
    missing.groundChanged(groundAt(0));
    await settle();
    expect(missing.drawn).toEqual([]);
    const failed = cycle(() => Promise.reject(new Error("worker gone")));
    failed.cityStands();
    failed.groundChanged(groundAt(0));
    await settle();
    expect(failed.drawn).toEqual([]);
    expect(failed.warned).toHaveLength(1);
  });

  // WHY: after a step the old land's inner edge lies beside the new ground,
  // so it goes at once; better heights for the same ground leave it standing
  // until the new land is there, or the horizon would blink.
  it("goes with its ground, and stays for better heights", async () => {
    let x = 0;
    const far = cycle(() => Promise.resolve(landAt(x)));
    far.cityStands();
    far.groundChanged(groundAt(0));
    await settle();
    far.groundChanged(groundAt(0));
    expect(far.drawn).toHaveLength(1);
    await settle();
    x = 48;
    far.groundChanged(groundAt(48));
    expect(far.drawn.at(-1)).toBeUndefined();
    await settle();
    expect(far.drawn.at(-1)?.centreEnu.x).toBe(48);
  });

  // WHY: the worker may hold a newer ground than the page draws; land cut
  // for that one would leave a gap beside this one.
  it("refuses land cut for another ground", async () => {
    const far = cycle(() => Promise.resolve(landAt(48)));
    far.cityStands();
    far.groundChanged(groundAt(0));
    await settle();
    expect(far.drawn).toEqual([]);
  });
});

// WHY: a browser without the interface must count as not saving, and the
// flag alone decides, or the switch would do nothing on a desktop.
describe("savesData", () => {
  it.each([
    [{}, false],
    [{ connection: {} }, false],
    [{ connection: { saveData: false } }, false],
    [{ connection: { saveData: true } }, true],
  ])("reads %j as %s", (navigator, saves) => {
    expect(savesData(navigator)).toBe(saves);
  });
});
