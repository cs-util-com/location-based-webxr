/**
 * What the settings of an actor in the scene mean to those who play it, and
 * how they are written.
 *
 * Sidecar: `actor-settings.ts.md`.
 */

import type { Settings, TheaterScene } from "../theater-document";
import {
  movementSettingsIn,
  movesAlike,
  USUAL_MOVEMENT,
  type MovementSettings,
} from "./movement-settings";
import {
  isUnchanged,
  voiceSettingsIn,
  type VoiceSettings,
} from "./voice/voice-settings";

type Actor = TheaterScene["actors"][number];

const inSilence = (): void => undefined;

export const actorOf = (
  { actors }: TheaterScene,
  actorId: string | null,
): Actor | undefined => actors.find((actor) => actor.actorId === actorId);

/** How the voice of an actor is changed; unchanged for nobody. */
export const voiceOf = (
  actor: { readonly voice?: Settings | null | undefined } | undefined,
) => voiceSettingsIn(actor?.voice ?? undefined, inSilence);

/** As the scene keeps it: nothing for the voice as it was recorded. */
export const storedVoice = (voice: VoiceSettings): Settings | null =>
  isUnchanged(voice) ? null : { ...voice };

/** How the movement of an actor is corrected; as usual for nobody. */
export const movementOf = (
  actor: { readonly movement?: Settings | null | undefined } | undefined,
) => movementSettingsIn(actor?.movement ?? undefined, inSilence);

/** As the scene keeps it: nothing for the usual one. */
export const storedMovement = (movement: MovementSettings): Settings | null =>
  movesAlike(movement, USUAL_MOVEMENT) ? null : { ...movement };

/** `scene` with only the settings that can be used; `leftOut` hears where
 *  another one was. */
export function withUsableSettings(
  scene: TheaterScene,
  leftOut: (where: string) => void,
): TheaterScene {
  const actors = scene.actors.map((actor) => {
    const { voice: sounds, movement: moves, ...rest } = actor;
    const without = (of: string) => (part: string) =>
      leftOut(`${of}.${part} of actor ${actor.actorId}`);
    const voice = storedVoice(voiceSettingsIn(sounds, without("voice")));
    const movement = storedMovement(
      movementSettingsIn(moves, without("movement")),
    );
    return {
      ...rest,
      ...(voice === null ? {} : { voice }),
      ...(movement === null ? {} : { movement }),
    };
  });
  return { ...scene, actors };
}
