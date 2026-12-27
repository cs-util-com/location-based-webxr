// All that sounds or listens: one clock, the recorded voices, the microphone.
// The recording is kept in this page's memory and goes nowhere else.
import { levelOf } from "./echo.js";
import { FRAME_S } from "./ear.js";

/** The speaker sounds a little after the page has started a voice. */
const SPEAKER_LATE_S = 0.3;

let context = null;
/** Made with the first tap: a browser lets no page sound before one. */
export function audio() {
  context ??= new AudioContext({ latencyHint: "interactive" });
  if (context.state === "suspended") void context.resume();
  return context;
}

/** The page's one clock, seconds. It stands still while the page sleeps. */
export const now = () => context?.currentTime ?? 0;

/** The voices of these lines, by line: an AudioBuffer each. */
export async function loadVoices(lines) {
  const load = async ({ index }) => {
    const answer = await fetch(new URL(`voices/line-${String(index).padStart(2, "0")}.mp3`, import.meta.url));
    if (!answer.ok) throw new Error(`Voice of line ${index}: ${answer.status}`);
    return [index, await audio().decodeAudioData(await answer.arrayBuffer())];
  };
  return Object.fromEntries(await Promise.all(lines.map(load)));
}

/** Plays voices to the speaker, one at a time, and knows how loud they are. */
export function createSpeaker() {
  const meter = new AnalyserNode(audio(), { fftSize: 1024 });
  meter.connect(audio().destination);
  const wave = new Float32Array(meter.fftSize);
  let source = null;
  let span = null;
  return {
    /** Starts `buffer` at `atS`, or in the middle of it where that is over. */
    say(buffer, atS) {
      this.hush();
      source = new AudioBufferSourceNode(audio(), { buffer });
      source.connect(meter);
      const lateS = Math.max(0, now() - atS);
      if (lateS >= buffer.duration) return;
      source.start(Math.max(atS, now()), lateS);
      span = { fromS: atS, toS: atS + buffer.duration };
    },
    hush() {
      source?.stop();
      source?.disconnect();
      source = null;
      span = null;
    },
    /** Whether a voice comes from the speaker at `t`. */
    isOnAt: (t) => span !== null && t >= span.fromS && t <= span.toS + SPEAKER_LATE_S,
    /** How far the mouth is open now, 0 to 1. */
    get level() {
      if (source === null) return 0;
      meter.getFloatTimeDomainData(wave);
      return Math.min(1, 4 * Math.sqrt(wave.reduce((sum, v) => sum + v * v, 0) / wave.length));
    },
  };
}

/** A sentence for the person instead of the browser's error. */
function whyNoMicrophone(error) {
  if (error?.name === "NotAllowedError") return "The microphone is not allowed for this page.";
  if (error?.name === "NotFoundError") return "This device has no microphone.";
  if (error?.name === "NotReadableError") return "Another app is using the microphone.";
  return "The microphone could not be opened.";
}

/**
 * Opens the microphone. Rejects with a sentence for the person.
 * @param {{ echoCancellation: boolean, onFrame(t: number, db: number): void, onLost(): void }} o
 *   `onFrame` gets the loudness 50 times a second, `t` on the page's clock
 */
export async function openMicrophone({ echoCancellation, onFrame, onLost }) {
  let stream;
  try {
    const { mediaDevices } = navigator;
    // The phone's own microphone where the browser names it: a connected
    // headset would otherwise offer its own.
    const phone = (await mediaDevices.enumerateDevices()).find((d) => d.kind === "audioinput" && /speakerphone/i.test(d.label));
    stream = await mediaDevices.getUserMedia({
      audio: {
        echoCancellation,
        // The same in both cases, so that a comparison is one of echo alone.
        noiseSuppression: true,
        autoGainControl: false,
        ...(phone ? { deviceId: { exact: phone.deviceId } } : {}),
      },
    });
    await audio().audioWorklet.addModule(new URL("ear-worklet.js", import.meta.url));
  } catch (error) {
    for (const track of stream?.getTracks() ?? []) track.stop();
    throw new Error(whyNoMicrophone(error), { cause: error });
  }
  const source = audio().createMediaStreamSource(stream);
  const worklet = new AudioWorkletNode(audio(), "ear", { numberOfOutputs: 0 });
  const [track] = stream.getAudioTracks();
  let kept = null;
  worklet.port.onmessage = ({ data: { endS, db, sound } }) => {
    if (kept) {
      kept.startS ??= endS - FRAME_S;
      kept.sound.push(sound);
      kept.levels.push(db);
    }
    onFrame(endS, db);
  };
  track.addEventListener("ended", onLost);
  source.connect(worklet);
  return {
    /** What the browser really set, which may differ from what was asked. */
    settings: track.getSettings(),
    /** From here on the sound is kept. */
    record() {
      kept = { startS: null, sound: [], levels: [] };
    },
    /** Closes the microphone; what it kept, or null. */
    close() {
      track.removeEventListener("ended", onLost);
      track.stop();
      source.disconnect();
      worklet.port.onmessage = null;
      return kept?.startS == null ? null : toRecording(kept);
    },
  };
}

function toRecording({ startS, sound, levels }) {
  const size = sound[0].length;
  const buffer = new AudioBuffer({ length: size * sound.length, sampleRate: audio().sampleRate, numberOfChannels: 1 });
  const samples = buffer.getChannelData(0);
  sound.forEach((piece, i) => piece.forEach((v, k) => (samples[i * size + k] = v / 32768)));
  return { startS, buffer, levels };
}

/** How much louder the recording may be made without a peak that is cut. */
function gainOf({ buffer }, blocks) {
  const samples = buffer.getChannelData(0);
  let peak = 0.05;
  for (const { fromS, lengthS } of blocks) {
    const end = Math.min(samples.length, (fromS + lengthS) * buffer.sampleRate);
    for (let i = Math.max(0, Math.floor(fromS * buffer.sampleRate)); i < end; i++) peak = Math.max(peak, Math.abs(samples[i]));
  }
  return 0.8 / peak;
}

/** Plays `blocks` of a plan from the scene's time `fromS` on: own lines from
 *  the recording, recorded figures from their voices.
 *  @returns {{ startS: number, stop(): void }} `startS`: when 0 of the scene is */
export function playPlan({ blocks, recording, voices, fromS = 0 }) {
  const startS = now() + 0.1 - fromS;
  const own = blocks.filter((b) => b.role === "own");
  const louder = new GainNode(audio(), { gain: recording ? gainOf(recording, own) : 1 });
  louder.connect(audio().destination);
  const sources = blocks.flatMap((b) => {
    const buffer = b.role === "own" ? recording?.buffer : b.role === "voiced" ? voices[b.index] : null;
    const skipS = Math.max(0, fromS - b.atS);
    if (!buffer || skipS >= b.lengthS) return [];
    const source = new AudioBufferSourceNode(audio(), { buffer });
    source.connect(b.role === "own" ? louder : audio().destination);
    source.start(startS + b.atS + skipS, (b.role === "own" ? b.fromS : 0) + skipS, b.lengthS - skipS);
    return [source];
  });
  return {
    startS,
    stop() {
      for (const source of sources) source.stop();
      louder.disconnect();
    },
  };
}

const wait = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

/** Plays `voice` in a silent room and listens: how loud the room is, and how
 *  loud the voice comes back. The person says nothing meanwhile. */
export async function measureEcho(voice, echoCancellation) {
  const speaker = createSpeaker();
  const room = [];
  const echo = [];
  let isWarm = false;
  const mic = await openMicrophone({
    echoCancellation,
    onFrame: (t, db) => {
      if (speaker.isOnAt(t)) echo.push(db);
      else if (isWarm) room.push(db);
    },
    onLost: () => {},
  });
  try {
    // A microphone starts with silence, and echo cancellation has to learn.
    await wait(0.5);
    isWarm = true;
    await wait(1);
    isWarm = false;
    speaker.say(voice, now() + 0.05);
    await wait(voice.duration + 0.4);
    return { echoDb: levelOf(echo), roomDb: levelOf(room), isSet: mic.settings.echoCancellation ?? null };
  } finally {
    speaker.hush();
    mic.close();
  }
}
