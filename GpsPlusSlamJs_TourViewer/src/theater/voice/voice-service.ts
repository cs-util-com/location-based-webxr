/**
 * The voice worker's work, without the worker: one job after another, each
 * with everything it needs, so nothing is kept that could be mixed up.
 *
 * Sidecar: `voice-service.ts.md`.
 */

import { findPitch } from "./pitch";
import { calmed, renderVoice } from "./render-voice";
import type { VoiceAnswer, VoiceMessage } from "./voice-protocol";

/** Gives what hears the page's messages. It never rejects. */
export function createVoiceService(
  answer: (answer: VoiceAnswer, transfer: ArrayBuffer[]) => void,
): (message: VoiceMessage) => Promise<void> {
  let stopped = 0;
  return async (message) => {
    if ("stop" in message) {
      stopped = message.stop;
      return;
    }
    const { job, samples, rate, settings } = message;
    /** Lets a "stop" that has arrived be heard first. */
    const goOn = async (): Promise<boolean> => {
      await new Promise((resolve) => setTimeout(resolve));
      return stopped !== job;
    };
    try {
      const calm = calmed(samples, rate);
      const pitch = message.pitch ?? findPitch(calm, rate);
      const made =
        settings !== null && (await goOn())
          ? await renderVoice(calm, rate, pitch, settings, goOn)
          : null;
      const transfer = made === null ? [] : [made.buffer as ArrayBuffer];
      answer({ job, pitch, samples: made }, transfer);
    } catch (error) {
      answer({ job, failed: String(error) }, []);
    }
  };
}
