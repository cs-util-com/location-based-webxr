/**
 * Has the changed voices of a scene made, the one first that is heard next,
 * and holds as many as a phone has room for, with those that were tried before
 * in what is left. Until a voice is made the one before it stays.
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
  /** This voice cannot be made for a take of this actor, who is heard as
   *  recorded in all of them. It is not tried again before the actor gets
   *  another one, or `tryAgain`. */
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
  /** What could not be made for this actor is made with the next `want`. */
  tryAgain(actorId: string): void;
  /** Lets go of everything. */
  clear(): void;
}

/** Bytes of changed voices that are held at most: six takes of two minutes at
 *  48 kHz. */
const MOST_HELD = 144e6;
const bytesOf = ({ length }: AudioBuffer): number =>
  length * Float32Array.BYTES_PER_ELEMENT;

interface Made {
  readonly takeId: string;
  readonly voice: VoiceSettings;
  readonly bytes: number;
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
  /** What is heard, by take. */
  const made = new Map<string, Made>();
  /** What was heard before and may be again, the longest unused first. */
  let older: readonly Made[] = [];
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

  /** `made` alone never needs more than there is. */
  function makeRoom(bytes: number): void {
    const held = [...made.values(), ...older];
    let all = held.reduce((sum, one) => sum + one.bytes, bytes);
    while (all > MOST_HELD && older[0] !== undefined) {
      all -= older[0].bytes;
      older = older.slice(1);
    }
  }
  function setAside(takeId: string): void {
    const has = made.get(takeId);
    if (has === undefined) return;
    made.delete(takeId);
    older = [...older, has];
  }
  /** The voice of `role` is heard again when it is still there. */
  function bringBack({ takeId, voice }: Role): void {
    const was = older.find(
      (one) => one.takeId === takeId && soundsLike(one.voice, voice),
    );
    if (was === undefined) return;
    older = older.filter((one) => one !== was);
    setAside(takeId);
    made.set(takeId, was);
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
    const { voice, actorId } = role;
    makeFor(mine).then(
      () => {
        if (job !== mine) return;
        job = null;
        next();
      },
      (error: unknown) => {
        if (job !== mine) return;
        job = null;
        failed.set(actorId, voice);
        // One actor has one voice.
        for (const one of roles) {
          if (one.actorId === actorId) setAside(one.takeId);
        }
        onFailed(actorId, voice, error);
        next();
      },
    );
  }

  /** Rejects also when the page itself has no room for what was made. */
  async function makeFor(mine: Job): Promise<void> {
    const { recording, voice, takeId } = mine.role;
    workshop ??= open();
    const samples = await workshop.render(soundOf(recording), voice);
    if (samples === null || job !== mine) return;
    const bytes = bytesOf(recording);
    setAside(takeId);
    makeRoom(bytes);
    const buffer = createBuffer(samples.length, recording.sampleRate);
    buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
    // Every changed voice is as loud as the others already, below `CEILING`.
    const heard = { buffer, gain: PEAK / CEILING };
    made.set(takeId, { takeId, voice, bytes, heard });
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
      for (const takeId of [...made.keys()]) {
        if (!kept.has(takeId)) setAside(takeId);
      }
      for (const [actorId, voice] of failed) {
        const has = roles.find((role) => role.actorId === actorId);
        if (has && !soundsLike(has.voice, voice)) failed.delete(actorId);
      }
      for (const role of withRoom()) if (isMissing(role)) bringBack(role);
      next(hurry);
    },
    tryAgain: (actorId) => void failed.delete(actorId),
    voiceOf: (takeId) => made.get(takeId)?.heard ?? null,
    clear() {
      roles = [];
      job = null;
      made.clear();
      older = [];
      failed.clear();
      workshop?.dispose();
      workshop = null;
      next();
    },
  };
}
