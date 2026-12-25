/**
 * Why these tests matter: the settings of a scene come from a file. One that
 * is broken must cost only itself, and a voice that was set back to the
 * recorded one leaves the file as it always was.
 */
import { expect, it } from "vitest";
import { NEW_SCENE, type TheaterScene } from "../theater-document";
import {
  actorOf,
  movementOf,
  storedMovement,
  storedVoice,
  voiceOf,
  withUsableSettings,
} from "./actor-settings";
import { USUAL_MOVEMENT } from "./movement-settings";
import { READY_VOICES, UNCHANGED, withSize } from "./voice/voice-settings";

const withVoice = (voice: Record<string, number | boolean>): TheaterScene => ({
  ...NEW_SCENE,
  actors: NEW_SCENE.actors.map((actor, i) =>
    i === 0 ? { ...actor, voice } : actor,
  ),
});

it("reads the voice that was stored", () => {
  for (const { settings } of READY_VOICES.slice(1)) {
    const stored = storedVoice(settings)!;
    expect(voiceOf(actorOf(withVoice(stored), "king"))).toEqual(settings);
  }
  expect(storedVoice(UNCHANGED)).toBeNull();
  expect(voiceOf(actorOf(NEW_SCENE, "king"))).toEqual(UNCHANGED);
  expect(voiceOf(actorOf(NEW_SCENE, null))).toEqual(UNCHANGED);
  expect(storedVoice(withSize(UNCHANGED, 0))).toBeNull();
});

it("keeps nothing of a movement that is the usual one", () => {
  expect(movementOf(actorOf(NEW_SCENE, "king"))).toEqual(USUAL_MOVEMENT);
  expect(storedMovement(USUAL_MOVEMENT)).toBeNull();
  const own = { upright: false, smooth: 0.3 };
  expect(movementOf({ movement: storedMovement(own) })).toEqual(own);
});

it("leaves out what is beyond its range, and says where", () => {
  const where: string[] = [];
  const read = (scene: TheaterScene) =>
    withUsableSettings(scene, (at) => where.push(at)).actors[0]!;
  expect(voiceOf(read(withVoice({ pitch: 6, rough: 40 })))).toEqual({
    ...UNCHANGED,
    pitch: 6,
  });
  expect(where).toEqual(["voice.rough of actor king"]);
  const swayed = {
    ...NEW_SCENE,
    actors: [
      { ...NEW_SCENE.actors[0]!, movement: { upright: false, smooth: 2 } },
    ],
  };
  expect(movementOf(read(swayed))).toEqual({ upright: false, smooth: 0 });
  expect(where).toEqual([
    "voice.rough of actor king",
    "movement.smooth of actor king",
  ]);
  expect(read(withVoice({ rough: 40 }))).toEqual(NEW_SCENE.actors[0]);
  expect(withUsableSettings(NEW_SCENE, () => undefined)).toEqual(NEW_SCENE);
});
