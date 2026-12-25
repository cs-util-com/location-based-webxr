/**
 * Why these tests matter: a figure is dragged onto a table that only the
 * phone sees, while the phone moves. A place that is off by the picture's
 * edge, the phone's turn or an old answer puts it into the air.
 */
import { PerspectiveCamera, Quaternion, Vector3 } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSurfaceAt } from "./surface-at";

type Point = { x: number; y: number; z: number };
interface Asked {
  readonly from: Point;
  readonly way: Point;
  readonly space: unknown;
}
/** What the room is: from a ray in it to what is hit, and how level. */
let room: (from: Vector3, way: Vector3) => { at: Vector3; up: Vector3 } | null;
let asked: Asked[];
let camera: PerspectiveCamera;
const VIEWER = { is: "the phone" };
const session = {
  requestReferenceSpace: vi.fn((_: string) => Promise.resolve(VIEWER)),
  requestHitTestSource: vi.fn(
    ({
      space,
      offsetRay,
    }: {
      space: unknown;
      offsetRay: { origin: Point; direction: Point };
    }) => {
      const own = {
        from: offsetRay.origin,
        way: offsetRay.direction,
        space,
        cancel: vi.fn(),
      };
      asked.push(own);
      return Promise.resolve(own);
    },
  ),
};
const UP = new Vector3(0, 1, 0);
const floorAt =
  (y: number, up = UP) =>
  (from: Vector3, way: Vector3) =>
    way.y >= 0
      ? null
      : {
          at: from.clone().addScaledVector(way, (y - from.y) / way.y),
          up,
        };

/** A frame with the phone where `camera` is. */
const context = (hasPose = true) => {
  camera.updateMatrixWorld();
  const transform = { matrix: camera.matrixWorld.toArray() };
  const projectionMatrix = camera.projectionMatrix.toArray();
  return {
    session,
    referenceSpace: { is: "the room" },
    pose: hasPose
      ? { transform, views: [{ transform, projectionMatrix }] }
      : null,
    frame: {
      getHitTestResults({ from, way }: Asked) {
        const at = new Vector3(from.x, from.y, from.z);
        const along = new Vector3(way.x, way.y, way.z);
        const hit = room(
          at.applyMatrix4(camera.matrixWorld),
          along.transformDirection(camera.matrixWorld),
        );
        if (hit === null) return [];
        const { x, y, z, w } = new Quaternion().setFromUnitVectors(UP, hit.up);
        const orientation = { x, y, z, w };
        return [
          { getPose: () => ({ transform: { position: hit.at, orientation } }) },
        ];
      },
    },
  } as never;
};
type Surface = ReturnType<typeof createSurfaceAt>;
async function frames(surface: Surface, n = 3): Promise<void> {
  for (let i = 0; i < n; i++) {
    surface.frame(context());
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

beforeEach(() => {
  asked = [];
  room = floorAt(0);
  camera = new PerspectiveCamera(60, 0.5, 0.1, 100);
  camera.position.set(1, 1.5, 2);
  camera.lookAt(1.4, 0, 0);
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
  vi.clearAllMocks();
});

const AT = { x: 0.4, y: -0.3 };

describe("a place on the picture", () => {
  it("is where the camera sees it, and nowhere behind the phone", () => {
    const surface = createSurfaceAt();
    expect(surface.toScreen(new Vector3())).toBe(null);
    surface.frame(context());
    const point = new Vector3(1.2, 0.4, -1);
    const want = point.clone().project(camera);
    const got = surface.toScreen(point)!;
    expect(got.x).toBeCloseTo(want.x, 6);
    expect(got.y).toBeCloseTo(want.y, 6);
    expect(surface.toScreen(new Vector3(1, 1.5, 4))).toBe(null);
  });

  it("comes from the camera that the page asks for", () => {
    const surface = createSurfaceAt();
    expect(surface.camera()).toBe(null);
    surface.frame(context());
    const { eye, on } = surface.camera()!;
    expect(eye.distanceTo(camera.position)).toBeCloseTo(0, 9);
    const point = new Vector3(1.2, 0.4, -1);
    const want = point.clone().project(camera);
    expect(point.applyMatrix4(on).distanceTo(want)).toBeCloseTo(0, 6);
  });

  it("is on the surface that is seen there", async () => {
    room = floorAt(0.7);
    const surface = createSurfaceAt();
    surface.frame(context());
    // Nothing is known yet: as high as the figure stands.
    expect(surface.placeAt(AT, 0)!.y).toBeCloseTo(0, 9);
    await frames(surface);
    const place = surface.placeAt(AT, 0)!;
    expect(place.y).toBeCloseTo(0.7, 9);
    const back = surface.toScreen(place)!;
    expect(back.x).toBeCloseTo(AT.x, 6);
    expect(back.y).toBeCloseTo(AT.y, 6);
    expect(asked[0]!.space).toBe(VIEWER);
  });

  it("follows the phone at once, without a new question", async () => {
    const surface = createSurfaceAt();
    surface.frame(context());
    surface.placeAt(AT, 0);
    await frames(surface);
    expect(asked).toHaveLength(1);
    camera.position.x += 0.5;
    camera.rotateY(0.2);
    surface.frame(context());
    const back = surface.toScreen(surface.placeAt(AT, 0)!)!;
    expect(back.x).toBeCloseTo(AT.x, 6);
    await frames(surface);
    expect(asked).toHaveLength(1);
    surface.placeAt({ x: 0.1, y: -0.3 }, 0);
    await frames(surface);
    expect(asked).toHaveLength(2);
  });

  it("is on no wall, and stays on the last height beside a surface", async () => {
    room = floorAt(0.7);
    const surface = createSurfaceAt();
    surface.frame(context());
    surface.placeAt(AT, 0);
    await frames(surface);
    room = floorAt(0.4, new Vector3(0, 0.3, 1).normalize());
    await frames(surface);
    expect(surface.placeAt(AT, 0)!.y).toBeCloseTo(0.7, 9);
    room = () => null;
    await frames(surface);
    expect(surface.placeAt(AT, 0)!.y).toBeCloseTo(0.7, 9);
  });

  it("is on a surface that is seen, or says that none is", async () => {
    // Why this test matters: a figure that is let go where the phone sees
    // nothing may hang in the air, and the person has to be told.
    const surface = createSurfaceAt();
    surface.frame(context());
    surface.placeAt(AT, 0);
    expect(surface.isSeen()).toBe(false);
    await frames(surface);
    expect(surface.isSeen()).toBe(true);
    // One answer that is late is no surface that is gone.
    room = () => null;
    await frames(surface, 2);
    expect(surface.isSeen()).toBe(true);
    await frames(surface, 30);
    expect(surface.isSeen()).toBe(false);
    room = floorAt(0.4, new Vector3(0, 0.3, 1).normalize());
    await frames(surface);
    expect(surface.isSeen()).toBe(false);
    room = floorAt(0.4);
    await frames(surface);
    expect(surface.isSeen()).toBe(true);
    surface.placeAt(null, 0);
    expect(surface.isSeen()).toBe(false);
  });

  it("is nowhere above the horizon and out of reach", () => {
    const surface = createSurfaceAt();
    camera.rotation.set(0, 0, 0);
    surface.frame(context());
    expect(surface.placeAt({ x: 0, y: 0.5 }, 0)).toBe(null);
    // 1.5 m high, the horizon nearly level.
    expect(surface.placeAt({ x: 0, y: -0.01 }, 0)).toBe(null);
    expect(surface.placeAt({ x: 0, y: -0.9 }, 0)).not.toBe(null);
  });

  it("forgets the surface when it is asked no more", async () => {
    room = floorAt(0.7);
    const surface = createSurfaceAt();
    surface.frame(context());
    surface.placeAt(AT, 0);
    await frames(surface);
    expect(surface.placeAt(null, 0)).toBe(null);
    await frames(surface);
    expect(asked).toHaveLength(1);
    expect(surface.placeAt(AT, 0.2)!.y).toBeCloseTo(0.2, 9);
  });

  it("goes on from the last picture while the phone is lost", () => {
    const surface = createSurfaceAt();
    surface.frame(context());
    const before = surface.placeAt(AT, 0)!;
    surface.frame(context(false));
    expect(surface.placeAt(AT, 0)!.distanceTo(before)).toBeCloseTo(0, 9);
  });

  it("asks again after the phone refused its own space", async () => {
    session.requestReferenceSpace.mockRejectedValueOnce(new Error("no"));
    const surface = createSurfaceAt();
    surface.frame(context());
    surface.placeAt(AT, 0);
    await frames(surface);
    expect(asked).toHaveLength(1);
  });
});
