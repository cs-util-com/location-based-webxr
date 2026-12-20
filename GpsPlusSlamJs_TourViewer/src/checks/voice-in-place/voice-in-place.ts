/**
 * The page: one button in AR records a voice, which then sounds from the
 * place where it was spoken.
 *
 * Sidecar: `voice-in-place.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { decodeChunks, openMic, startRecording } from "../theater/mic-recorder";
import { createVoiceScene, type VoiceScene } from "./voice-scene";
import {
  moveListener,
  placeOf,
  playVoice,
  type PlayingVoice,
} from "./voice-sound";

export const TEXT = {
  start: "Start AR",
  starting: "Starting AR…",
  looking: "Move the phone a little…",
  record: "Record voice",
  opening: "Opening the microphone…",
  done: "Done",
  preparing: "Preparing your voice…",
  again: "Record again",
  hint: "Walk around it.",
  noAr: "This device cannot show AR. Open this page in Chrome on an Android phone.",
  noMic:
    "The microphone did not open. Allow it for this page in the browser's settings, then try again.",
  arFailed: "AR did not start. Press the button again.",
  empty: "The recording was empty. Press the button and say a few sentences.",
} as const;

/** How often the recorder hands over sound, ms. */
const CHUNK_MS = 1000;

/**
 * Without the browser's voice processing: it may cut the high tones by which
 * ears tell front from back.
 */
const openVoiceMic = () => openMic(navigator.mediaDevices, false);

export function startVoiceInPlace(doc: Document): void {
  const byId = <T extends HTMLElement>(id: string) =>
    doc.getElementById(id) as T;
  const start = byId<HTMLButtonElement>("start");
  const status = byId("status");
  const overlay = byId("ar-overlay");

  /** Resolves when AR is over, with what went wrong or "". */
  async function enterAr(): Promise<string> {
    // Made in the press itself, or the browser keeps it silent.
    const context = new AudioContext();
    let session: XRSession | undefined;
    let scene: VoiceScene | undefined;
    let problem: string = TEXT.noAr;
    try {
      const { xr } = navigator;
      if (!(await xr?.isSessionSupported("immersive-ar"))) return problem;
      problem = TEXT.noMic;
      // Asked for here, so that no question appears inside AR.
      (await openVoiceMic()).close();
      problem = TEXT.arFailed;
      session = await xr!.requestSession("immersive-ar", {
        requiredFeatures: ["dom-overlay"],
        domOverlay: { root: overlay },
      });
      scene = createVoiceScene();
      overlay.hidden = false;
      await runSession(session, scene, context, byId("voice"), byId("hint"));
      return "";
    } catch {
      await session?.end().catch(() => undefined);
      return problem;
    } finally {
      scene?.stop();
      void context.close();
      overlay.hidden = true;
    }
  }

  start.addEventListener("click", () => {
    start.disabled = true;
    start.textContent = TEXT.starting;
    status.textContent = "";
    void enterAr().then((problem) => {
      start.disabled = false;
      start.textContent = TEXT.start;
      status.textContent = problem;
      status.dataset["state"] = problem === "" ? "" : "error";
    });
  });
}

/** The time in AR; over when the person leaves it. */
async function runSession(
  session: XRSession,
  scene: VoiceScene,
  context: AudioContext,
  button: HTMLButtonElement,
  hint: HTMLElement,
): Promise<void> {
  let pose: Pose | null = null;
  let voice: PlayingVoice | null = null;
  let closeMic = (): void => {};
  let over = false;

  /** The button says what it does; without a `press` it only says. */
  const offer = (label: string, press: (() => Promise<void>) | null): void => {
    button.textContent = label;
    button.disabled = press === null;
    button.onclick = () => void press?.();
  };
  const offerRecording = (label: string, words: string): void => {
    hint.textContent = words;
    offer(label, record);
  };

  async function record(): Promise<void> {
    const place = placeOf(pose!);
    voice?.stop();
    voice = null;
    scene.hide();
    hint.textContent = "";
    offer(TEXT.opening, null);
    try {
      // With the microphone open, sound may be played as in a phone call.
      void context.suspend();
      const mic = await openVoiceMic();
      closeMic = () => {
        closeMic = () => {};
        mic.close();
      };
      if (over) return closeMic();
      const recording = startRecording(mic.stream, CHUNK_MS);
      offer(TEXT.done, async () => {
        offer(TEXT.preparing, null);
        const recorded = await recording.stop();
        closeMic();
        const sound = await decodeChunks(recorded);
        if (over) return;
        void context.resume();
        voice = sound && playVoice(context, sound, place);
        if (voice === null) return offerRecording(TEXT.record, TEXT.empty);
        scene.show(place);
        offerRecording(TEXT.again, TEXT.hint);
      });
    } catch {
      closeMic();
      offerRecording(TEXT.record, TEXT.noMic);
    }
  }

  const ended = new Promise<void>((resolve) =>
    session.addEventListener("end", () => {
      over = true;
      voice?.stop();
      closeMic();
      resolve();
    }),
  );
  hint.textContent = "";
  offer(TEXT.looking, null);
  await scene.start(session, (now) => {
    if (now === null) return;
    // The button waits for the first pose: a voice needs a place.
    if (pose === null) offer(TEXT.record, record);
    pose = now;
    moveListener(context, now);
    if (voice !== null) scene.pulse(voice.loudness());
  });
  await ended;
}
