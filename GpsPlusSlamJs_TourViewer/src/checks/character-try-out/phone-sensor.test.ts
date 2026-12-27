// @vitest-environment jsdom
/**
 * Why these tests matter: a phone without a sensor sends nothing at all, and a
 * browser that must be asked first looks just the same. Taken for one another,
 * the page would either never ask or wait for ever.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createPhoneSensor, type SensorState } from "./phone-sensor";

let states: SensorState[] = [];
const started = () => {
  states = [];
  const sensor = createPhoneSensor(
    window,
    (state) => states.push(state),
    () => undefined,
  );
  sensor.start();
  return sensor;
};
const tell = (alpha: number | null): void => {
  const angles = { alpha, beta: 90, gamma: 0 };
  window.dispatchEvent(Object.assign(new Event("deviceorientation"), angles));
};
const askable = (answer: string) => {
  const requestPermission = vi.fn(() => Promise.resolve(answer));
  vi.stubGlobal("DeviceOrientationEvent", { requestPermission });
  return requestPermission;
};

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("works as soon as the phone tells how it is turned", () => {
  const sensor = started();
  expect(sensor.rotation()).toBeNull();
  tell(20);
  expect(sensor.rotation()).not.toBeNull();
  expect(states).toEqual(["waiting", "works"]);
});

it("is missing when nothing, or nothing useful, comes", () => {
  const sensor = started();
  tell(null);
  vi.advanceTimersByTime(3000);
  expect(states.at(-1)).toBe("missing");
  expect(sensor.rotation()).toBeNull();
});

it("asks only on the next tap, and only when nothing comes by itself", async () => {
  const request = askable("granted");
  const sensor = started();
  expect(request).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(3000);
  expect(states.at(-1)).toBe("asks");
  sensor.start();
  await vi.advanceTimersByTimeAsync(0);
  expect(request).toHaveBeenCalledOnce();
  tell(20);
  expect(states.at(-1)).toBe("works");
});

it("is missing when the person says no", async () => {
  askable("denied");
  const sensor = started();
  await vi.advanceTimersByTimeAsync(3000);
  sensor.start();
  await vi.advanceTimersByTimeAsync(0);
  expect(states.at(-1)).toBe("missing");
});
