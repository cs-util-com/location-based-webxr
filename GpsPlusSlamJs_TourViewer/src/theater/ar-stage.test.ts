/**
 * Why these tests matter: every take is kept in the stage's own coordinates.
 * A stage that is off by its turn, or that stays behind when the phone's
 * coordinates move, puts a figure where nobody acted, in every later replay.
 */
import { Group, Matrix4, Object3D, Quaternion, Vector3 } from "three";
import { originReset } from "gps-plus-slam-app-framework/state/tracking-slice";
import { WEBXR_TO_NUE } from "gps-plus-slam-app-framework/ar/webxr-nue-basis";
import { beforeEach, describe, expect, it, vi } from "vitest";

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
const finger = vi.hoisted(() => ({
  frame: vi.fn(),
  camera: vi.fn<() => { eye: Vector3; on: Matrix4 } | null>(),
  toScreen: vi.fn<(point: Vector3) => object | null>(),
  placeAt: vi.fn<(at: object | null, elseY: number) => Vector3 | null>(),
}));
vi.mock("./surface-at", () => ({ createSurfaceAt: () => finger }));
vi.mock("gps-plus-slam-app-framework/ar", () => ({
  initAR: ar.initAR,
  getArWorldGroup: () => ar.world,
  getRenderer: () => ({
    xr: { getSession: () => ({ enabledFeatures: ["hit-test"] }) },
  }),
  registerXrFrameUpdate: (update: (context: object) => void) => {
    ar.update = update;
    return () => undefined;
  },
  startHitTestReticle: () => ar.reticle,
}));

const { openArStage } = await import("./ar-stage");

const overlay = { clientWidth: 832, clientHeight: 750 } as HTMLElement;
const onFrame = vi.fn();
const onEnded = vi.fn();
const onReset = vi.fn();
const open = () => openArStage(overlay, { onFrame, onEnded, onReset });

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
const HIT = new Vector3(2, -0.1, -3);
beforeEach(() => {
  vi.clearAllMocks();
  ar.world = new Group();
  ar.initAR.mockResolvedValue(undefined);
  below.heightAt.mockReturnValue(null);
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

  // Why: the picture knows the phone's coordinates, a pin those of the stage.
  it("gives the place under a finger in its own coordinates", async () => {
    const stage = await open();
    const AT = { x: 0.2, y: -0.4 };
    frame(new Vector3(4, 1.5, -3), Math.PI / 2);
    expect(stage.toScreen([0, 0, 0])).toBe(null);
    expect(stage.surfaceAt(AT, 0)).toBe(null);
    stage.place();
    finger.toScreen.mockReturnValue(AT);
    expect(stage.toScreen([0, 0.5, 1])).toBe(AT);
    // The stage is turned to the person, who is on the right.
    near(finger.toScreen.mock.lastCall![0].toArray(), [3, 0.4, -3]);
    finger.placeAt.mockReturnValue(new Vector3(3, 0.6, -3));
    near(stage.surfaceAt(AT, 0.45)!, [0, 0.7, 1]);
    // The floor of the stage is not at 0 for the phone.
    const [at, elseY] = finger.placeAt.mock.lastCall!;
    expect(at).toBe(AT);
    expect(elseY).toBeCloseTo(0.35, 9);
    expect(stage.surfaceAt(null, 0)).toBe(null);
    expect(finger.placeAt).toHaveBeenLastCalledWith(null, 0);
  });

  // Why: whoever looks for a figure on the picture knows the stage only.
  it("tells what the phone sees from the stage", async () => {
    const stage = await open();
    const on = new Matrix4().makePerspective(-1, 1, 1, -1, 1, 100);
    finger.camera.mockReturnValue(null);
    frame(new Vector3(4, 1.5, -3));
    stage.place();
    expect(stage.view()).toBe(null);
    finger.camera.mockReturnValue({ eye: new Vector3(4, 1.5, -3), on });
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
