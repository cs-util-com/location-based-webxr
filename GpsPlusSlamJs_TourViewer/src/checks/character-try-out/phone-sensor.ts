/**
 * How the phone is turned, from the browser. A browser that has no sensor, or
 * may not tell, is found out by waiting: it sends nothing, or empty values.
 *
 * Sidecar: `phone-sensor.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { phoneRotation } from "./head-angles";

/** `asks`: the browser wants a tap before it asks the person. */
export type SensorState = "off" | "waiting" | "asks" | "works" | "missing";

export interface PhoneSensor {
  /** Begins to listen; called from a tap it may ask the person. */
  start(): void;
  /** No longer listens; `start` begins again. */
  stop(): void;
  /** `null` until it is known. */
  rotation(): Pose["rotation"] | null;
}

/** A sensor that works tells within a few frames. */
const WAIT_MS = 1500;

type Asking = {
  requestPermission?: () => Promise<"granted" | "denied" | "default">;
};

export function createPhoneSensor(
  page: Window & typeof globalThis,
  /** Told of every change. */
  onState: (state: SensorState) => void,
  /** The screen was turned: what was measured before counts no more. */
  onScreenTurned: () => void,
): PhoneSensor {
  let state: SensorState = "off";
  let now: Pose["rotation"] | null = null;
  let screenDeg = 0;
  let waiting: number | undefined;
  /** Counts the stops: an answer to a question from before one is too late. */
  let stops = 0;
  const become = (next: SensorState): void => {
    if (next === state) return;
    state = next;
    onState(next);
  };

  function hear(event: DeviceOrientationEvent): void {
    const angle = page.screen.orientation?.angle ?? 0;
    const rotation = phoneRotation(event, angle);
    if (rotation === null) return;
    now = rotation;
    if (angle !== screenDeg) {
      screenDeg = angle;
      onScreenTurned();
    }
    become("works");
  }

  const requestOf = (): Asking["requestPermission"] => {
    const Sensor = page.DeviceOrientationEvent as unknown as Asking | undefined;
    return Sensor?.requestPermission?.bind(Sensor);
  };

  /** `next` is what it is when nothing is heard. */
  function listen(next: SensorState): void {
    become("waiting");
    page.removeEventListener("deviceorientation", hear);
    page.addEventListener("deviceorientation", hear);
    page.clearTimeout(waiting);
    waiting = page.setTimeout(() => {
      if (state === "waiting") become(next);
    }, WAIT_MS);
  }

  async function ask(request: () => Promise<string>): Promise<void> {
    const asked = stops;
    // Refused without a tap, and by a person who says no.
    const answer = await request().catch(() => "denied");
    if (state === "works" || asked !== stops) return;
    if (answer === "granted") listen("missing");
    else become("missing");
  }

  return {
    start() {
      const request = requestOf();
      // Most browsers tell at once, also those that could be asked.
      if (state === "off") listen(request ? "asks" : "missing");
      else if (state === "asks" && request) {
        become("waiting");
        void ask(request);
      }
    },
    stop() {
      stops++;
      page.removeEventListener("deviceorientation", hear);
      page.clearTimeout(waiting);
      now = null;
      // What was found out about the browser stays.
      if (state === "works" || state === "waiting") become("off");
    },
    rotation: () => now,
  };
}
