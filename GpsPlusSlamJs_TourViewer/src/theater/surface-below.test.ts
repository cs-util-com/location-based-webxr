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
const context = {
  session,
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
afterEach(() => vi.unstubAllGlobals());

/** A few frames, with time for the phone to answer between them. */
async function frames(
  below: ReturnType<typeof createSurfaceBelow>,
  n = 3,
): Promise<void> {
  for (let i = 0; i < n; i++) {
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

it("has no answer on a phone that cannot look down, and asks it once", async () => {
  // Why this test matters: the take begins all the same, on the floor.
  vi.stubGlobal("XRRay", undefined);
  const below = createSurfaceBelow();
  below.heightAt(new Vector3(1, 1.4, 0));
  await frames(below, 10);
  expect(below.heightAt(new Vector3(1, 1.4, 0))).toBe(null);
  expect(asked).toHaveLength(0);
});
