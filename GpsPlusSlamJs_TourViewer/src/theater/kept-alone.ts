/**
 * A scene without its bin in which each take that is left stands where it
 * stood: one that went on from a take of the bin says itself what that one
 * said of it.
 *
 * Sidecar: `kept-alone.ts.md`.
 */

import {
  actedAfter,
  binnedTakes,
  SAME_MOMENT_S,
  theaterDocumentActions,
  theaterDocumentReducer,
  type ActorBase,
  type NewTake,
  type TheaterScene,
} from "../theater-document";
import { createActorPath, type PathTake } from "./actor-path";
import { actorOf, movementOf } from "./actor-settings";
import { characterOf } from "./characters";
import { jointOf } from "./joint";
import { looksLike } from "./pin-edit";
import { NO_PIN, ownPins } from "./pins";
import type { StoredMovement } from "./take-files";
import { loadTake } from "./take-media";

/** The scene as it is once its bin was emptied. */
export function withoutBin(scene: TheaterScene): TheaterScene {
  const takeIds = binnedTakes(scene).map((take) => take.takeId);
  return theaterDocumentReducer(
    { scene, draft: null, past: [], future: [] },
    theaterDocumentActions.takesPurged({ takeIds }),
  ).scene;
}

/** Gives how a take moved, `null` for one that cannot be seen. */
type MovementIn = (takeId: string) => Promise<StoredMovement | null>;

const noVoice = (): Promise<never> =>
  Promise.reject(new Error("only the movement is looked at"));

/** `take` with what it has from the one it goes on from. */
function onItsOwn<T extends NewTake>(
  take: T,
  known: PathTake,
  headM: number,
  base: ActorBase | null,
): T {
  const joint = jointOf(known);
  const begun = createActorPath([known], headM, base).editAt(take.startS);
  if (joint === null || begun === null) return take;
  const { fromS = 0, pins = [] } = take;
  const own = ownPins(take.takeId, pins, base);
  // One at its beginning took it off the other take already.
  if (own.some(({ atS }) => atS < fromS + SAME_MOMENT_S)) {
    return { ...take, joint };
  }
  const { pin } = begun.standing;
  if (own.length === 0 && looksLike(pin, NO_PIN)) {
    // The base of its actor did not move it, and must not do so now.
    return { ...take, joint, asActed: true };
  }
  return { ...take, joint, pins: [{ ...pin, atS: fromS }, ...pins] };
}

/** `scene` without its bin. Rejects when `movementIn` does. */
export async function keptAlone(
  scene: TheaterScene,
  movementIn: MovementIn,
): Promise<TheaterScene> {
  /** As the player has it: a take that cannot be seen is none to go on from. */
  async function pathTakeOf(take: NewTake): Promise<PathTake | null> {
    const stored = await movementIn(take.takeId);
    if (stored === null) return null;
    const actor = actorOf(scene, take.actorId);
    const { size } = characterOf(actor?.libraryId ?? "");
    const none = { isWhole: true, voiceChunks: 1, poseChunks: 0 };
    const voiceless = { ...none, ...stored, voice: new Blob() };
    const recorded = await loadTake(voiceless, size, noVoice);
    const media = recorded.correctedBy(movementOf(actor));
    const known = { ...take, media, isDraft: false };
    const before = actedAfter(scene, take);
    const older = before === undefined ? null : await pathTakeOf(before);
    return older === null || older.media.placedAt(0) === null
      ? known
      : { ...known, older };
  }

  const takes = await Promise.all(
    scene.takes.map(async (take) => {
      const older = actedAfter(scene, take);
      if (older === undefined || older.status === "kept") return take;
      if (take.status !== "kept") return take;
      const known = await pathTakeOf(take);
      if (known?.older === undefined) return take;
      const actor = actorOf(scene, take.actorId);
      const { headM } = characterOf(actor?.libraryId ?? "").size;
      return onItsOwn(take, known, headM, actor?.base ?? null);
    }),
  );
  return withoutBin({ ...scene, takes });
}
