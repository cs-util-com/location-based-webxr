// @vitest-environment jsdom
/**
 * Why these tests matter: the person has one button. One that stays dead, a
 * failure without words, or items standing on a table or in the air end the
 * try before a gesture was made.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TEXT, floorIn, startArGestures, yawOf } from "./ar-gestures";
import { createGestureStage } from "./gesture-stage";
import { itemSelected } from "./gesture-items";

let onFrame: ((time: number, frame?: unknown) => void) | null = null;
let canDraw = true;

vi.mock("./gesture-stage");
vi.mock("three", async (original) => ({
  ...(await original<object>()),
  WebGLRenderer: class {
    domElement = document.createElement("canvas");
    xr = {
      enabled: false,
      setReferenceSpaceType: vi.fn(),
      setSession: () => Promise.resolve(),
      getReferenceSpace: () => ({}),
    };
    constructor() {
      if (!canDraw) throw new Error("no WebGL");
    }
    setAnimationLoop = (loop: typeof onFrame) => (onFrame = loop);
    setPixelRatio = vi.fn();
    setSize = vi.fn();
    render = vi.fn();
    dispose = vi.fn();
  },
}));

const PAGE = readFileSync(
  resolve(
    dirname(fileURLToPath(import.meta.url)),
    "../../..",
    "ar-gestures.html",
  ),
  "utf8",
);
const byId = (id: string) => document.getElementById(id) as HTMLButtonElement;
const shows = (id: string, text: string): Promise<void> =>
  vi.waitFor(() => expect(byId(id).textContent).toBe(text));

const stage = {
  scene: new THREE.Scene(),
  place: vi.fn(),
  frame: vi.fn(),
  letGo: vi.fn(),
  spots: vi.fn(),
  dispose: vi.fn(),
};
const isSessionSupported = vi.fn();
const requestSession = vi.fn();
let endSession: () => void;

/** A surface at `y` with its normal at `tilt` radians from straight up. */
const surface = (y: number, tilt = 0) =>
  ({
    transform: {
      position: { x: 0, y, z: -1 },
      matrix: new THREE.Matrix4().makeRotationX(tilt).toArray(),
    },
  }) as unknown as XRPose;

/** A frame of a phone held at 0, turned a quarter to the left. */
const frameWith = (...hits: XRPose[]) => ({
  getViewerPose: () => ({
    views: [
      {
        transform: {
          position: { x: 3, y: 0, z: 4 },
          matrix: new THREE.Matrix4().makeRotationY(Math.PI / 2).toArray(),
        },
        projectionMatrix: new THREE.Matrix4().toArray(),
      },
    ],
  }),
  getHitTestResults: () => hits.map((pose) => ({ getPose: () => pose })),
});

beforeEach(() => {
  document.body.innerHTML = (/<body>([\s\S]*)<script type="module">/.exec(
    PAGE,
  ) ?? ["", ""])[1]!;
  onFrame = null;
  canDraw = true;
  vi.mocked(createGestureStage).mockReturnValue(stage);
  isSessionSupported.mockResolvedValue(true);
  requestSession.mockResolvedValue({
    addEventListener: (_: "end", listener: () => void) =>
      (endSession = listener),
    end: () => Promise.resolve(),
    requestReferenceSpace: () => Promise.resolve({}),
    requestHitTestSource: () => Promise.resolve({ cancel: vi.fn() }),
  });
  vi.stubGlobal("navigator", { xr: { isSessionSupported, requestSession } });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const inAr = async (): Promise<void> => {
  startArGestures(document, "");
  byId("start").click();
  await shows("hint", TEXT.floor);
};

describe("the start button", () => {
  it("shows that AR is starting, then the floor search", async () => {
    startArGestures(document, "");
    byId("start").click();
    expect(byId("start").textContent).toBe(TEXT.starting);
    expect(byId("start").disabled).toBe(true);
    await shows("hint", TEXT.floor);
    expect(byId("ar-overlay").hidden).toBe(false);
    expect(byId("selected").hidden).toBe(true);
  });

  it.each([
    [
      "without AR",
      (): unknown => isSessionSupported.mockResolvedValue(false),
      "noAr",
    ],
    [
      "when the question fails",
      (): unknown => isSessionSupported.mockRejectedValue(new Error("no")),
      "noAr",
    ],
    [
      "when AR is refused",
      (): unknown => requestSession.mockRejectedValue(new Error("no")),
      "arFailed",
    ],
    ["when nothing can be drawn", (): unknown => (canDraw = false), "arFailed"],
  ] as const)(
    "says why it failed %s, and is ready again",
    async (_, set, text) => {
      set();
      startArGestures(document, "");
      byId("start").click();
      await shows("status", TEXT[text]);
      expect(byId("status").dataset["state"]).toBe("error");
      expect(byId("start").disabled).toBe(false);
      expect(byId("start").textContent).toBe(TEXT.start);
      expect(byId("ar-overlay").hidden).toBe(true);
    },
  );

  it("says which value of the address it left at the default", () => {
    startArGestures(document, "?pan=fly");
    expect(byId("ignored").textContent).toContain("pan=fly");
  });
});

describe("in AR", () => {
  it("places the scene once, on the floor under the phone and along its view", async () => {
    await inAr();
    onFrame!(0, frameWith());
    expect(stage.place).not.toHaveBeenCalled();
    onFrame!(1, frameWith(surface(-1.4)));
    onFrame!(2, frameWith(surface(-1.2)));
    expect(stage.place).toHaveBeenCalledTimes(1);
    const [at, yaw] = stage.place.mock.calls[0] as [THREE.Vector3, number];
    expect(at.toArray()).toEqual([3, -1.4, 4]);
    expect(yaw).toBeCloseTo(Math.PI / 2);
    expect(byId("hint").textContent).toBe(TEXT.tap);
  });

  it("says what to do when no floor comes, also while AR has lost its place", async () => {
    await inAr();
    // Held low: the floor is seen, too close to tell it from a table.
    onFrame!(1000, frameWith(surface(-0.7)));
    onFrame!(5900, frameWith(surface(-0.7)));
    expect(byId("hint").textContent).toBe(TEXT.floor);
    onFrame!(6100, { getViewerPose: () => null });
    expect(byId("hint").textContent).toBe(TEXT.noFloor);
    onFrame!(6200, frameWith(surface(-1.3)));
    expect(byId("hint").textContent).toBe(TEXT.tap);
    onFrame!(60_000, frameWith());
    expect(byId("hint").textContent).toBe(TEXT.tap);
  });

  it("shows the selected item's name with Done, and lets go by it", async () => {
    await inAr();
    const { store } = vi.mocked(createGestureStage).mock.calls[0]![0];
    store.dispatch(itemSelected("pin"));
    expect(byId("hint").textContent).toBe("");
    expect(byId("selected").hidden).toBe(false);
    expect(byId("name").textContent).toBe("Pin");
    byId("done").click();
    expect(stage.letGo).toHaveBeenCalledTimes(1);
  });

  it("comes back to the start page when the person leaves AR", async () => {
    await inAr();
    endSession();
    await shows("start", TEXT.start);
    expect(byId("ar-overlay").hidden).toBe(true);
    expect(byId("status").textContent).toBe("");
    expect(stage.dispose).toHaveBeenCalledTimes(1);
    expect(onFrame).toBeNull();
  });
});

describe("floorIn", () => {
  it("takes the first surface that faces up well below the phone", () => {
    expect(floorIn([undefined, surface(-1.4), surface(-1.5)], 0)).toBe(-1.4);
  });

  it("takes no table and no wall", () => {
    expect(floorIn([surface(-1.4, Math.PI / 2)], 0)).toBeNull();
    // A phone at 1.40 m over a table at 0.74 m.
    expect(floorIn([surface(-0.66)], 0)).toBeNull();
  });

  it("takes the floor under somebody who sits", () => {
    expect(floorIn([surface(-1)], 0)).toBe(-1);
  });
});

describe("yawOf", () => {
  // Degrees the items stand off the way the person looks; the phone looks
  // `down` degrees under level and is turned `roll` degrees about its view.
  const off = (down: number, roll = 0): number => {
    const rad = Math.PI / 180;
    const turned = new THREE.Euler(-down * rad, 50 * rad, roll * rad, "YXZ");
    const yaw = yawOf(new THREE.Matrix4().makeRotationFromEuler(turned));
    return Math.abs(yaw / rad - 50);
  };

  it("keeps ahead ahead from a level phone to 20 degrees past straight down", () => {
    for (let down = 0; down <= 110; down += 1) {
      expect(off(down), `${down} degrees down`).toBeLessThan(0.01);
    }
  });

  it("stays within 10 degrees for a phone turned 10 degrees in the hand", () => {
    for (let down = 0; down <= 90; down += 1) {
      expect(off(down, 10), `${down} degrees down`).toBeLessThan(10.01);
    }
    // Most people look at the floor in front of them.
    for (let down = 0; down <= 45; down += 1) {
      expect(off(down, 10), `${down} degrees down`).toBeLessThan(6);
    }
  });
});

describe("the desk view", () => {
  it("shows the scene at once, without the start page", () => {
    startArGestures(document, "?view=desk");
    expect(byId("intro").hidden).toBe(true);
    expect(byId("ar-overlay").hidden).toBe(false);
    expect(byId("hint").textContent).toBe(TEXT.tap);
    expect(stage.place).toHaveBeenCalledTimes(1);
  });

  it("says so when the browser cannot draw it", () => {
    canDraw = false;
    startArGestures(document, "?view=desk");
    expect(byId("intro").hidden).toBe(false);
    expect(byId("start").hidden).toBe(true);
    expect(byId("status").textContent).toBe(TEXT.deskFailed);
  });
});
