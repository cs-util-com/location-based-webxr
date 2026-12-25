/**
 * What the settings of an actor in the scene mean to those who play it, and
 * how they are written.
 *
 * Sidecar: `actor-settings.ts.md`.
 */

import type { Settings, TheaterScene } from "../theater-document";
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

/** `scene` with only the settings that can be used; `leftOut` hears where
 *  another one was. */
export function withUsableSettings(
  scene: TheaterScene,
  leftOut: (where: string) => void,
): TheaterScene {
  const actors = scene.actors.map((actor) => {
    const { voice: stored, ...rest } = actor;
    const voice = storedVoice(
      voiceSettingsIn(stored, (part) =>
        leftOut(`voice.${part} of actor ${actor.actorId}`),
      ),
    );
    return voice === null ? rest : { ...rest, voice };
  });
  return { ...scene, actors };
}
