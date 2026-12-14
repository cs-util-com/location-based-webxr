/**
 * The view keys on the 3D view: `setViewAngles` (`cyaw`, `cpitch`) and the
 * hands-off orbit (`orbit=<seconds>`), driven without WebGL through the
 * prototype on a stand-in camera and controls.
 *
 * Why these tests matter: a phone measurement compares two links that must
 * differ only in the knob under test, so the view a link pins must be the
 * view drawn, from the same target and distance (an angle that also moved
 * the target would compare two places). The orbit is what makes an untouched
 * page draw timed frames; it must keep its tilt, distance and target, end
 * exactly on the view it began with, stop on its own (a frame loop that
 * never ends is the measured six-fold e2e slowdown) and stop when the user
 * takes the camera: a drag, a map zoom or a recentre, or the next orbit
 * frame overwrites the user's view; and a drag, a map zoom or a recentre
 * while it waits cancels it,
 * or it starts later under a user who already took the camera.
 * `data-camera-angles` is how the e2e and the preview
 * probes see all of this, so its rounding is pinned too.
 *
 * @see building-view.ts.md
 */

import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { BuildingView } from "./building-view.js";
import { cameraAnglesOf } from "./camera-angles.js";

type Fake = {
  camera: { position: THREE.Vector3 };
  controls: { target: THREE.Vector3; update: () => void };
  container: { dataset: Record<string, string> };
  requestFrame: () => void;
  orbit: unknown;
  orbitQueued: boolean;
  orbitMarks: unknown;
};

const proto = BuildingView.prototype as unknown as Record<
  string,
  (this: Fake, ...args: never[]) => unknown
>;

function call<T>(fake: Fake, method: string, ...args: unknown[]): T {
  return (proto[method] as (...a: unknown[]) => T).apply(fake, args);
}

/**
 * A view at the boot pose, aimed at `target`. Its prototype is the view's,
 * so a method that calls another (`recentre` stopping the orbit) reaches it.
 */
function fakeView(target = new THREE.Vector3(0, 0, 0)): Fake {
  const fake: Fake = {
    camera: { position: target.clone().add(new THREE.Vector3(140, 110, 140)) },
    controls: { target, update: vi.fn() },
    container: { dataset: {} },
    requestFrame: vi.fn(),
    orbit: undefined,
    orbitQueued: false,
    orbitMarks: undefined,
  };
  return Object.setPrototypeOf(fake, BuildingView.prototype) as Fake;
}

/** A view whose link asked for an orbit, started as `boot-orbit.ts` does. */
function orbiting(seconds: number, target?: THREE.Vector3): Fake {
  const fake = fakeView(target);
  call(fake, "markOrbitWaiting");
  call(fake, "startOrbit", seconds);
  return fake;
}

function anglesOf(fake: Fake) {
  return cameraAnglesOf(fake.camera.position.clone().sub(fake.controls.target));
}

describe("setViewAngles", () => {
  it("turns to the heading and tilt, keeping target and distance", () => {
    const target = new THREE.Vector3(30, 5, -20);
    const fake = fakeView(target);
    const before = anglesOf(fake);
    call(fake, "setViewAngles", { yawDeg: 0, pitchDeg: 45 });
    const after = anglesOf(fake);
    expect(after.yawDeg).toBeCloseTo(0, 9);
    expect(after.pitchDeg).toBeCloseTo(45, 9);
    expect(after.distanceM).toBeCloseTo(before.distanceM, 9);
    expect(fake.controls.target.toArray()).toEqual([30, 5, -20]);
    // Looking north from the south: the camera is south of (z above) its
    // target, and not east or west of it.
    expect(fake.camera.position.x).toBeCloseTo(30, 9);
    expect(fake.camera.position.z).toBeGreaterThan(-20);
    expect(fake.controls.update).toHaveBeenCalled();
    expect(fake.requestFrame).toHaveBeenCalled();
  });

  it("keeps the camera's own angle for a key left out", () => {
    const fake = fakeView();
    call(fake, "setViewAngles", { yawDeg: 90 });
    expect(anglesOf(fake).yawDeg).toBeCloseTo(90, 9);
    expect(anglesOf(fake).pitchDeg).toBeCloseTo(29.06, 2);
    const other = fakeView();
    call(other, "setViewAngles", { pitchDeg: 60 });
    expect(anglesOf(other).yawDeg).toBeCloseTo(315, 9);
    expect(anglesOf(other).pitchDeg).toBeCloseTo(60, 9);
  });
});

describe("the hands-off orbit", () => {
  it("turns at six degrees a second, keeping tilt, distance and target", () => {
    const start = anglesOf(fakeView(new THREE.Vector3(10, 0, 10)));
    const fake = orbiting(30, new THREE.Vector3(10, 0, 10));
    expect(fake.container.dataset["orbit"]).toBe("running");
    expect(call<boolean>(fake, "advanceOrbit", 1_000)).toBe(true);
    // The first frame starts the clock, so it draws the start view.
    expect(anglesOf(fake).yawDeg).toBeCloseTo(start.yawDeg, 9);
    expect(call<boolean>(fake, "advanceOrbit", 11_000)).toBe(true);
    const turned = anglesOf(fake);
    expect(turned.yawDeg).toBeCloseTo((start.yawDeg + 60) % 360, 9);
    expect(turned.pitchDeg).toBeCloseTo(start.pitchDeg, 9);
    expect(turned.distanceM).toBeCloseTo(start.distanceM, 9);
    expect(fake.controls.target.toArray()).toEqual([10, 0, 10]);
  });

  it("ends exactly on the view it began with, and stops on its own", () => {
    const fake = orbiting(5);
    const startPosition = fake.camera.position.clone();
    call(fake, "advanceOrbit", 100);
    call(fake, "advanceOrbit", 2_600);
    expect(call<boolean>(fake, "advanceOrbit", 5_100)).toBe(false);
    expect(fake.camera.position.toArray()).toEqual(startPosition.toArray());
    expect(fake.container.dataset["orbit"]).toBe("done");
    // No orbit left: a later frame neither moves the camera nor asks for more.
    expect(call<boolean>(fake, "advanceOrbit", 9_000)).toBe(false);
    expect(fake.camera.position.toArray()).toEqual(startPosition.toArray());
  });

  it("stops where the camera is when the user drags it", () => {
    const fake = orbiting(30);
    call(fake, "advanceOrbit", 0);
    call(fake, "advanceOrbit", 5_000);
    const where = fake.camera.position.clone();
    // What the controls' `start` (a drag, pinch or wheel) calls.
    call(fake, "userTookCamera");
    expect(fake.container.dataset["orbit"]).toBe("stopped");
    expect(call<boolean>(fake, "advanceOrbit", 6_000)).toBe(false);
    expect(fake.camera.position.toArray()).toEqual(where.toArray());
  });

  // WHY: the map's zoom (`zoomend`) and a drag of the map (its recentre)
  // move the camera through `lookAtFrom` and `recentre`, not through the
  // controls; an orbit that kept running would put the camera back on its
  // circle on the next frame and throw the user's view away.
  it("stops on a map zoom, keeping the view the user zoomed to", () => {
    const fake = orbiting(30);
    call(fake, "advanceOrbit", 0);
    call(fake, "advanceOrbit", 5_000);
    call(fake, "lookAtFrom", { x: 0, y: 0, z: 0 }, 100);
    const zoomed = fake.camera.position.clone();
    expect(fake.container.dataset["orbit"]).toBe("stopped");
    expect(call<boolean>(fake, "advanceOrbit", 6_000)).toBe(false);
    expect(fake.camera.position.toArray()).toEqual(zoomed.toArray());
  });

  it("stops on a recentre, keeping the place the user moved to", () => {
    const fake = orbiting(30);
    call(fake, "advanceOrbit", 0);
    call(fake, "advanceOrbit", 5_000);
    call(fake, "recentre", { x: 50, y: 20 });
    const moved = fake.camera.position.clone();
    expect(fake.container.dataset["orbit"]).toBe("stopped");
    expect(call<boolean>(fake, "advanceOrbit", 6_000)).toBe(false);
    expect(fake.camera.position.toArray()).toEqual(moved.toArray());
    expect(fake.controls.target.toArray()).toEqual([50, 0, -20]);
  });
});

describe("the orbit's wait", () => {
  // WHY: an orbit the link asked for waits for the boot, the city and the
  // forests; `data-orbit="waiting"` is how a probe tells that wait from a
  // link without one (no attribute) and from a wait that never ends.
  it("shows data-orbit waiting until the orbit starts", () => {
    const fake = fakeView();
    call(fake, "markOrbitWaiting");
    expect(fake.container.dataset["orbit"]).toBe("waiting");
    call(fake, "startOrbit", 5);
    expect(fake.container.dataset["orbit"]).toBe("running");
  });

  // WHY: a user who drags before the city is in has taken the camera; an
  // orbit that started later would turn it away under them, and the sample
  // would time a view nobody chose.
  it("is cancelled by a drag, so the queued start does nothing", () => {
    const fake = fakeView();
    const where = fake.camera.position.clone();
    call(fake, "markOrbitWaiting");
    call(fake, "userTookCamera");
    expect(fake.container.dataset["orbit"]).toBe("stopped");
    call(fake, "startOrbit", 5);
    expect(fake.container.dataset["orbit"]).toBe("stopped");
    expect(call<boolean>(fake, "advanceOrbit", 1_000)).toBe(false);
    expect(fake.camera.position.toArray()).toEqual(where.toArray());
    expect(fake.requestFrame).not.toHaveBeenCalled();
  });

  // WHY: the start is a one-shot hand-off from the boot wait; a stray or
  // repeated start (a second city build, a late forest settle) would restart
  // the turn mid-sample or spin a page whose link never asked for an orbit.
  it("starts only from the wait: a second start, or one never asked for, does nothing", () => {
    const unasked = fakeView();
    call(unasked, "startOrbit", 5);
    expect(unasked.container.dataset["orbit"]).toBeUndefined();
    expect(call<boolean>(unasked, "advanceOrbit", 1_000)).toBe(false);

    const done = orbiting(5);
    call(done, "advanceOrbit", 0);
    call(done, "advanceOrbit", 5_000);
    expect(done.container.dataset["orbit"]).toBe("done");
    call(done, "startOrbit", 5);
    expect(done.container.dataset["orbit"]).toBe("done");
  });

  // WHY: a map zoom or a recentre (a 2D map click or pan) is the user taking
  // the camera too, like a drag: after a failed first build, a click on the
  // map and then a late city must not start the orbit under them. Nothing in
  // the boot calls either between the wait and the start (the link's own
  // camera target is applied before the wait), so this costs no sample.
  it.each([
    [
      "a map zoom",
      (fake: Fake) => call(fake, "lookAtFrom", { x: 0, y: 0, z: 0 }, 100),
    ],
    ["a recentre", (fake: Fake) => call(fake, "recentre", { x: 5, y: 5 })],
  ])(
    "is cancelled by %s while waiting, so the queued start does nothing",
    (_, move) => {
      const fake = fakeView();
      call(fake, "markOrbitWaiting");
      move(fake);
      expect(fake.container.dataset["orbit"]).toBe("stopped");
      call(fake, "startOrbit", 5);
      expect(fake.container.dataset["orbit"]).toBe("stopped");
      expect(call<boolean>(fake, "advanceOrbit", 1_000)).toBe(false);
    },
  );
});

describe("the orbit's cue and its marks for the perf log", () => {
  // WHY: `groundswitch` must switch the ground among the orbit's timed
  // frames, so the first switch's frame (a shader compile) is measured
  // hands off; a cue that ran twice, late, or after the user took the
  // camera would time another frame or none.
  it("runs its cue once, the given seconds into the turn, on the frames' clock", () => {
    const fake = fakeView();
    const run = vi.fn();
    call(fake, "markOrbitWaiting");
    call(fake, "startOrbit", 10, { atS: 3, run });
    call(fake, "advanceOrbit", 1_000);
    call(fake, "advanceOrbit", 3_999);
    expect(run).not.toHaveBeenCalled();
    call(fake, "advanceOrbit", 4_000);
    expect(run).toHaveBeenCalledTimes(1);
    call(fake, "advanceOrbit", 5_000);
    expect(run).toHaveBeenCalledTimes(1);
    expect(fake.orbitMarks).toEqual({
      seconds: 10,
      startedAtMs: 1_000,
      cueAtMs: 4_000,
    });
  });

  it("never runs the cue past the turn's end or after the user took the camera", () => {
    const late = fakeView();
    const lateRun = vi.fn();
    call(late, "markOrbitWaiting");
    call(late, "startOrbit", 5, { atS: 5, run: lateRun });
    call(late, "advanceOrbit", 0);
    call(late, "advanceOrbit", 5_000);
    expect(late.container.dataset["orbit"]).toBe("done");
    expect(lateRun).not.toHaveBeenCalled();

    const taken = fakeView();
    const takenRun = vi.fn();
    call(taken, "markOrbitWaiting");
    call(taken, "startOrbit", 30, { atS: 3, run: takenRun });
    call(taken, "advanceOrbit", 0);
    call(taken, "userTookCamera");
    call(taken, "advanceOrbit", 4_000);
    expect(takenRun).not.toHaveBeenCalled();
  });

  // WHY: a reader of a shared log takes the turn's window from these; the
  // first frame starts the clock, so its time is the start, and the end is
  // the last frame's time or the moment the user took the camera.
  it("marks the turn's start and end, done or stopped", () => {
    const done = orbiting(5);
    call(done, "advanceOrbit", 1_000);
    call(done, "advanceOrbit", 6_000);
    expect(done.orbitMarks).toEqual({
      seconds: 5,
      startedAtMs: 1_000,
      endedAtMs: 6_000,
      end: "done",
    });

    const stopped = orbiting(30);
    call(stopped, "advanceOrbit", 1_000);
    const now = vi.spyOn(performance, "now").mockReturnValue(2_500);
    call(stopped, "userTookCamera");
    now.mockRestore();
    expect(stopped.orbitMarks).toEqual({
      seconds: 30,
      startedAtMs: 1_000,
      endedAtMs: 2_500,
      end: "stopped",
    });
  });
});

describe("data-camera-angles", () => {
  it("shows the boot view as heading and tilt to one decimal", () => {
    const fake = fakeView();
    call(fake, "publishCameraAngles");
    expect(fake.container.dataset["cameraAngles"]).toBe("315.0 29.1");
  });

  it("writes a heading a hair west of north as 0.0, never 360.0", () => {
    const fake = fakeView();
    call(fake, "setViewAngles", { yawDeg: 359.99, pitchDeg: 45 });
    call(fake, "publishCameraAngles");
    expect(fake.container.dataset["cameraAngles"]).toBe("0.0 45.0");
  });
});
