/**
 * Has the changed voices of a scene made, the one first that is heard next,
 * and holds as many as a phone has room for. Until a voice is made the one
 * before it stays.
 *
 * Sidecar: `voice-cast.ts.md`.
 */

import type { HeardVoice } from "./scene-sound";
import { PEAK } from "./voice-sound";
import { CEILING } from "./voice/finish";
import {
  isUnchanged,
  soundsLike,
  UNCHANGED,
  type VoiceSettings,
} from "./voice/voice-settings";
import type { VoiceWorkshop } from "./voice/voice-workshop";

/** A take whose voice can be played. */
export interface Role {
  readonly takeId: string;
  readonly actorId: string;
  readonly recording: AudioBuffer;
  /** How its actor sounds. */
  readonly voice: VoiceSettings;
}

interface CastOptions {
  /** Called for the first changed voice, and again after `clear`. */
  readonly open: () => VoiceWorkshop;
  readonly createBuffer: (length: number, rate: number) => AudioBuffer;
  /** The actors whose voices are being made; only when they are others than
   *  before. */
  readonly onMaking: (actorIds: readonly string[]) => void;
  /** This voice cannot be made for a take of this actor. It is not tried
   *  again before the actor gets another one. */
  readonly onFailed: (
    actorId: string,
    voice: VoiceSettings,
    error: unknown,
  ) => void;
}

interface VoiceCast {
  /** The takes of the scene, the one first whose voice is needed first.
   *  `hurry`: the actor whose voice is being chosen, which interrupts work for
   *  the others. */
  want(roles: readonly Role[], hurry: string | null): void;
  /** The changed voice of a take; `null` when it is heard as recorded. */
  voiceOf(takeId: string): HeardVoice | null;
  /** Lets go of everything. */
  clear(): void;
}

/** Bytes of changed voices that are held at most: six takes of two minutes at
 *  48 kHz. */
export const MOST_HELD = 144e6;
const bytesOf = ({ length }: AudioBuffer): number =>
  length * Float32Array.BYTES_PER_ELEMENT;

interface Made {
  readonly voice: VoiceSettings;
  readonly heard: HeardVoice;
}

interface Job {
  readonly role: Role;
}

export function createVoiceCast({
  open,
  createBuffer,
  onMaking,
  onFailed,
}: CastOptions): VoiceCast {
  let roles: readonly Role[] = [];
  let workshop: VoiceWorkshop | null = null;
  const made = new Map<string, Made>();
  /** What could not be made, by actor. */
  const failed = new Map<string, VoiceSettings>();
  let job: Job | null = null;
  let making: readonly string[] = [];
  /** A recording is known by its array, so it has to be the same each time. */
  const samplesOf = new WeakMap<AudioBuffer, Float32Array>();

  function soundOf(recording: AudioBuffer) {
    const known = samplesOf.get(recording);
    // A browser may take the array back when it plays the buffer.
    const isThere = known?.length === recording.length;
    const samples = isThere ? known : recording.getChannelData(0);
    samplesOf.set(recording, samples);
    return { samples, rate: recording.sampleRate };
  }

  /** The first of the changed voices, as many as there is room for. */
  function withRoom(): Role[] {
    let bytes = 0;
    return roles.filter(({ recording, voice }) => {
      if (isUnchanged(voice)) return false;
      bytes += bytesOf(recording);
      return bytes <= MOST_HELD;
    });
  }

  const isMissing = ({ takeId, actorId, voice }: Role): boolean => {
    const has = made.get(takeId);
    if (has !== undefined && soundsLike(has.voice, voice)) return false;
    const not = failed.get(actorId);
    return not === undefined || !soundsLike(not, voice);
  };

  function start(role: Role): void {
    const mine: Job = { role };
    job = mine;
    workshop ??= open();
    const { recording, voice, takeId, actorId } = role;
    workshop.render(soundOf(recording), voice).then(
      (samples) => {
        if (job !== mine) return;
        job = null;
        if (samples !== null) made.set(takeId, madeOf(role, samples));
        next();
      },
      (error: unknown) => {
        if (job !== mine) return;
        job = null;
        failed.set(actorId, voice);
        onFailed(actorId, voice, error);
        next();
      },
    );
  }

  function madeOf({ recording, voice }: Role, samples: Float32Array): Made {
    const buffer = createBuffer(samples.length, recording.sampleRate);
    buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
    // Every changed voice is as loud as the others already, below `CEILING`.
    return { voice, heard: { buffer, gain: PEAK / CEILING } };
  }

  /** Whether the work under way is for nobody any more, or can wait. */
  function isIdle(
    { role }: Job,
    missing: readonly Role[],
    hurry: string | null,
  ) {
    const isWanted = missing.some(
      (one) => one.takeId === role.takeId && soundsLike(one.voice, role.voice),
    );
    if (!isWanted) return true;
    return role.actorId !== hurry && missing[0]!.actorId === hurry;
  }

  function next(hurry: string | null = null): void {
    const missing = withRoom().filter(isMissing);
    if (job !== null && isIdle(job, missing, hurry)) {
      const { recording } = job.role;
      job = null;
      // Asking for the recording itself ends the older wish.
      void workshop?.render(soundOf(recording), UNCHANGED);
    }
    if (job === null && missing[0] !== undefined) start(missing[0]);
    const now = [...new Set(missing.map(({ actorId }) => actorId))].sort();
    if (now.join() === making.join()) return;
    making = now;
    onMaking(now);
  }

  return {
    want(wanted, hurry) {
      roles = wanted;
      const kept = new Set(withRoom().map(({ takeId }) => takeId));
      for (const takeId of made.keys()) {
        if (!kept.has(takeId)) made.delete(takeId);
      }
      for (const [actorId, voice] of failed) {
        const has = roles.find((role) => role.actorId === actorId);
        if (has && !soundsLike(has.voice, voice)) failed.delete(actorId);
      }
      next(hurry);
    },
    voiceOf: (takeId) => made.get(takeId)?.heard ?? null,
    clear() {
      roles = [];
      job = null;
      made.clear();
      failed.clear();
      workshop?.dispose();
      workshop = null;
      next();
    },
  };
}
