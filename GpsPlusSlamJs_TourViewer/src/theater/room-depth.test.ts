/**
 * Why these tests matter: a figure is led on this mesh while somebody records.
 * It must cost nothing while nobody needs it, and it must not lie elsewhere
 * after the phone found its place anew.
 */
import {
  makeWorldPointSample,
  surfacePatch,
} from "gps-plus-slam-app-framework/test-utils/synthetic-depth-samples";
import { Group } from "three";
import { beforeEach, expect, it, vi } from "vitest";
import { createRoomMesh } from "./room-mesh";

const ar = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn() }));
const world = new Group();
vi.mock("gps-plus-slam-app-framework/ar", () => ({
  getArWorldGroup: () => world,
  startDepthCapture: ar.start,
  stopDepthCapture: ar.stop,
}));

const { createRoomDepth } = await import("./room-depth");

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  return () => vi.useRealTimers();
});

/** The phone sees a floor at `heightM` a few times. */
function see(depth: ReturnType<typeof createRoomDepth>, heightM: number): void {
  const seen = surfacePatch(() => heightM, 0.6, 0.05);
  for (let i = 0; i < 4; i++) {
    depth.onCaptured(makeWorldPointSample([0, heightM + 1.4, 0], seen));
    vi.advanceTimersByTime(600);
  }
}
const heightIn = (depth: ReturnType<typeof createRoomDepth>, x: number) => {
  const triangles = depth.triangles();
  return triangles && createRoomMesh(triangles).topAt(x, 0, 9);
};

it("builds only while it is asked to, and goes on from what it had", () => {
  const depth = createRoomDepth();
  expect(world.children).toHaveLength(0);
  expect(depth.triangles()).toBeNull();
  depth.read(true);
  depth.read(true);
  expect(ar.start).toHaveBeenCalledTimes(1);
  see(depth, 0);
  const built = depth.triangles();
  expect(heightIn(depth, 0)).toBeCloseTo(0, 1);
  // The same object, or it would be read anew in each frame.
  expect(depth.triangles()).toBe(built);
  depth.read(false);
  expect(ar.stop).toHaveBeenCalledTimes(1);
  expect(depth.triangles()).toBe(built);
  depth.read(true);
  expect(ar.start).toHaveBeenCalledTimes(2);
  depth.release();
  expect(depth.triangles()).toBeNull();
  expect(world.children).toHaveLength(0);
});

it("is gone when the coordinates are others, and is built anew there", () => {
  const depth = createRoomDepth();
  depth.read(true);
  see(depth, 0);
  depth.clear();
  expect(depth.triangles()).toBeNull();
  see(depth, 0.5);
  expect(heightIn(depth, 0)).toBeCloseTo(0.5, 1);
  depth.release();
});
