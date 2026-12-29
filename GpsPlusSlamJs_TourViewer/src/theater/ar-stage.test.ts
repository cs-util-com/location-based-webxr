/**
 * Why these tests matter: every take is kept in the stage's own coordinates.
 * A stage that is off by its turn, or that stays behind when the phone's
 * coordinates move, puts a figure where nobody acted, in every later replay.
 */
import { Group, Matrix4, Object3D, Quaternion, Vector3 } from "three";
import {
  originReset,
  type ResetTransformData,
} from "gps-plus-slam-app-framework/state/tracking-slice";
import { WEBXR_TO_NUE } from "gps-plus-slam-app-framework/ar/webxr-nue-basis";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { boxesOf } from "./made-room";
import type { Triangles } from "./room-mesh";

interface Ar {
  world: unknown;
  initAR: ReturnType<typeof vi.fn>;
  update: ((context: object) => void) | null;
  reticle: Record<
    "isVisible" | "getWorldPosition" | "dispose",
    ReturnType<typeof vi.fn>
  >;
}
const ar = vi.hoisted((): Ar => ({
  world: null,
  initAR: vi.fn(),
  update: null,
  reticle: { isVisible: vi.fn(), getWorldPosition: vi.fn(), dispose: vi.fn() },
}));
const below = vi.hoisted(() => ({ frame: vi.fn(), heightAt: vi.fn() }));
vi.mock("./surface-below", () => ({ createSurfaceBelow: () => below }));
const camera = vi.hoisted(() =>
  vi.fn<() => { eye: Vector3; on: Matrix4 } | null>(),
);
const depth = vi.hoisted(() => ({
  onCaptured: vi.fn(),
  read: vi.fn<(isRead: boolean) => void>(),
  triangles: vi.fn<() => Triangles | null>(),
  moved: vi.fn<(back: Matrix4 | null) => void>(),
  release: vi.fn(),
}));
vi.mock(import("./room-depth"), async (original) => ({
  ...(await original()),
  createRoomDepth: () => depth,
}));
const granted = vi.hoisted(() => ({
  features: ["hit-test"] as string[] | undefined,
}));
vi.mock("./room-camera", () => ({ roomCameraOf: camera }));
vi.mock("gps-plus-slam-app-framework/ar", () => ({
  initAR: ar.initAR,
  getArWorldGroup: () => ar.world,
  getRenderer: () => ({
    xr: { getSession: () => ({ enabledFeatures: granted.features }) },
  }),
  registerXrFrameUpdate: (update: (context: object) => void) => {
    ar.update = update;
    return () => undefined;
  },
  startHitTestReticle: () => ar.reticle,
}));

const { openArStage } = await import("./ar-stage");
const { movedTriangles } = await import("./room-depth");

const overlay = { clientWidth: 832, clientHeight: 750 } as HTMLElement;
const onFrame = vi.fn();
const onEnded = vi.fn();
const onReset = vi.fn();
const open = (asksDepth?: boolean) =>
  openArStage(overlay, { onFrame, onEnded, onReset }, asksDepth);

/** What the page handed to the framework. */
interface Callbacks {
  readonly tracking: { readonly store: { dispatch(action: object): void } };
  readonly onSessionEnd: (info: { requestedByApp: boolean }) => void;
}
const callbacks = (): Callbacks => ar.initAR.mock.calls[0]![3] as Callbacks;

/** One frame in which the phone is at `position`, turned by `yaw`. */
function frame(
  position: Vector3 | null,
  yaw = 0,
  { emulatedPosition = false, elapsed = 60 } = {},
): void {
  const orientation = new Quaternion().setFromAxisAngle(
    new Vector3(0, 1, 0),
    yaw,
  );
  const transform = { position, orientation };
  const pose = position && { emulatedPosition, transform };
  ar.update!({ pose, dt: 0.02, elapsed });
}
const seen = () =>
  onFrame.mock.lastCall![0] as {
    timeMs: number;
    pose: { position: number[]; rotation: number[] } | null;
  };
const near = (got: readonly number[], want: readonly number[]): void =>
  got.forEach((v, i) => expect(v).toBeCloseTo(want[i]!, 6));

/** Where the ring is, in the phone's own coordinates. */
const HIT = new Vector3();
beforeEach(() => {
  HIT.set(2, -0.1, -3);
  vi.clearAllMocks();
  ar.world = new Group();
  ar.initAR.mockResolvedValue(undefined);
  below.heightAt.mockReturnValue(null);
  depth.triangles.mockReturnValue(null);
  depth.read.mockReturnValue(undefined);
  granted.features = ["hit-test"];
  ar.reticle.isVisible.mockReturnValue(true);
  ar.reticle.getWorldPosition.mockImplementation((out: Vector3) =>
    out.copy(HIT).applyMatrix4(WEBXR_TO_NUE),
  );
});

describe("the stage in AR", () => {
  it("lies where the ring was and is turned to the person", async () => {
    const stage = await open();
    // The person stands two metres to the right of the ring.
    frame(new Vector3(4, 1.5, -3), Math.PI / 2);
    expect(stage.place()).toBe(true);
    frame(new Vector3(4, 1.5, -3), Math.PI / 2, { elapsed: 61.5 });
    const { timeMs, pose } = seen();
    expect(timeMs).toBe(61_500);
    // Ahead of the stage, above the floor, and looking at it.
    near(pose!.position, [0, 1.6, 2]);
    near(pose!.rotation, [0, 0, 0, 1]);
  });

  it("shows its content where it lies, in the framework's axes", async () => {
    const stage = await open();
    frame(new Vector3(4, 1.5, -3));
    stage.place();
    const mark = new Object3D();
    mark.position.set(0, 0, 1);
    stage.content.add(mark);
    expect(stage.content.parent).toBe(ar.world);
    // A metre towards the person, who is on the right.
    const want = new Vector3(3, -0.1, -3).applyMatrix4(WEBXR_TO_NUE);
    const got = mark.getWorldPosition(new Vector3());
    near(got.toArray(), want.toArray());
  });

  it("cannot be placed where no floor is seen or the phone is lost", async () => {
    const stage = await open();
    expect(stage.place()).toBe(false);
    frame(new Vector3(0, 1.5, 0));
    ar.reticle.isVisible.mockReturnValue(false);
    expect(stage.hasSurface()).toBe(false);
    expect(stage.place()).toBe(false);
    frame(new Vector3(0, 1.5, 0));
    expect(seen().pose).toBeNull();
  });

  it("can be taken up and placed anew", async () => {
    const stage = await open();
    frame(new Vector3(2, 1.5, 0));
    stage.place();
    expect(stage.content.visible).toBe(true);
    stage.unplace();
    expect(stage.content.visible).toBe(false);
    frame(new Vector3(2, 1.5, 0));
    expect(seen().pose).toBeNull();
    expect(stage.hasSurface()).toBe(true);
  });

  it("knows no pose while the phone is lost or guesses", async () => {
    const stage = await open();
    frame(new Vector3(2, 1.5, 0));
    stage.place();
    frame(null);
    expect(seen().pose).toBeNull();
    frame(new Vector3(2, 1.5, 0), 0, { emulatedPosition: true });
    expect(seen().pose).toBeNull();
  });
});

describe("a stage that is looked for", () => {
  // Why these tests matter: the person confirms what they see. A stage that
  // lies anywhere else than its ghosts did is found out only after the tap,
  // and every figure is off by it.
  const MIDDLE = [3, -1] as const;
  /** Where a point of the stage is drawn, in the phone's own coordinates. */
  const drawnAt = (content: Object3D, [x, z]: readonly [number, number]) =>
    new Vector3(x, 0, z)
      .applyMatrix4(content.matrix)
      .applyMatrix4(WEBXR_TO_NUE.clone().invert());
  const aimed = () =>
    (onFrame.mock.lastCall![0] as { aimed: ReturnType<typeof seen>["pose"] })
      .aimed;

  it("is seen with its middle on the ring, turned to the person", async () => {
    const stage = await open();
    stage.aim(MIDDLE);
    expect(stage.content.visible).toBe(false);
    frame(new Vector3(4, 1.5, -3));
    expect(stage.content.visible).toBe(true);
    near(drawnAt(stage.content, MIDDLE).toArray(), HIT.toArray());
    const { position } = aimed()!;
    near(position, [3, 1.6, 1]);
    // It is no stage yet: nothing is acted or touched on it.
    expect(seen().pose).toBeNull();
    expect(stage.view()).toBeNull();
  });

  it("lies exactly where it was seen once it is confirmed", async () => {
    const stage = await open();
    stage.aim(MIDDLE);
    // The person walks and the ring wanders: it follows with a delay.
    for (let i = 0; i < 20; i++) {
      HIT.x += 0.03;
      frame(new Vector3(4 - 0.1 * i, 1.5, -1), 0.2);
    }
    const before = stage.content.matrix.clone();
    const from = aimed()!;
    expect(drawnAt(stage.content, MIDDLE).distanceTo(HIT)).toBeGreaterThan(
      0.02,
    );
    // The ring has moved on by the time of the tap.
    HIT.x += 0.05;
    expect(stage.place()).toBe(true);
    expect(stage.content.matrix.elements).toEqual(before.elements);
    frame(new Vector3(2.1, 1.5, -1), 0.2);
    near(seen().pose!.position, from.position);
    near(seen().pose!.rotation, from.rotation);
    expect(aimed()).toBeNull();
    expect(stage.content.matrix.elements).toEqual(before.elements);
  });

  it("is gone while no surface is found, and cannot be confirmed", async () => {
    const stage = await open();
    stage.aim(MIDDLE);
    frame(new Vector3(4, 1.5, -3));
    ar.reticle.isVisible.mockReturnValue(false);
    frame(new Vector3(4, 1.5, -3));
    expect(stage.content.visible).toBe(false);
    expect(aimed()).toBeNull();
    expect(stage.place()).toBe(false);
    // It comes back at the new place, not from the old one.
    ar.reticle.isVisible.mockReturnValue(true);
    HIT.x += 0.1;
    frame(new Vector3(4, 1.5, -3));
    near(drawnAt(stage.content, MIDDLE).toArray(), HIT.toArray());
    frame(null);
    expect(stage.content.visible).toBe(false);
  });

  it("leaves the stage exactly where it was when the person goes back", async () => {
    const stage = await open();
    frame(new Vector3(4, 1.5, -3));
    stage.place();
    const before = stage.content.matrix.clone();
    frame(new Vector3(4, 1.5, -3));
    const { pose } = seen();
    stage.aim(MIDDLE);
    HIT.x += 5;
    frame(new Vector3(4, 1.5, 9));
    expect(stage.content.matrix.elements).not.toEqual(before.elements);
    stage.stay();
    expect(stage.content.matrix.elements).toEqual(before.elements);
    expect(stage.content.visible).toBe(true);
    frame(new Vector3(4, 1.5, -3));
    expect(seen().pose).toEqual(pose);
  });

  it("is not seen while nobody knows where its middle is", async () => {
    // Why: the takes are being read. Seen around the wrong point first, all
    // of it would jump.
    const stage = await open();
    frame(new Vector3(4, 1.5, -3));
    stage.place();
    stage.aim(null);
    expect(stage.content.visible).toBe(false);
    frame(new Vector3(4, 1.5, -3));
    expect(stage.content.visible).toBe(false);
    expect(aimed()).toBeNull();
  });

  /** The phone's coordinates turn, and their origin goes elsewhere. */
  function reset() {
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.7);
    const [x, y, z, w] = turn.toArray();
    const position = new Vector3(5, 0.2, -1);
    callbacks().tracking.store.dispatch(
      originReset({ position: [5, 0.2, -1], orientation: [x, y, z, w] }),
    );
    const one = new Vector3(1, 1, 1);
    return new Matrix4().compose(position, turn, one).invert();
  }

  it("stays where it is seen when the phone's coordinates move", async () => {
    const stage = await open();
    stage.aim(MIDDLE);
    const phone = new Vector3(4, 1.5, -2);
    frame(phone);
    const before = aimed()!;
    const want = drawnAt(stage.content, MIDDLE);
    const back = reset();
    // There is no stage yet that could be off.
    expect(onReset).not.toHaveBeenCalled();
    want.applyMatrix4(back);
    near(drawnAt(stage.content, MIDDLE).toArray(), want.toArray());
    HIT.applyMatrix4(back);
    frame(phone.clone().applyMatrix4(back), -0.7);
    near(aimed()!.position, before.position);
  });

  it("is not seen in a wrong place when nobody says how far they moved", async () => {
    const stage = await open();
    stage.aim(MIDDLE);
    frame(new Vector3(4, 1.5, -3));
    callbacks().tracking.store.dispatch(originReset(null));
    expect(stage.content.visible).toBe(false);
    expect(stage.place()).toBe(false);
    frame(new Vector3(4, 1.5, -3));
    expect(stage.content.visible).toBe(true);
  });

  it("has a way back to where the stage is after a reset", async () => {
    const stage = await open();
    const phone = new Vector3(4, 1.5, -3);
    frame(phone);
    stage.place();
    frame(phone);
    const { pose } = seen();
    stage.aim(MIDDLE);
    frame(phone);
    const back = reset();
    expect(onReset).toHaveBeenCalledExactlyOnceWith(true);
    stage.stay();
    frame(phone.clone().applyMatrix4(back), -0.7);
    near(seen().pose!.position, pose!.position);
  });
});

describe("the surface below a small figure", () => {
  it("is asked for where the figure is in the room, and told from the stage", async () => {
    // Why this test matters: the stage lies turned and at its own height in
    // the phone's coordinates. Without both the question goes to another
    // corner of the room.
    const stage = await open();
    frame(new Vector3(4, 1.5, -3));
    expect(stage.surfaceBelow([0, 1.4, 1])).toBe(null);
    stage.place();
    below.heightAt.mockReturnValue(0.35);
    // The stage's floor is at -0.1: a bench of 0.45 m.
    expect(stage.surfaceBelow([0, 1.4, 1])).toBeCloseTo(0.45);
    // A metre ahead of the stage is a metre to the right in the room.
    const [point] = below.heightAt.mock.lastCall! as [Vector3];
    near(point.toArray(), [3, 1.3, -3]);
    below.heightAt.mockReturnValue(null);
    expect(stage.surfaceBelow([0, 1.4, 1])).toBe(null);
    stage.surfaceBelow(null);
    expect(below.heightAt).toHaveBeenLastCalledWith(null);
  });

  it("is looked for before the page hears of the frame", async () => {
    await open();
    frame(new Vector3(4, 1.5, -3));
    expect(below.frame.mock.invocationCallOrder[0]).toBeLessThan(
      onFrame.mock.invocationCallOrder[0]!,
    );
  });
});

describe("when the phone's coordinates move", () => {
  // Why these tests matter: the phone does this in the middle of a take, after
  // it had lost its place. The person has not moved, so neither may the take.
  it("the stage stays where it is on the floor", async () => {
    const stage = await open();
    const phone = new Vector3(2.5, 1.4, -1);
    frame(phone, 0.3);
    stage.place();
    frame(phone, 0.3);
    const before = seen().pose!;

    const orientation = new Quaternion().setFromAxisAngle(
      new Vector3(0, 1, 0),
      0.7,
    );
    const position = new Vector3(5, 0.2, -1);
    const [x, y, z, w] = orientation.toArray();
    callbacks().tracking.store.dispatch(
      originReset({
        position: [5, 0.2, -1],
        orientation: [x, y, z, w],
      }),
    );
    expect(onReset).toHaveBeenCalledExactlyOnceWith(true);
    // The same place in the new coordinates, whose origin lies at `position`.
    const back = new Matrix4()
      .compose(position, orientation, new Vector3(1, 1, 1))
      .invert();
    frame(phone.clone().applyMatrix4(back), 0.3 - 0.7);
    near(seen().pose!.position, before.position);
    near(seen().pose!.rotation, before.rotation);
  });

  it.each([null, undefined])(
    "says that the stage may be off when it is not told by how much (%s)",
    async (transform) => {
      const stage = await open();
      frame(new Vector3(2, 1.5, 0));
      stage.place();
      callbacks().tracking.store.dispatch(originReset(transform));
      expect(onReset).toHaveBeenCalledExactlyOnceWith(false);
    },
  );

  // Why: whoever looks for a figure on the picture knows the stage only.
  it("tells what the phone sees from the stage", async () => {
    const stage = await open();
    const on = new Matrix4().makePerspective(-1, 1, 1, -1, 1, 100);
    camera.mockReturnValue(null);
    frame(new Vector3(4, 1.5, -3));
    stage.place();
    expect(stage.view()).toBe(null);
    camera.mockReturnValueOnce({ eye: new Vector3(4, 1.5, -3), on });
    frame(new Vector3(4, 1.5, -3));
    // It stays while the phone is lost.
    camera.mockReturnValue(null);
    frame(null);
    const { viewProjection, eye, widthPx, heightPx } = stage.view()!;
    near([eye.x, eye.y, eye.z], [0, 1.6, 2]);
    expect([widthPx, heightPx]).toEqual([832, 750]);
    // A metre towards the person, who is on the right.
    const seen = new Vector3(3, -0.1, -3).applyMatrix4(on);
    const got = new Vector3(0, 0, 1).applyMatrix4(
      new Matrix4().fromArray([...viewProjection]),
    );
    near(got.toArray(), seen.toArray());
    stage.unplace();
    expect(stage.view()).toBe(null);
  });

  it("says nothing before the stage is placed", async () => {
    await open();
    callbacks().tracking.store.dispatch(originReset(null));
    expect(onReset).not.toHaveBeenCalled();
  });
});

describe("the mesh of the room", () => {
  /** A chair 0.45 m high, a metre behind the middle of the stage as the person
   *  sees it, in the phone's own coordinates: they stand to its right. */
  const CHAIR = boxesOf([{ from: [0.8, -0.1, -3.2], to: [1.2, 0.35, -2.8] }]);
  async function placed() {
    granted.features = ["hit-test", "depth-sensing"];
    const stage = await open(true);
    frame(new Vector3(4, 1.5, -3), Math.PI / 2);
    stage.place();
    return stage;
  }

  it("is asked for as AR starts, and read only when somebody needs it", async () => {
    // Why this test matters: the browser gives depth only to a session that
    // asked at its start, and it costs warmth in every frame that reads it.
    const stage = await placed();
    const [, flags, , given] = ar.initAR.mock.calls[0]!;
    expect(flags).toMatchObject({ enableDepthSensingFeature: true });
    expect(given).toMatchObject({ depth: { onCaptured: depth.onCaptured } });
    expect(depth.read).not.toHaveBeenCalled();
    stage.readRoom(true);
    stage.readRoom(false);
    expect(depth.read.mock.calls).toEqual([[true], [false]]);
  });

  it("is given from the stage, with the second it was built", async () => {
    // Why this test matters: a mesh that is off by the turn of the stage puts
    // the chair where the person sees a free floor.
    const stage = await placed();
    expect(stage.room()).toBeNull();
    depth.triangles.mockReturnValue(CHAIR);
    frame(new Vector3(4, 1.5, -3), Math.PI / 2, { elapsed: 61 });
    frame(new Vector3(4, 1.5, -3), Math.PI / 2, { elapsed: 62 });
    const { room, builtS } = stage.room()!;
    expect(builtS).toBe(61);
    expect(room.topAt(0, -1, 2)).toBeCloseTo(0.45, 5);
    expect(room.topAt(0, 1, 2)).toBeNull();
    // Read once, however often it is asked for.
    expect(stage.room()!.room).toBe(room);
    stage.unplace();
    expect(stage.room()).toBeNull();
  });

  it.each([true, false])(
    "goes along when the phone found its place anew, if it is told how (%s)",
    async (isKnown) => {
      // Why this test matters: the figure stands on it while somebody speaks. A
      // chair that stays in the old coordinates is a wall in the free room.
      const stage = await placed();
      depth.triangles.mockReturnValue(CHAIR);
      frame(new Vector3(4, 1.5, -3), Math.PI / 2);
      depth.moved.mockImplementation((back) =>
        depth.triangles.mockReturnValue(back && movedTriangles(CHAIR, back)),
      );
      const by = { position: [1, 0.3, 2], orientation: [0, 0.6, 0, 0.8] };
      below.heightAt.mockClear();
      callbacks().tracking.store.dispatch(
        originReset(isKnown ? (by as unknown as ResetTransformData) : null),
      );
      // The height below the hand was one of the old coordinates.
      expect(below.heightAt).toHaveBeenCalledWith(null);
      frame(new Vector3(0, 1.5, 0));
      const room = stage.room()?.room;
      const top = room?.topAt(0, -1, 2) ?? null;
      expect(top && Math.round(top * 1e5) / 1e5).toBe(isKnown ? 0.45 : null);
    },
  );

  // Why this test matters: a phone without depth has always had this page.
  it.each([
    ["refused", ["hit-test"], true, 0],
    ["not told of by an old browser", undefined, true, 1],
    ["not asked for", ["hit-test", "depth-sensing"], false, 0],
  ])("is none, and AR is there, when depth is %s", async (_, has, asks, n) => {
    granted.features = has;
    const stage = await open(asks);
    frame(new Vector3(4, 1.5, -3));
    expect(stage.place()).toBe(true);
    stage.readRoom(true);
    expect(depth.read).toHaveBeenCalledTimes(n);
    expect(stage.room()).toBeNull();
  });

  it("is given up when it cannot be built, without a word to the frame", async () => {
    // Why this test matters: a throw in a frame of AR would keep the recording
    // from its count for good.
    const stage = await placed();
    depth.read.mockImplementation(() => {
      throw new Error("no worker");
    });
    stage.readRoom(true);
    stage.readRoom(true);
    expect(depth.read).toHaveBeenCalledTimes(1);
  });

  it("is let go of when AR ends", async () => {
    // Why this test matters: a worker that stays with each start of AR fills
    // the phone's memory.
    await placed();
    callbacks().onSessionEnd({ requestedByApp: true });
    expect(depth.release).toHaveBeenCalledOnce();
    expect(onEnded).toHaveBeenCalledExactlyOnceWith("page");
  });
});

describe("the AR session", () => {
  it("asks for hit tests and for no camera pictures", async () => {
    const stage = await open();
    const [root, flags, wants] = ar.initAR.mock.calls[0]!;
    expect(root).toBe(overlay);
    expect(wants).toEqual({ requestHitTest: true });
    expect(flags).toMatchObject({
      enableCameraAccess: false,
      enableDepthSensingFeature: false,
    });
    expect(stage.features).toEqual(["hit-test"]);
  });

  it("says when it ended, and by whom", async () => {
    await open();
    callbacks().onSessionEnd({ requestedByApp: false });
    expect(onEnded).toHaveBeenCalledExactlyOnceWith("left");
  });

  it("rejects when it does not start", async () => {
    ar.initAR.mockRejectedValue(new Error("declined"));
    await expect(open()).rejects.toThrow("declined");
    expect(onEnded).not.toHaveBeenCalled();
  });
});
