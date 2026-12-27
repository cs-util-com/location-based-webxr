/**
 * The takes that can be played now, read from the scene's files and decoded.
 * Holds those that are wanted and lets go of the others: a decoded minute of
 * voice takes about 12 MB.
 *
 * Sidecar: `take-shelf.ts.md`.
 */

import type { TakeStatus } from "./page-slice";
import type { StoredTake } from "./take-files";
import { loadTake, type Recording } from "./take-media";
import { errorFields, type TheaterLog } from "./theater-log";

interface ShelfOptions {
  readonly read: (takeId: string) => Promise<StoredTake | null>;
  readonly decode: (bytes: ArrayBuffer) => Promise<AudioBuffer>;
  readonly log: Pick<TheaterLog, "add">;
  readonly onStatus: (takeId: string, status: TakeStatus) => void;
}

interface TakeShelf {
  /** Holds these takes and lets go of all others. Each is read only once. */
  hold(takeIds: readonly string[]): void;
  /** `null` while it is read, and for one that cannot be played. */
  get(takeId: string): Recording | null;
  /** What came of reading it; `null` when it is not held. Never rejects. */
  statusOf(takeId: string): Promise<TakeStatus | null>;
}

interface Slot {
  media: Recording | null;
  readonly status: Promise<TakeStatus>;
}

export function createTakeShelf({
  read,
  decode,
  log,
  onStatus,
}: ShelfOptions): TakeShelf {
  const slots = new Map<string, Slot>();

  async function load(takeId: string): Promise<[TakeStatus, Recording | null]> {
    try {
      const stored = await read(takeId);
      if (stored === null) return ["missing", null];
      if (stored.voiceChunks === 0) return ["voiceless", null];
      const media = await loadTake(stored, decode);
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

  function take(takeId: string): void {
    const slot: Slot = {
      media: null,
      status: load(takeId).then(([status, media]) => {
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
    hold(takeIds) {
      const wanted = new Set(takeIds);
      for (const takeId of slots.keys()) {
        if (!wanted.has(takeId)) slots.delete(takeId);
      }
      for (const takeId of wanted) if (!slots.has(takeId)) take(takeId);
    },
    get: (takeId) => slots.get(takeId)?.media ?? null,
    statusOf: async (takeId) => (await slots.get(takeId)?.status) ?? null,
  };
}
