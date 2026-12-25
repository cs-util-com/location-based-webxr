/**
 * The takes that can be played now, read from the scene's files and decoded.
 * Holds those that are wanted and lets go of the others: a decoded minute of
 * voice takes about 12 MB.
 *
 * Sidecar: `take-shelf.ts.md`.
 */

import { characterOf } from "./characters";
import type { TakeStatus } from "./page-slice";
import type { StoredTake } from "./take-files";
import { loadTake, type RecordedTake } from "./take-media";
import { errorFields, type TheaterLog } from "./theater-log";

export interface ShelvedTake {
  readonly takeId: string;
  /** Who plays it: how large the figure is. */
  readonly libraryId: string;
}

interface ShelfOptions {
  readonly read: (takeId: string) => Promise<StoredTake | null>;
  readonly decode: (bytes: ArrayBuffer) => Promise<AudioBuffer>;
  readonly log: Pick<TheaterLog, "add">;
  readonly onStatus: (takeId: string, status: TakeStatus) => void;
}

interface TakeShelf {
  /** Holds `takes` and lets go of all others. A take is read only once. */
  hold(takes: readonly ShelvedTake[]): void;
  /** `null` while it is read, and for one that cannot be played. */
  get(takeId: string): RecordedTake | null;
  /** What came of reading it; `null` when it is not held. Never rejects. */
  statusOf(takeId: string): Promise<TakeStatus | null>;
}

interface Slot {
  media: RecordedTake | null;
  readonly status: Promise<TakeStatus>;
}

export function createTakeShelf({
  read,
  decode,
  log,
  onStatus,
}: ShelfOptions): TakeShelf {
  const slots = new Map<string, Slot>();

  async function load({
    takeId,
    libraryId,
  }: ShelvedTake): Promise<[TakeStatus, RecordedTake | null]> {
    try {
      const stored = await read(takeId);
      if (stored === null) return ["missing", null];
      if (stored.voiceChunks === 0) return ["voiceless", null];
      const { size } = characterOf(libraryId);
      const media = await loadTake(stored, size, decode);
      const { times } = stored.track;
      const poseSpanS = (times.at(-1) ?? 0) - (times[0] ?? 0);
      const voiceLengthS = media.buffer?.duration ?? null;
      log.add("voice decoded", {
        takeId,
        voiceLengthS,
        poseSpanS,
        driftS: voiceLengthS === null ? null : voiceLengthS - poseSpanS,
      });
      return [media.buffer === null ? "mute" : "ready", media];
    } catch (e) {
      log.add("error", errorFields(`read ${takeId}`, e));
      return ["missing", null];
    }
  }

  function take(wanted: ShelvedTake): void {
    const { takeId } = wanted;
    const slot: Slot = {
      media: null,
      status: load(wanted).then(([status, media]) => {
        // Nobody may want it any more, or it was wanted anew.
        if (slots.get(takeId) !== slot) return status;
        slot.media = media;
        onStatus(takeId, status);
        return status;
      }),
    };
    slots.set(takeId, slot);
    onStatus(takeId, "reading");
  }

  return {
    hold(takes) {
      const wanted = new Set(takes.map((one) => one.takeId));
      for (const takeId of slots.keys()) {
        if (!wanted.has(takeId)) slots.delete(takeId);
      }
      for (const one of takes) if (!slots.has(one.takeId)) take(one);
    },
    get: (takeId) => slots.get(takeId)?.media ?? null,
    statusOf: async (takeId) => (await slots.get(takeId)?.status) ?? null,
  };
}
