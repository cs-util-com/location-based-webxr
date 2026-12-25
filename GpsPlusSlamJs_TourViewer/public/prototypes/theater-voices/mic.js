// The microphone as the theater page opens it, and sound from a file. Nothing
// is stored or sent.

const RATE = 48000;
export const LONGEST_S = 20;
/** Decoding holds a whole file as plain sound: an hour of it would take more
 *  memory than a phone gives a page. 20 s are far below this in any format. */
const LARGEST_BYTES = 20e6;
const FORMATS = ["audio/webm;codecs=opus", "audio/mp4;codecs=opus"];

/**
 * Opens the phone's own microphone with the browser's voice processing on,
 * and records.
 * @param {AudioContext} context
 * @param {() => void} onEnd called once when it ends unasked
 */
export async function record(context, onEnd) {
  const phone = (await navigator.mediaDevices.enumerateDevices()).find(
    (d) => d.kind === "audioinput" && /speakerphone/i.test(d.label),
  );
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      ...(phone ? { deviceId: { exact: phone.deviceId } } : {}),
    },
  });
  try {
    return listen(context, stream, onEnd);
  } catch (error) {
    // Else the phone goes on showing that it listens.
    for (const track of stream.getTracks()) track.stop();
    throw error;
  }
}

function listen(context, stream, onEnd) {
  const ear = new AnalyserNode(context, { fftSize: 1024 });
  const source = context.createMediaStreamSource(stream);
  source.connect(ear);
  const mimeType = FORMATS.find((f) => MediaRecorder.isTypeSupported(f));
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : {});
  const chunks = [];
  recorder.addEventListener("dataavailable", (e) => e.data.size > 0 && chunks.push(e.data));
  let asked = false;
  const stopped = new Promise((resolve) => {
    recorder.addEventListener("stop", () => {
      for (const track of stream.getTracks()) track.stop();
      source.disconnect();
      resolve();
      if (!asked) onEnd();
    });
  });
  recorder.start(500);
  const since = performance.now();
  const wave = new Float32Array(ear.fftSize);
  return {
    get seconds() {
      return (performance.now() - since) / 1000;
    },
    /** How loud it is now, 0 to about 1. */
    level() {
      ear.getFloatTimeDomainData(wave);
      return Math.min(1, 1.8 * (wave.reduce((sum, v) => sum + v * v, 0) / wave.length) ** 0.25);
    },
    /** @returns {Promise<{ samples: Float32Array, rate: number }>} */
    async stop() {
      asked = true;
      if (recorder.state !== "inactive") recorder.stop();
      await stopped;
      return decode(new Blob(chunks, { type: recorder.mimeType }));
    },
  };
}

/** The first seconds of a recording or a file, as one channel.
 *  Rejects when the browser cannot read it. */
export async function decode(blob) {
  if (blob.size > LARGEST_BYTES) throw new Error("This file is too large. Try one below 20 MB.", { cause: "size" });
  const buffer = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await blob.arrayBuffer());
  const length = Math.min(buffer.length, LONGEST_S * RATE);
  const samples = new Float32Array(length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const channel = buffer.getChannelData(c);
    for (let n = 0; n < length; n++) samples[n] += channel[n] / buffer.numberOfChannels;
  }
  return { samples, rate: buffer.sampleRate, cut: buffer.length > length };
}
