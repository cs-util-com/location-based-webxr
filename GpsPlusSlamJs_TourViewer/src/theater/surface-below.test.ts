/**
 * Why these tests matter: a squirrel stands on the bench or on the floor
 * beside it, and that is decided by one number that is asked for in the last
 * moment before a take. A late answer about another place, or one from an
 * earlier take, would leave it in the air for good.
 */
import { Vector3 } from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSurfaceBelow } from "./surface-below";

type Point = { x: number; y: number; z: number };
/** One question to the phone, and what it answers. */
interface Asked {
  readonly from: Point;
  readonly down: Point;
  readonly space: unknown;
  readonly cancel: ReturnType<typeof vi.fn>;
}
let asked: Asked[];
/** Holds back the answers to new questions. */
let gate: Promise<void> | null;
/** The height of the surface below a point; `null`: none is seen there. */
let ground: (from: Point) => number | null;

const space = { is: "the phone's space" };
const session = {
  async requestHitTestSource({
    space: within,
    offsetRay,
  }: {
    space: unknown;
    offsetRay: { origin: Point; direction: Point };
  }) {
    const own: Asked = {
      from: offsetRay.origin,
      down: offsetRay.direction,
      space: within,
      cancel: vi.fn(),
    };
    asked.push(own);
    await gate;
    return own;
  },
};
/** The last frame, on the phone's clock, seconds. */
let nowS: number;
const context = {
  session,
  get elapsed() {
    return nowS;
  },
  referenceSpace: space,
  frame: {
    getHitTestResults({ from }: Asked) {
      const y = ground(from);
      if (y === null) return [];
      return [{ getPose: () => ({ transform: { position: { y } } }) }];
    },
  },
} as never;

beforeEach(() => {
  nowS = 100;
  asked = [];
  gate = null;
  ground = () => 0.45;
  vi.stubGlobal(
    "XRRay",
    class {
      constructor(
        readonly origin: Point,
        readonly direction: Point,
      ) {}
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const FRAME_S = 1 / 30;
/** A few frames, with time for the phone to answer between them. */
async function frames(
  below: ReturnType<typeof createSurfaceBelow>,
  n = 3,
): Promise<void> {
  for (let i = 0; i < n; i++) {
    nowS += FRAME_S;
    below.frame(context);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

it("looks straight down from the point, in the phone's own space", async () => {
  const below = createSurfaceBelow();
  expect(below.heightAt(new Vector3(1, 1.4, -2))).toBe(null);
  await frames(below);
  expect(asked).toHaveLength(1);
  expect(asked[0]!.from).toMatchObject({ x: 1, y: 1.4, z: -2 });
  expect(asked[0]!.down).toMatchObject({ x: 0, y: -1, z: 0 });
  expect(asked[0]!.space).toBe(space);
  expect(below.heightAt(new Vector3(1, 1.4, -2))).toBe(0.45);
});

it("follows a point that moves, one question at a time", async () => {
  const below = createSurfaceBelow();
  ground = ({ x }) => (x < 2 ? 0.45 : 0);
  below.heightAt(new Vector3(1, 1.4, 0));
  await frames(below);
  // A hand that shakes is no other place.
  below.heightAt(new Vector3(1.02, 1.41, 0));
  await frames(below);
  expect(asked).toHaveLength(1);

  let open = (): void => undefined;
  gate = new Promise((resolve) => (open = resolve));
  for (const x of [1.5, 2, 2.5]) {
    below.heightAt(new Vector3(x, 1.4, 0));
    await frames(below, 1);
  }
  expect(asked).toHaveLength(2);
  // Until the answer is there the last one holds.
  expect(below.heightAt(new Vector3(2.5, 1.4, 0))).toBe(0.45);
  open();
  await frames(below);
  expect(asked.map(({ from }) => from.x)).toEqual([1, 1.5, 2.5]);
  expect(below.heightAt(new Vector3(2.5, 1.4, 0))).toBe(0);
  expect(asked.map(({ cancel }) => cancel.mock.calls.length)).toEqual([
    1, 1, 0,
  ]);
});

it("knows nothing where no surface is seen", async () => {
  const below = createSurfaceBelow();
  ground = () => null;
  below.heightAt(new Vector3(1, 1.4, 0));
  await frames(below);
  expect(below.heightAt(new Vector3(1, 1.4, 0))).toBe(null);
});

it.each([0.2, 0.35, 0.5, 0.75, 1])(
  "keeps what it saw a moment ago, for %s s, and no longer",
  async (holdS) => {
    // Why this test matters: the count can end in a frame that sees nothing,
    // for the phone looks anew in every one. The squirrel would stand on the
    // floor for good beside the bench that was there a moment before.
    const HERE = new Vector3(1, 1.4, 0);
    const below = createSurfaceBelow(holdS);
    below.heightAt(HERE);
    await frames(below);
    ground = () => null;
    await frames(below, 1);
    expect(below.heightAt(HERE)).toBe(0.45);
    await frames(below, 4);
    expect(below.heightAt(HERE)).toBe(0.45);
    // Seen again it is what is seen now, and holds as long anew.
    ground = () => 0.4;
    await frames(below, 1);
    ground = () => null;
    await frames(below, 5);
    expect(below.heightAt(HERE)).toBe(0.4);
    await frames(below, 45);
    expect(below.heightAt(HERE)).toBe(null);
  },
);

it("holds an answer for half a second unless it is told another time", async () => {
  const HERE = new Vector3(1, 1.4, 0);
  const below = createSurfaceBelow();
  below.heightAt(HERE);
  await frames(below);
  ground = () => null;
  nowS += 0.45;
  below.frame(context);
  expect(below.heightAt(HERE)).toBe(0.45);
  nowS += 0.1;
  below.frame(context);
  expect(below.heightAt(HERE)).toBe(null);
});

it("forgets the answer when nobody asks any more", async () => {
  const below = createSurfaceBelow();
  below.heightAt(new Vector3(1, 1.4, 0));
  await frames(below);
  below.heightAt(null);
  await frames(below);
  expect(asked[0]!.cancel).toHaveBeenCalledTimes(1);
  expect(below.heightAt(new Vector3(1, 1.4, 0))).toBe(null);
});

it("lets go of an answer that comes when nobody asks any more", async () => {
  const below = createSurfaceBelow();
  let open = (): void => undefined;
  gate = new Promise((resolve) => (open = resolve));
  below.heightAt(new Vector3(1, 1.4, 0));
  await frames(below);
  below.heightAt(null);
  open();
  await frames(below);
  expect(asked[0]!.cancel).toHaveBeenCalledTimes(1);
  expect(below.heightAt(null)).toBe(null);
});

it("asks again in the next frame when the phone refused once", async () => {
  // Why this test matters: the person walks on during the count. A height of
  // the place they came from is not that of the place they act at.
  const below = createSurfaceBelow();
  ground = ({ x }) => (x < 2 ? 0.45 : 0.1);
  below.heightAt(new Vector3(1, 1.4, 0));
  await frames(below);
  const refuses = vi
    .spyOn(session, "requestHitTestSource")
    .mockRejectedValueOnce(new Error("not now"));
  const there = new Vector3(3, 1.4, 0);
  below.heightAt(there);
  await frames(below, 1);
  expect(refuses).toHaveBeenCalledTimes(1);
  // Until the next answer the last one holds.
  expect(below.heightAt(there)).toBe(0.45);
  await frames(below, 2);
  expect(refuses).toHaveBeenCalledTimes(2);
  expect(below.heightAt(there)).toBe(0.1);
});

it("lets no old place answer for a phone that goes on refusing", async () => {
  const below = createSurfaceBelow();
  below.heightAt(new Vector3(1, 1.4, 0));
  await frames(below);
  vi.spyOn(session, "requestHitTestSource").mockRejectedValue(
    new Error("not now"),
  );
  below.heightAt(new Vector3(3, 1.4, 0));
  await frames(below, 20);
  expect(below.heightAt(new Vector3(3, 1.4, 0))).toBe(null);
  expect(asked[0]!.cancel).toHaveBeenCalledTimes(1);
});

it.each([
  ["no ray", () => vi.stubGlobal("XRRay", undefined)],
  [
    "no hit test",
    () => Object.assign(session, { requestHitTestSource: undefined }),
  ],
])("has no answer on a phone that has %s", async (_what, lacks) => {
  // Why this test matters: the take begins all the same, on the floor.
  const { requestHitTestSource } = session;
  lacks();
  try {
    const below = createSurfaceBelow();
    below.heightAt(new Vector3(1, 1.4, 0));
    await frames(below, 10);
    expect(below.heightAt(new Vector3(1, 1.4, 0))).toBe(null);
    expect(asked).toHaveLength(0);
  } finally {
    Object.assign(session, { requestHitTestSource });
  }
});
