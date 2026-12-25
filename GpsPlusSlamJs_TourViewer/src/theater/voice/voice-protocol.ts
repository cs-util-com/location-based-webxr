/**
 * What the page and the voice worker say to each other.
 *
 * Sidecar: `voice-protocol.ts.md`.
 */

import type { VoicePitch } from "./pitch";
import type { VoiceSettings } from "./voice-settings";

export interface VoiceJob {
  /** Never the same twice; above 0. */
  readonly job: number;
  /** A copy of the recording, which the worker does not keep. */
  readonly samples: Float32Array;
  readonly rate: number;
  /** `null`: not found yet. */
  readonly pitch: VoicePitch | null;
  /** `null`: only the pitch is asked for. */
  readonly settings: VoiceSettings | null;
}

/** The page sends one job at a time, and may stop it. */
export type VoiceMessage = VoiceJob | { readonly stop: number };

export type VoiceAnswer =
  | {
      readonly job: number;
      readonly pitch: VoicePitch;
      /** `null`: none was asked for, or the job was stopped. */
      readonly samples: Float32Array | null;
    }
  | { readonly job: number; readonly failed: string };
