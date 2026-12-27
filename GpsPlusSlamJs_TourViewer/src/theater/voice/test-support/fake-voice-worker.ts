/** Test-only: a voice worker that answers when the test says so. */
import type { VoiceAnswer, VoiceJob, VoiceMessage } from "../voice-protocol";
import { UNCHANGED, type VoiceSettings } from "../voice-settings";
import type { VoiceWorker } from "../voice-workshop";

export const PITCH = { hz: 140, stretches: [] };

/** What the fake makes of a recording: it tells the recording and the pitch
 *  asked for. */
export const madeOf = (
  samples: Float32Array,
  { pitch }: VoiceSettings,
): Float32Array => samples.map((v) => v + 100 * pitch);

export const voice = (pitch: number): VoiceSettings => ({
  ...UNCHANGED,
  pitch,
});

export class FakeWorker implements VoiceWorker {
  onmessage: VoiceWorker["onmessage"] = null;
  onerror: VoiceWorker["onerror"] = null;
  onmessageerror: VoiceWorker["onmessageerror"] = null;
  terminated = false;
  readonly jobs: VoiceJob[] = [];
  readonly stopped: number[] = [];
  /** Jobs without an answer. */
  open: VoiceJob[] = [];

  postMessage(message: VoiceMessage): void {
    if ("stop" in message) {
      this.stopped.push(message.stop);
      return;
    }
    this.jobs.push(message);
    this.open.push(message);
  }
  terminate(): void {
    this.terminated = true;
  }
  say(data: VoiceAnswer): void {
    this.onmessage?.({ data } as MessageEvent<VoiceAnswer>);
  }
  /** Answers the open job, as the real one would. */
  answer(): void {
    const { job, samples, settings } = this.open.shift()!;
    const isWanted = settings !== null && !this.stopped.includes(job);
    this.say({
      job,
      pitch: PITCH,
      samples: isWanted ? madeOf(samples, settings) : null,
    });
  }
  die(): void {
    this.onerror?.({} as ErrorEvent);
  }
}
