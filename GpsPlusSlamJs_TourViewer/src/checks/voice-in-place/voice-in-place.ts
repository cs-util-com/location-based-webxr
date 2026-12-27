/**
 * The page: one button in AR records a voice and how its speaker moved. A
 * king then stands there, moves the same way and speaks with that voice.
 *
 * Sidecar: `voice-in-place.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { soundSettingOf, type SoundSetting } from "../../theater/hearing";
import {
  decodeChunks,
  openMic,
  startRecording,
} from "../../theater/mic-recorder";
import {
  interpolatePose,
  recordTrack,
  type TrackRecorder,
} from "../../theater/pose-track";
import {
  placeOf,
  playSweep,
  playVoice,
  type PlayingVoice,
} from "../../theater/voice-sound";
import { createVoiceScene, type VoiceScene } from "./voice-scene";

export const TEXT = {
  start: "Start AR",
  starting: "Starting AR…",
  looking: "Move the phone a little…",
  record: "Record voice",
  opening: "Opening the microphone…",
  done: "Done",
  preparing: "Preparing your voice…",
  again: "Record again",
  hint: "Walk around the king.",
  tone: "A tone moves from your left ear to your right…",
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

/** What the page's address asks for. */
interface Wish {
  readonly setting: SoundSetting;
  /** A tone tells first whether the phone plays stereo. */
  readonly checksTone: boolean;
}

export function startVoiceInPlace(
  doc: Document,
  search: string = doc.location.search,
): void {
  const wish: Wish = {
    setting: soundSettingOf(search),
    checksTone: new URLSearchParams(search).get("check") === "tone",
  };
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
      if (wish.checksTone) {
        // Before the microphone was ever open: it may change how Android
        // plays sound from then on.
        status.textContent = TEXT.tone;
        await playSweep(context);
        status.textContent = "";
      }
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
      await runSession(
        session,
        scene,
        context,
        wish,
        byId("voice"),
        byId("hint"),
      );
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
  { setting, checksTone }: Wish,
  button: HTMLButtonElement,
  hint: HTMLElement,
): Promise<void> {
  let pose: Pose | null = null;
  /** While a recording runs. */
  let track: TrackRecorder | null = null;
  let voice: PlayingVoice | null = null;
  /** Where the speaker was, by the seconds of the recording. */
  let speakerAt = (_seconds: number): Pose => pose!;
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
      const begun = recordTrack(performance.now(), pose!);
      track = begun;
      const recording = startRecording(mic.stream, CHUNK_MS);
      offer(TEXT.done, async () => {
        offer(TEXT.preparing, null);
        const recorded = await recording.stop();
        track = null;
        closeMic();
        const sound = await decodeChunks(recorded);
        if (over) return;
        // Fails when AR is left, which `over` tells, and when the phone's sound
        // output cannot start: the king then stands still and says nothing.
        const sounding = context.resume().catch(() => undefined);
        if (checksTone) {
          hint.textContent = TEXT.tone;
          // It is timed by the page: begun late, it would overlap the voice.
          await sounding;
          await playSweep(context);
          if (over) return;
        }
        const moved = begun.from(recorded.startedMs);
        // It began with a pose, so there is always a last known one.
        speakerAt = (seconds) =>
          interpolatePose(moved, seconds, { hold: true })!;
        const first = speakerAt(0);
        voice =
          sound && playVoice(context, sound, setting, placeOf(first), pose!);
        if (voice === null) return offerRecording(TEXT.record, TEXT.empty);
        scene.show(first);
        offerRecording(TEXT.again, TEXT.hint);
      });
    } catch {
      track = null;
      closeMic();
      offerRecording(TEXT.record, TEXT.noMic);
    }
  }

  const ended = new Promise<void>((resolve) =>
    session.addEventListener("end", () => {
      over = true;
      track = null;
      voice?.stop();
      closeMic();
      resolve();
    }),
  );
  hint.textContent = "";
  offer(TEXT.looking, null);
  await scene.start(session, (timeMs, now) => {
    track?.add(timeMs, now);
    if (now !== null) {
      // The button waits for the first pose: a voice needs a place.
      if (pose === null) offer(TEXT.record, record);
      pose = now;
    }
    // A phone that has lost its place for a moment still hears from the last.
    if (voice === null || pose === null) return;
    const speaker = speakerAt(voice.seconds());
    scene.show(speaker);
    voice.move(placeOf(speaker), pose);
    scene.pulse(voice.loudness());
  });
  await ended;
}
