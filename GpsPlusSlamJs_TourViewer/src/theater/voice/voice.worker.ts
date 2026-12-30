/**
 * The voice's module worker: `voice-service.ts` behind `postMessage`, so that
 * the page keeps moving while a voice is made, and only a page that changes
 * one downloads the library. `voice-workshop.ts` is its page side. The device
 * seam: not unit-tested.
 *
 * Sidecar: `voice.worker.ts.md`.
 */

import { forwardWorkerErrors } from "gps-plus-slam-app-framework/utils/worker-errors";
import type { VoiceAnswer, VoiceMessage } from "./voice-protocol";
import { createVoiceService } from "./voice-service";

forwardWorkerErrors();

// `self` is typed as `Window` under the app's DOM lib (no webworker lib).
const ctx = self as unknown as {
  postMessage: (answer: VoiceAnswer, transfer: ArrayBuffer[]) => void;
  onmessage: ((event: MessageEvent<VoiceMessage>) => void) | null;
};

const handle = createVoiceService((answer, transfer) => {
  ctx.postMessage(answer, transfer);
});
ctx.onmessage = (event) => {
  void handle(event.data);
};
